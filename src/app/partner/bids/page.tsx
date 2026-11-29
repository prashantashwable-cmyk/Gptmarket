import { respondBidAction } from '@/app/actions/market';
import { EmptyState, PageHeader, Section, StatusBadge } from '@/components/ui';
import { ActionForm, Field, SubmitButton } from '@/components/ui/form';
import { formatDate, formatINR, isoDateIST } from '@/lib/format';
import { localized } from '@/lib/localized';
import type { Rec } from '@/server/db';
import { load, pageCtx } from '@/server/page';
import { listMyBids } from '@/server/services/execution-bids';

export default async function PartnerBidsPage() {
  const { ctx, t, locale } = await pageCtx('partner');
  const rows = await load(() => listMyBids(ctx));
  const today = isoDateIST();
  return (
    <>
      <PageHeader title={t('nav.executionBids')} subtitle={t('mk.bid.partnerSubtitle')} />
      <Section>
        {rows.length === 0 ? <EmptyState title={t('mk.bid.none')} hint={t('mk.bid.noneHint')} /> : (
          <ul className="space-y-4">{rows.map((b) => {
            const job = (b.job ?? {}) as Rec;
            const spec = (job.spec ?? {}) as Rec;
            const lines = (job.lines ?? []) as Rec[];
            const open = b.request_status === 'OPEN' && ['INVITED', 'BID'].includes(b.status) && b.due_date >= today;
            return (
              <li key={b.id} className="rounded-lg border border-slate-200 p-3 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span><span className="font-semibold text-slate-900">{b.bid_number} · {job.package ? localized(job.package as Rec, 'title', locale) : '—'}</span>
                    <span className="block text-xs text-slate-600">{job.zone ? t('mk.bid.location', { zone: t(`zone.${job.zone}`) }) : ''} · {t('mk.bid.due', { date: formatDate(b.due_date, locale) })}</span></span>
                  <StatusBadge value={b.status} label={t(`e.executionBidStatus.${b.status}`)} />
                </div>
                {spec.persons !== undefined && (
                  <p className="mt-1 text-xs text-slate-800">{t(`e.liftPurpose.${spec.purpose}`)} · {t('mk.bid.spec', { persons: spec.persons, load: spec.ratedLoadKg, speed: spec.speedMps, floors: spec.floors, stops: spec.stops })}</p>
                )}
                <p className="mt-1 whitespace-pre-line text-xs text-slate-700">{b.scope_note}</p>
                {lines.length > 0 && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium text-brand-700">{t('mk.bid.components')} ({lines.length})</summary>
                    <ul className="mt-1 space-y-0.5 text-xs text-slate-700">{lines.map((l, i) => (
                      <li key={i}>{t(`e.componentCategory.${l.category}`)}: {l.quantity} × {l.productName}{l.brand ? ` (${l.brand} ${l.model ?? ''})` : ''}{l.isSafetyCritical ? ` · ${t('mk.bid.safety')}` : ''}</li>
                    ))}</ul>
                  </details>
                )}
                {b.amount !== null && (
                  <p className="mt-2 text-xs text-slate-800">{t('mk.bid.yourBid')}: <span className="font-semibold tabular-nums">{formatINR(b.amount, locale)}</span> · {t('mk.bid.startIn', { n: b.start_days })}</p>
                )}
                {open && (
                  <div className="mt-3 space-y-2">
                    <ActionForm action={respondBidAction} resetOnSuccess={false} className="flex flex-wrap items-end gap-2"><input type="hidden" name="bidId" value={b.id} /><input type="hidden" name="decision" value="BID" />
                      <Field name="amount" label={t('mk.bid.amount')} hint={t('mk.bid.amountHint')} inputMode="decimal" required defaultValue={b.amount ?? undefined} className="w-40" />
                      <Field name="startDays" type="number" min={0} max={365} label={t('mk.bid.startDays')} required defaultValue={b.start_days ?? undefined} className="w-32" />
                      <Field name="note" label={t('mk.bid.note')} maxLength={1000} defaultValue={b.note ?? undefined} className="w-48" />
                      <SubmitButton size="sm">{t('mk.bid.submit')}</SubmitButton>
                    </ActionForm>
                    {b.status === 'INVITED' && (
                      <ActionForm action={respondBidAction} className="flex flex-wrap items-end gap-2"><input type="hidden" name="bidId" value={b.id} /><input type="hidden" name="decision" value="DECLINE" />
                        <Field name="note" aria-label={t('mk.bid.note')} placeholder={t('mk.bid.note')} maxLength={1000} className="w-48" />
                        <SubmitButton size="sm" variant="ghost">{t('mk.bid.decline')}</SubmitButton></ActionForm>)}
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
