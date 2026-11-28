import { NextResponse } from 'next/server';
import { getT } from '@/i18n/server';
import { AppError } from '@/lib/errors';
import { getSessionUser } from '@/server/auth';
import { buildAccountingExport, exportSchema } from '@/server/services/accounting-export';

/** Accounting CSV download for AIEC finance staff (`?kind=&from=&to=`). Never cached. */
export async function GET(request: Request) {
  const ctx = await getSessionUser();
  if (!ctx) return NextResponse.json({ ok: false, error: { code: 'UNAUTHENTICATED' } }, { status: 401 });
  const q = new URL(request.url).searchParams;
  const parsed = exportSchema.safeParse({ kind: q.get('kind'), from: q.get('from'), to: q.get('to') });
  if (!parsed.success) return NextResponse.json({ ok: false, error: { code: 'VALIDATION' } }, { status: 400 });
  const { t } = await getT();
  try {
    const { filename, csv } = await buildAccountingExport(ctx, parsed.data, t);
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ ok: false, error: { code: error.code, message: t(`err.${error.code}`) } }, { status: error.code === 'FORBIDDEN' ? 403 : 400 });
    }
    throw error;
  }
}
