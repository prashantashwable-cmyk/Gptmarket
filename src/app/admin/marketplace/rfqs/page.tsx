import { createRfqAction, decideRfqAction } from '@/app/actions/market';
import { Alert, Badge, EmptyState, PageHeader, Section, StatusBadge } from '@/components/ui';
import { ActionForm, CheckboxField, Field, SelectField, SubmitButton, TextareaField } from '@/components/ui/form';
import type { TFunction } from '@/i18n';
import { COMPONENT_CATEGORY, type Locale } from '@/lib/enums';
import { formatDate, formatINR, isoDateIST } from '@/lib/format';
import type { Rec } from '@/server/db';
import { load, pageCtx } from '@/server/page';
import { listRfqsAdmin } from '@/server/services/supplier-rfq';

export default async function AdminRfqsPage() {
  const { ctx, t, locale } = await pageCtx('admin');
  const { rfqs, suppliers } = await load(() => listRfqsAdmin(ctx));
  const canDecide = ctx.permissions.has('catalogue.approve');
  return (
    <>
      <PageHeader title={t('mk.rfq.title')} subtitle={t('mk.rfq.adminSubtitle')} />
      {canDecide && (
        <Section title={t('mk.rfq.new')} className="mb-5">
          {suppliers.length === 0 ? <Alert tone="amber">{t('mk.rfq.noSuppliers')}</Alert> : (
            <ActionForm action={createRfqAction} className="grid gap-3 sm:grid-cols-2">
              <SelectField name="categoryCode" label={t('mk.rfq.category')} required placeholder={t('common.select')}
                options={COMPONENT_CATEGORY.map((c) => ({ value: c, label: t(`e.componentCategory.${c}`) }))} />
              <Field name="title" label={t('mk.rfq.rfqTitle')} required maxLength={200} />
              <TextareaField name="requirements" label={t('mk.rfq.requirements')} required maxLength={4000} wrapperClassName="sm:col-span-2" />
              <Field name="quantity" type="number" min={1} max={100000} label={t('mk.rfq.quantity')} required />
              <Field name="dueDate" type="date" min={isoDateIST()} label={t('mk.rfq.dueDate')} required />
              <fieldset className="sm:col-span-2">
                <legend className="mb-1.5 text-sm font-medium text-slate-800">{t('mk.rfq.suppliers')}</legend>
                <div className="grid gap-2 sm:grid-cols-2">{suppliers.map((s) => (
                  <CheckboxField key={s.id} name="companyIds[]" value={s.id} label={s.legal_name} />
                ))}</div>
              </fieldset>
              <div className="sm:col-span-2"><SubmitButton>{t('mk.rfq.create')}</SubmitButton></div>
            </ActionForm>
          )}
        </Section>
      )}
      <Section>
        {rfqs.length === 0 ? <EmptyState title={t('mk.rfq.none')} /> : (
          <ul className="space-y-4">{rfqs.map((r) => <RfqCard key={r.id} r={r} canDecide={canDecide} t={t} locale={locale} />)}</ul>
        )}
      </Section>
    </>
  );
}

function RfqCard({ r, canDecide, t, locale }: { r: Rec; canDecide: boolean; t: TFunction; locale: Locale }) {
  const invites = r.invites as Rec[];
  const quoted = invites.filter((v) => v.unit_price !== null);
  const lowest = quoted.length ? Math.min(...quoted.map((v) => Number(v.unit_price))) : null;
  const today = isoDateIST();
  return (
    <li className="rounded-lg border border-slate-200 p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span><span className="font-semibold text-slate-900">{r.rfq_number} · {r.title}</span>
          <span className="block text-xs text-slate-600">{t(`e.componentCategory.${r.category_code}`)} · {t('mk.rfq.qty', { n: r.quantity })} · {t('mk.rfq.due', { date: formatDate(r.due_date, locale) })}</span></span>
        <StatusBadge value={r.status} label={t(`e.rfqStatus.${r.status}`)} />
      </div>
      <p className="mt-1 whitespace-pre-line text-xs text-slate-700">{r.requirements}</p>
      <p className="mt-1 text-xs text-slate-600">{t('mk.rfq.counts', { invited: invites.length, quoted: quoted.length })}</p>
      <ul className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-100">{invites.map((v) => (
        <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2">
          <span><span className="font-medium text-slate-900">{v.supplier}</span>
            {v.unit_price !== null && <span className="block text-xs text-slate-600">{t('mk.rfq.days', { n: v.delivery_days })} · {t('mk.rfq.validTill', { date: formatDate(v.valid_until, locale) })}{v.note ? ` · ${v.note}` : ''}</span>}
            {v.unit_price === null && v.note && <span className="block text-xs text-slate-600">{v.note}</span>}</span>
          <span className="flex flex-wrap items-center gap-2">
            {v.unit_price !== null && <span className="font-semibold tabular-nums">{formatINR(v.unit_price, locale)}</span>}
            {lowest !== null && Number(v.unit_price) === lowest && <Badge tone="green">{t('mk.rfq.lowest')}</Badge>}
            <StatusBadge value={v.status} label={t(`e.rfqInviteStatus.${v.status}`)} />
            {canDecide && r.status === 'OPEN' && v.status === 'QUOTED' && v.valid_until >= today && (
              <ActionForm action={decideRfqAction} hideSuccess className="flex items-end gap-1.5"><input type="hidden" name="id" value={r.id} />
                <input type="hidden" name="action" value="AWARD" /><input type="hidden" name="inviteId" value={v.id} />
                <Field name="note" aria-label={t('mk.rfq.decisionNote')} placeholder={t('mk.rfq.decisionNote')} required className="w-36" />
                <SubmitButton size="sm" variant="success">{t('mk.rfq.award')}</SubmitButton></ActionForm>)}
          </span>
        </li>
      ))}</ul>
      {r.decision_note && <p className="mt-2 text-xs text-slate-700">{t('mk.rfq.decisionNote')}: {r.decision_note}</p>}
      {canDecide && r.status === 'OPEN' && (
        <>
          <p className="mt-2 text-xs text-slate-500">{t('mk.rfq.awardNote')}</p>
          <ActionForm action={decideRfqAction} hideSuccess className="mt-2 flex flex-wrap items-end gap-1.5"><input type="hidden" name="id" value={r.id} /><input type="hidden" name="action" value="CLOSE" />
            <Field name="note" aria-label={t('mk.rfq.decisionNote')} placeholder={t('mk.rfq.decisionNote')} required className="w-48" />
            <SubmitButton size="sm" variant="ghost">{t('mk.rfq.close')}</SubmitButton></ActionForm>
        </>
      )}
    </li>
  );
}
