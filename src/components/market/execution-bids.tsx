import { createBidRequestAction, decideBidAction } from '@/app/actions/market';
import { Alert, Badge, Section, StatusBadge } from '@/components/ui';
import { ActionForm, CheckboxField, Field, SubmitButton, TextareaField } from '@/components/ui/form';
import type { TFunction } from '@/i18n';
import type { Locale } from '@/lib/enums';
import { formatDate, formatINR, isoDateIST } from '@/lib/format';
import type { Rec } from '@/server/db';

/** Staff view on an accepted AIEC Contract quotation: open a bidding round, compare bids, award or close. */
export function StaffBidRounds({ t, locale, quotationId, rounds, partners, budget, canManage, hasLiveOrder }: {
  t: TFunction; locale: Locale; quotationId: string; rounds: Rec[]; partners: Rec[]; budget: string; canManage: boolean; hasLiveOrder: boolean;
}) {
  const open = rounds.find((r) => r.status === 'OPEN');
  const today = isoDateIST();
  return (
    <Section title={t('mk.bid.title')} description={t('mk.bid.hint')}>
      <p className="mb-3 text-xs font-medium text-slate-600">{t('mk.bid.budget', { amount: formatINR(budget, locale) })}</p>
      {canManage && !open && !hasLiveOrder && (partners.length === 0 ? <Alert tone="amber">{t('mk.bid.noPartners')}</Alert> : (
        <details className="mb-4 rounded-lg border border-slate-200 p-3" open={rounds.length === 0}>
          <summary className="cursor-pointer text-sm font-semibold text-slate-900">{t('mk.bid.new')}</summary>
          <ActionForm action={createBidRequestAction} className="mt-3 space-y-3"><input type="hidden" name="quotationId" value={quotationId} />
            <TextareaField name="scopeNote" label={t('mk.bid.scope')} required maxLength={2000} rows={3} />
            <Field name="dueDate" type="date" min={today} label={t('mk.bid.dueDate')} required />
            <fieldset>
              <legend className="mb-1.5 text-sm font-medium text-slate-800">{t('mk.bid.partners')}</legend>
              <div className="grid gap-2 sm:grid-cols-2">{partners.map((p) => (
                <CheckboxField key={p.id} name="companyIds[]" value={p.id}
                  label={t('mk.aiec.partnerOption', { name: p.legal_name, active: p.active_projects, max: p.max_concurrent_projects })} />
              ))}</div>
            </fieldset>
            <SubmitButton size="sm">{t('mk.bid.create')}</SubmitButton>
          </ActionForm>
        </details>
      ))}
      <ul className="space-y-3">{rounds.map((r) => {
        const bids = r.bids as Rec[];
        const submitted = bids.filter((b) => b.amount !== null);
        const lowest = submitted.length ? Math.min(...submitted.map((b) => Number(b.amount))) : null;
        return (
          <li key={r.id} className="rounded-lg border border-slate-200 p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <span><span className="font-semibold text-slate-900">{t('mk.bid.round', { number: r.bid_number })}</span>
                <span className="block text-xs text-slate-600">{t('mk.bid.due', { date: formatDate(r.due_date, locale) })} · {t('mk.bid.counts', { invited: bids.length, bids: submitted.length })}</span></span>
              <StatusBadge value={r.status} label={t(`e.bidRequestStatus.${r.status}`)} />
            </div>
            <p className="mt-1 whitespace-pre-line text-xs text-slate-700">{r.scope_note}</p>
            <ul className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-100">{bids.map((b) => {
              const over = b.amount !== null && Number(b.amount) > Number(budget);
              return (
                <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2">
                  <span><span className="font-medium text-slate-900">{b.partner}</span>
                    {b.amount !== null && <span className="block text-xs text-slate-600">{t('mk.bid.startIn', { n: b.start_days })}{b.note ? ` · ${b.note}` : ''}</span>}
                    {b.amount === null && b.note && <span className="block text-xs text-slate-600">{b.note}</span>}</span>
                  <span className="flex flex-wrap items-center gap-2">
                    {b.amount !== null && <span className="font-semibold tabular-nums">{formatINR(b.amount, locale)}</span>}
                    {lowest !== null && Number(b.amount) === lowest && <Badge tone="green">{t('mk.bid.lowest')}</Badge>}
                    {over && <Badge tone="red">{t('mk.bid.overBudget')}</Badge>}
                    <StatusBadge value={b.status} label={t(`e.executionBidStatus.${b.status}`)} />
                    {canManage && r.status === 'OPEN' && b.status === 'BID' && !over && (
                      <ActionForm action={decideBidAction} hideSuccess className="flex items-end gap-1.5"><input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="action" value="AWARD" /><input type="hidden" name="bidId" value={b.id} />
                        <Field name="note" aria-label={t('mk.bid.decisionNote')} placeholder={t('mk.bid.decisionNote')} required className="w-36" />
                        <SubmitButton size="sm" variant="success">{t('mk.bid.award')}</SubmitButton></ActionForm>)}
                  </span>
                </li>
              );
            })}</ul>
            {r.decision_note && <p className="mt-2 text-xs text-slate-700">{t('mk.bid.decisionNote')}: {r.decision_note}</p>}
            {canManage && r.status === 'OPEN' && (
              <ActionForm action={decideBidAction} hideSuccess className="mt-2 flex flex-wrap items-end gap-1.5"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="CLOSE" />
                <Field name="note" aria-label={t('mk.bid.decisionNote')} placeholder={t('mk.bid.decisionNote')} required className="w-48" />
                <SubmitButton size="sm" variant="ghost">{t('mk.bid.close')}</SubmitButton></ActionForm>
            )}
          </li>
        );
      })}</ul>
    </Section>
  );
}
