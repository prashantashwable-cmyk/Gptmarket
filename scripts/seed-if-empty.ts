// Container start helper for demo deployments: seeds the labelled demo data once, only in sandbox mode,
// and only when the database has no users yet. Never runs against a database that already holds data.
import { closePool, withSystem } from '../src/server/db';
import { loadEnv } from './migrate';
import { seedDemo } from './seed';

async function main() {
  loadEnv();
  if (process.env.AUTH_SANDBOX !== 'true') { console.log('seed skipped: AUTH_SANDBOX is not true (demo data is for sandbox deployments only)'); return; }
  const { n } = await withSystem((tx) => tx.one<{ n: number }>('select count(*)::int as n from users'));
  if (n > 0) { console.log(`seed skipped: database already has ${n} users`); return; }
  await seedDemo();
  console.log('demo data seeded');
}
main().then(() => closePool()).catch(async (error) => { console.error(error); await closePool(); process.exit(1); });
