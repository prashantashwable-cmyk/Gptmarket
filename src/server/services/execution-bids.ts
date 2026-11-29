// Licensed partner bidding for AIEC Contract execution (brief section 9). AIEC invites eligible
// partners to bid a payout and start time for an accepted AIEC Contract quotation; partners see only
// a price-free job summary (`app.execution_bid_job`); AIEC awards one bid within the no-loss budget and
// the order is then created for that partner at that payout (`createAiecOrder` enforces the award).
import { z } from 'zod';
import { fromPaise, toPaise } from '@/lib/commission';
import { AppError } from '@/lib/errors';
import { isoDateIST } from '@/lib/format';
import { zDate, zEnum, zInt, zMoney, zOptText, zText, zUuid } from '@/lib/validation';
import { audit, notifyCompany } from '../audit';
import { requireCompany, requirePerm, type Ctx } from '../ctx';
import { withCtx, type Rec, type Tx } from '../db';
import { listEligiblePartners } from './aiec-contract';
import { emitEvent } from './automation';
import { assertPartnerFitForWork } from './partners';

/** Accepted AIEC Contract quotation with its zone and the no-loss payout budget (selling price minus material cost). */
async function quotationForBids(tx: Tx, quotationId: string): Promise<Rec> {
  const q = await tx.one<Rec>(
    `select q.id, q.status, q.execution_model, q.quotation_number, l.zone_id, v.selling_price, c.material_cost
       from market_quotations q join leads l on l.id = q.lead_id
       left join market_quotation_versions v on v.id = q.accepted_version_id left join market_quotation_costs c on c.version_id = v.id
      where q.id = $1`, [quotationId]);
  if (q.status !== 'ACCEPTED' || q.execution_model !== 'AIEC_CONTRACT') throw new AppError('NOT_AIEC_CONTRACT');
  return { ...q, budget: fromPaise(toPaise(q.selling_price) - toPaise(q.material_cost)) } as Rec;
}

export const bidRequestSchema = z.object({
  quotationId: zUuid, scopeNote: zText(2000), dueDate: zDate, companyIds: z.array(zUuid).min(1, 'REQUIRED').max(20, 'TOO_LONG'),
});
/** Opens a bidding round and invites eligible licensed partners serving the project zone. */
export async function createBidRequest(ctx: Ctx, input: z.infer<typeof bidRequestSchema>): Promise<string> {
  requirePerm(ctx, 'order.manage');
  requirePerm(ctx, 'market.quote');
  if (input.dueDate < isoDateIST()) throw new AppError('VALIDATION', undefined, { dueDate: 'INVALID_DATE' });
  return withCtx(ctx, async (tx) => {
    const q = await quotationForBids(tx, input.quotationId);
    if (await tx.maybeOne(`select 1 from orders where market_quotation_id = $1 and status not in ('PARTNER_DECLINED','CANCELLED')`, [q.id])) throw new AppError('ORDER_EXISTS');
    if (await tx.maybeOne(`select 1 from aiec_bid_requests where quotation_id = $1 and status = 'OPEN'`, [q.id])) throw new AppError('BID_REQUEST_EXISTS');
    const eligible = new Set((await listEligiblePartners(tx, q.zone_id)).map((p) => p.id as string));
    const ids = [...new Set(input.companyIds)];
    if (!ids.every((id) => eligible.has(id))) throw new AppError('PARTNER_NOT_ELIGIBLE');
    const req = await tx.one<{ id: string; bid_number: string }>(
      'insert into aiec_bid_requests (quotation_id, scope_note, due_date, created_by) values ($1,$2,$3,$4) returning id, bid_number',
      [q.id, input.scopeNote, input.dueDate, ctx.userId]);
    for (const companyId of ids) {
      await tx.exec('insert into aiec_execution_bids (request_id, company_id) values ($1,$2)', [req.id, companyId]);
      await notifyCompany(tx, companyId, 'EXECUTION_BID_INVITED', { number: req.bid_number }, '/partner/bids');
    }
    await audit(tx, ctx, 'execution_bid.request', 'aiec_bid_request', req.id, { quotation: q.quotation_number, partners: ids.length });
    await emitEvent(tx, ctx, 'EXECUTION_BIDS_REQUESTED', `bid-request:${req.id}`, { type: 'market_quotation', id: q.id }, { partners: ids.length });
    return req.id;
  });
}

export const bidResponseSchema = z.object({
  bidId: zUuid, decision: zEnum(['BID', 'DECLINE'] as const), amount: zMoney.optional(), startDays: zInt(0, 365).optional(), note: zOptText(1000),
});
/** The invited partner bids (or declines) before the due date; a bid can be revised while the round is open. */
export async function respondBid(ctx: Ctx, input: z.infer<typeof bidResponseSchema>): Promise<void> {
  requirePerm(ctx, 'quotation.submit');
  const companyId = requireCompany(ctx);
  await withCtx(ctx, async (tx) => {
    const b = await tx.one<Rec>(
      `select b.*, r.status as request_status, r.due_date from aiec_execution_bids b join aiec_bid_requests r on r.id = b.request_id
        where b.id = $1 and b.company_id = $2 for update of b`, [input.bidId, companyId]);
    if (b.request_status !== 'OPEN' || !['INVITED', 'BID'].includes(b.status)) throw new AppError('INVALID_TRANSITION');
    if (b.due_date < isoDateIST()) throw new AppError('BID_CLOSED');
    if (input.decision === 'DECLINE') {
      await tx.exec(`update aiec_execution_bids set status = 'DECLINED', note = $2, responded_at = now(), responded_by = $3 where id = $1`, [b.id, input.note ?? null, ctx.userId]);
    } else {
      const missing: Record<string, string> = {};
      if (!input.amount || toPaise(input.amount) <= 0n) missing.amount = 'INVALID_AMOUNT';
      if (input.startDays === undefined) missing.startDays = 'REQUIRED';
      if (Object.keys(missing).length) throw new AppError('VALIDATION', undefined, missing);
      await tx.exec(`update aiec_execution_bids set status = 'BID', amount = $2, start_days = $3, note = $4, responded_at = now(), responded_by = $5 where id = $1`,
        [b.id, input.amount, input.startDays, input.note ?? null, ctx.userId]);
    }
    await audit(tx, ctx, `execution_bid.${input.decision.toLowerCase()}`, 'aiec_bid_request', b.request_id, { amount: input.amount ?? null }, companyId);
  });
}

export const bidDecisionSchema = z.object({ id: zUuid, action: zEnum(['AWARD', 'CLOSE'] as const), bidId: zUuid.optional(), note: zText(1000) });
/** AIEC awards one submitted bid within the no-loss budget (others become not awarded) or closes the round. */
export async function decideBidRequest(ctx: Ctx, input: z.infer<typeof bidDecisionSchema>): Promise<void> {
  requirePerm(ctx, 'order.manage');
  await withCtx(ctx, async (tx) => {
    const r = await tx.one<Rec>('select * from aiec_bid_requests where id = $1 for update', [input.id]);
    if (r.status !== 'OPEN') throw new AppError('INVALID_TRANSITION');
    let winner: Rec | null = null;
    if (input.action === 'AWARD') {
      if (!input.bidId) throw new AppError('VALIDATION', undefined, { bidId: 'REQUIRED' });
      winner = await tx.one<Rec>('select * from aiec_execution_bids where id = $1 and request_id = $2', [input.bidId, r.id]);
      if (winner.status !== 'BID') throw new AppError('BID_NOT_SUBMITTED');
      const q = await quotationForBids(tx, r.quotation_id);
      if (toPaise(winner.amount) > toPaise(q.budget)) throw new AppError('PAYOUT_EXCEEDS_BUDGET');
      await assertPartnerFitForWork(tx, winner.company_id);
    }
    await tx.exec('update aiec_bid_requests set status = $2, awarded_bid_id = $3, decision_note = $4, decided_by = $5, decided_at = now() where id = $1',
      [r.id, winner ? 'AWARDED' : 'CLOSED', winner?.id ?? null, input.note, ctx.userId]);
    for (const b of await tx.query<Rec>('select id, company_id, status from aiec_execution_bids where request_id = $1', [r.id])) {
      const next = winner && b.id === winner.id ? 'AWARDED' : b.status === 'BID' ? 'NOT_AWARDED' : b.status;
      if (next !== b.status) await tx.exec('update aiec_execution_bids set status = $2 where id = $1', [b.id, next]);
      const outcome = next === 'AWARDED' ? 'AWARDED' : winner ? 'NOT_AWARDED' : 'CLOSED';
      await notifyCompany(tx, b.company_id, 'EXECUTION_BID_DECIDED', { number: r.bid_number, status: outcome }, '/partner/bids');
    }
    await audit(tx, ctx, `execution_bid.${input.action.toLowerCase()}`, 'aiec_bid_request', r.id, { winner: winner?.company_id ?? null, amount: winner?.amount ?? null, note: input.note });
  });
}

/**
 * The award that binds order creation for a quotation: the latest awarded round whose partner has not
 * since declined an order for it. Null when no binding award exists (direct engagement is allowed).
 */
export async function bindingAward(tx: Tx, quotationId: string): Promise<{ companyId: string; amount: string; bidNumber: string; scopeNote: string } | null> {
  const row = await tx.maybeOne<Rec>(
    `select b.company_id, b.amount::text as amount, r.bid_number, r.scope_note from aiec_bid_requests r join aiec_execution_bids b on b.id = r.awarded_bid_id
      where r.quotation_id = $1 and r.status = 'AWARDED'
        and not exists (select 1 from orders o where o.market_quotation_id = r.quotation_id and o.company_id = b.company_id and o.status = 'PARTNER_DECLINED')
      order by r.decided_at desc limit 1`, [quotationId]);
  return row ? { companyId: row.company_id, amount: row.amount, bidNumber: row.bid_number, scopeNote: row.scope_note } : null;
}

/** Staff view for the quotation page: bidding rounds with their bids (cheapest first) and the binding award. */
export async function getBidRounds(ctx: Ctx, quotationId: string) {
  if (!ctx.isInternal) return null;
  return withCtx(ctx, async (tx) => {
    const rounds = await tx.query<Rec>('select * from aiec_bid_requests where quotation_id = $1 order by created_at desc', [quotationId]);
    const bids = rounds.length ? await tx.query<Rec>(
      `select b.*, c.legal_name as partner, c.grade from aiec_execution_bids b join companies c on c.id = b.company_id
        where b.request_id = any($1) order by b.amount nulls last, c.legal_name`, [rounds.map((r) => r.id)]) : [];
    return {
      rounds: rounds.map((r) => ({ ...r, bids: bids.filter((b) => b.request_id === r.id) }) as Rec),
      award: await bindingAward(tx, quotationId),
    };
  });
}

/** The partner's own invitations with the price-free job summary. Other partners' bids are never visible. */
export async function listMyBids(ctx: Ctx) {
  requirePerm(ctx, 'quotation.submit');
  const companyId = requireCompany(ctx);
  return withCtx(ctx, (tx) => tx.query<Rec>(
    `select b.*, r.bid_number, r.scope_note, r.due_date, r.status as request_status, app.execution_bid_job(r.id) as job
       from aiec_execution_bids b join aiec_bid_requests r on r.id = b.request_id where b.company_id = $1 order by r.created_at desc`, [companyId]));
}
