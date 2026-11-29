import { NextResponse } from 'next/server';
import { withSystem } from '@/server/db';

/** Liveness / readiness probe for the hosting platform and the reverse proxy: app up and database reachable. No data returned. */
export async function GET() {
  try {
    await withSystem((tx) => tx.query('select 1'));
    return NextResponse.json({ ok: true, db: 'up' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ ok: false, db: 'down' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
