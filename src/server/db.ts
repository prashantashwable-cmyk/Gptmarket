import { Pool, types, type PoolClient } from 'pg';
import { AppError } from '@/lib/errors';
import type { Ctx } from './ctx';

// DATE columns are calendar dates: keep them as 'YYYY-MM-DD' strings (no timezone drift).
types.setTypeParser(1082, (v) => v);
// bigint (COUNT) → number. Values in this system are far below 2^53.
types.setTypeParser(20, (v) => Number(v));

const globalForPg = globalThis as unknown as { __aiecPool?: Pool };

export function getPool(): Pool {
  if (!globalForPg.__aiecPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error('DATABASE_URL is not set');
    const pool = new Pool({
      connectionString,
      max: Math.max(1, Math.min(50, Number(process.env.DB_POOL_MAX ?? 10) || 10)), // small managed databases: keep this low (each connection is a server process)
      idleTimeoutMillis: 30_000, // drop idle connections before a managed database or proxy silently kills them
      connectionTimeoutMillis: 10_000,
      keepAlive: true,
      ssl: /sslmode=require|supabase\.(co|com)/.test(connectionString) ? { rejectUnauthorized: false } : undefined,
    });
    // An idle connection closed by the server (restart, maintenance, failover) is reported here; the pool discards it.
    // Without a listener Node treats it as an uncaught exception.
    pool.on('error', (error) => console.error('[db] idle connection closed:', error.message));
    // JIT compilation is meant for long analytical queries. Row-level-security subqueries make the planner overestimate
    // short queries, so PostgreSQL spent about 3 s compiling a 1 ms query (45 s on a small hosted CPU). Disable it per connection.
    pool.on('connect', (client) => { client.query('set jit = off').catch((error: Error) => console.error('[db] could not disable JIT:', error.message)); });
    globalForPg.__aiecPool = pool;
  }
  return globalForPg.__aiecPool;
}

export async function closePool(): Promise<void> {
  await globalForPg.__aiecPool?.end();
  globalForPg.__aiecPool = undefined;
}

export type Row = Record<string, unknown>;
/** Loosely typed result row for read models that are rendered straight into pages. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Rec = Record<string, any>;
export interface Tx {
  query<T = Row>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Exactly one row, otherwise NOT_FOUND (also the result when RLS hides the row). */
  one<T = Row>(sql: string, params?: unknown[]): Promise<T>;
  maybeOne<T = Row>(sql: string, params?: unknown[]): Promise<T | null>;
  exec(sql: string, params?: unknown[]): Promise<number>;
}

function mapPgError(error: unknown): unknown {
  if (error instanceof AppError) return error;
  const e = error as { code?: string; message?: string; constraint?: string };
  if (e?.code === 'P0001' && e.message) {
    const code = e.message.split(':')[0].trim();
    return new AppError(/^[A-Z_]+$/.test(code) ? (code === 'APPEND_ONLY' ? 'FORBIDDEN' : code) : 'UNKNOWN');
  }
  if (e?.code === '42501') return new AppError('FORBIDDEN');
  if (e?.code === '23505') return new AppError('DUPLICATE', { constraint: e.constraint });
  return error;
}

function wrap(client: PoolClient): Tx {
  // One connection runs one statement at a time. Callers may issue reads with Promise.all,
  // so statements are queued here and executed strictly in order.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <R>(task: () => Promise<R>): Promise<R> => {
    const result = queue.then(task);
    queue = result.catch(() => undefined);
    return result;
  };
  const query = <T>(sql: string, params: unknown[] = []): Promise<T[]> =>
    serial(async () => {
      try {
        return (await client.query(sql, params)).rows as T[];
      } catch (error) {
        throw mapPgError(error);
      }
    });
  return {
    query,
    async one<T>(sql: string, params?: unknown[]) {
      const rows = await query<T>(sql, params);
      if (rows.length !== 1) throw new AppError('NOT_FOUND');
      return rows[0];
    },
    async maybeOne<T>(sql: string, params?: unknown[]) {
      return (await query<T>(sql, params))[0] ?? null;
    },
    exec(sql: string, params: unknown[] = []) {
      return serial(async () => {
        try {
          return (await client.query(sql, params)).rowCount ?? 0;
        } catch (error) {
          throw mapPgError(error);
        }
      });
    },
  };
}

const CONNECTION_ERRORS = new Set(['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN', '57P01', '57P02', '57P03', '08000', '08003', '08006', '08001']);
/** True when the connection itself failed (server restarted or unreachable), as opposed to an error in the SQL. */
export function isConnectionError(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  return Boolean(e && ((e.code && CONNECTION_ERRORS.has(e.code)) || /Connection terminated|connection timeout|terminating connection|Client has encountered a connection error/i.test(e.message ?? '')));
}

async function attempt<T>(setup: ((client: PoolClient) => Promise<void>) | null, fn: (tx: Tx) => Promise<T>): Promise<{ ok: true; value: T } | { ok: false; error: unknown; retryable: boolean }> {
  let client: PoolClient;
  try {
    client = await getPool().connect();
  } catch (error) {
    return { ok: false, error, retryable: isConnectionError(error) };
  }
  let committing = false;
  let broken = false;
  // A checked-out connection that dies between queries emits 'error' on the client itself (not on the pool);
  // without a listener Node reports an uncaught exception. The failed query then surfaces as a connection error.
  const onError = (error: Error) => { broken = true; console.error('[db] connection lost during a transaction:', error.message); };
  client.on('error', onError);
  try {
    await client.query('begin');
    if (setup) await setup(client);
    const value = await fn(wrap(client));
    committing = true;
    await client.query('commit');
    return { ok: true, value };
  } catch (error) {
    broken = broken || isConnectionError(error);
    if (!broken) await client.query('rollback').catch(() => undefined);
    // A failure before COMMIT was sent leaves nothing committed, so the whole transaction can run again.
    // A connection failure during COMMIT is ambiguous and is never retried.
    return { ok: false, error, retryable: broken && !committing };
  } finally {
    client.off('error', onError);
    client.release(broken ? true : undefined); // destroy a broken connection instead of returning it to the pool
  }
}

async function run<T>(setup: ((client: PoolClient) => Promise<void>) | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const delays = [250, 1000, 2500, 5000]; // about 9 s in total: rides through a managed database restart
  for (let i = 0; ; i++) {
    const result = await attempt(setup, fn);
    if (result.ok) return result.value;
    if (!result.retryable || i >= delays.length) throw mapPgError(result.error);
    console.error(`[db] connection failed, retrying (${i + 1}/${delays.length}):`, (result.error as Error)?.message);
    await new Promise((resolve) => setTimeout(resolve, delays[i]));
  }
}

/**
 * Runs `fn` in one transaction as the signed-in user: the restricted database role is
 * activated and the tenant claims are bound, so row-level security applies to every query.
 */
export function withCtx<T>(ctx: Ctx, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return run(async (client) => {
    await client.query(
      `select set_config('app.user_id', $1, true), set_config('app.company_id', $2, true),
              set_config('app.customer_id', $3, true), set_config('app.is_internal', $4, true),
              set_config('app.is_technician', $5, true), set_config('app.can_finance', $6, true)`,
      [
        ctx.userId, ctx.companyId ?? '', ctx.customerId ?? '', String(ctx.isInternal), String(ctx.isTechnician),
        String(ctx.permissions.has('finance.referral.view')),
      ],
    );
    await client.query('set local role aiec_app');
  }, fn);
}

/** Trusted server-side transaction (sign-in, public enquiry intake, webhooks, seeding). Bypasses RLS. */
export function withSystem<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return run(null, fn);
}
