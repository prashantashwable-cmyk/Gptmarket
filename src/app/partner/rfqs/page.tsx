import { respondRfqAction } from '@/app/actions/market';
import { Alert, EmptyState, PageHeader, Section, StatusBadge } from '@/components/ui';
import { ActionForm, Field, SubmitButton } from '@/components/ui/form';
import { AppError } from '@/lib/errors';
import { formatDate, formatINR, isoDateIST } from '@/lib/format';
import type { Rec } from '@/server/db';
import { pageCtx } from '@/server/page';
import { listMyRfqs } from '@/server/services/supplier-rfq';

export default async function SupplierRfqsPage() {
  const { ctx, t, locale } = await pageCtx('partner');
  let rows: Rec[] | null = null;
  try { rows = await listMyRfqs(ctx); } catch (error) { if (!(error instanceof AppError && ['FORBIDDEN', 'NOT_A_SUPPLIER'].includes(error.code))) throw error; }
  if (!rows) return (<><PageHeader title={t('nav.rfqs')} /><Alert tone="amber">{t('err.NOT_A_SUPPLIER')}</Alert></>);
  const today = isoDateIST();
  return (
    <>
      <PageHeader title={t('nav.rfqs')} subtitle={t('mk.rfq.supplierSubtitle')} />
      <Section>
        {rows.length === 0 ? <EmptyState title={t('mk.rfq.none')} hint={t('mk.rfq.noneSupplier')} /> : (
          <ul className="space-y-4">{rows.map((v) => {
            const open = v.rfq_status === 'OPEN' && ['INVITED', 'QUOTED'].includes(v.status) && v.due_date >= today;
            return (
              <li key={v.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span><span className="font-semibold text-slate-900">{v.rfq_number} · {v.title}</span>
                    <span className="block text-xs text-slate-600">{t(`e.componentCategory.${v.category_code}`)} · {t('mk.rfq.qty', { n: v.quantity })} · {t('mk.rfq.due', { date: formatDate(v.due_date, locale) })}</span></span>
                  <StatusBadge value={v.status} label={t(`e.rfqInviteStatus.${v.status}`)} />
                </div>
                <p className="mt-1 whitespace-pre-line text-xs text-slate-700">{v.requirements}</p>
                {v.unit_price !== null && (
                  <p className="mt-2 text-xs text-slate-800">{t('mk.rfq.yourQuote')}: <span className="font-semibold tabular-nums">{formatINR(v.unit_price, locale)}</span> · {t('mk.rfq.days', { n: v.delivery_days })} · {t('mk.rfq.validTill', { date: formatDate(v.valid_until, locale) })}</p>
                )}
                {open && (
                  <div className="mt-3 space-y-2">
                    <ActionForm action={respondRfqAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="inviteId" value={v.id} /><input type="hidden" name="decision" value="QUOTE" />
                      <Field name="unitPrice" label={t('mk.rfq.unitPrice')} inputMode="decimal" required defaultValue={v.unit_price ?? undefined} className="w-36" />
                      <Field name="deliveryDays" type="number" min={0} max={365} label={t('mk.rfq.deliveryDays')} required defaultValue={v.delivery_days ?? undefined} className="w-28" />
                      <Field name="validUntil" type="date" min={today} label={t('mk.rfq.validUntil')} required defaultValue={v.valid_until ?? undefined} />
                      <Field name="note" label={t('mk.rfq.note')} maxLength={1000} defaultValue={v.note ?? undefined} className="w-48" />
                      <SubmitButton size="sm">{t('mk.rfq.submitQuote')}</SubmitButton>
                    </ActionForm>
                    {v.status === 'INVITED' && (
                      <ActionForm action={respondRfqAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="inviteId" value={v.id} /><input type="hidden" name="decision" value="DECLINE" />
                        <Field name="note" aria-label={t('mk.rfq.note')} placeholder={t('mk.rfq.note')} maxLength={1000} className="w-48" />
                        <SubmitButton size="sm" variant="ghost">{t('mk.rfq.decline')}</SubmitButton></ActionForm>)}
                  </div>
                )}
              </li>
            );
          })}</ul>
        )}
      </Section>
    </>
  );
}
