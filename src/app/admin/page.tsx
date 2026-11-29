import { expirySweepAction } from '@/app/actions/app';
import { ActionForm, SubmitButton } from '@/components/ui/form';
import type { ComponentProps } from 'react';
import { canOpen } from '@/components/shell/nav';
import { Alert, PageHeader, Stat } from '@/components/ui';
import { formatINR, formatNumber } from '@/lib/format';
import { pageCtx, load } from '@/server/page';
import { getAdminDashboard } from '@/server/services/admin';

export default async function AdminDashboard() {
  const { ctx, t, locale } = await pageCtx('admin');
  const d = await load(() => getAdminDashboard(ctx));
  const can = (p: string) => ctx.permissions.has(p);
  const n = (v: unknown) => formatNumber(Number(v ?? 0), locale);
  const tone = (v: unknown, bad: 'red' | 'amber' = 'amber') => (Number(v) > 0 ? bad : 'green');
  const full = d.projects.active >= d.max;
  const conversion = Number(d.leads.total) ? Math.round((Number(d.leads.won) / Number(d.leads.total)) * 100) : 0;

  // Each tile shows only to roles that may open its page (same rules as the menu), so no tile leads to a not-found page
  // and no figure is shown to a role that may not see the underlying records.
  type Tile = { key: string; need: string; props: ComponentProps<typeof Stat> };
  const visible = (list: Tile[]) => list.filter((x) => canOpen('admin', ctx, x.need));
  const sections: Array<{ title: string; tiles: Tile[] }> = [
    { title: t('p.dashboard.business'), tiles: visible([
      { key: 'newLeads', need: '/admin/leads', props: { label: t('p.dashboard.newLeads'), value: n(d.leads.new_leads), tone: tone(d.leads.response_overdue, 'red'), href: '/admin/leads?status=NEW', hint: t('p.dashboard.responseOverdue', { count: d.leads.response_overdue }) } },
      { key: 'qualified', need: '/admin/leads', props: { label: t('p.dashboard.qualified'), value: n(d.leads.qualified), hint: t('p.dashboard.ofLeads', { count: d.leads.total }), href: '/admin/leads' } },
      { key: 'surveys', need: '/admin/surveys', props: { label: t('p.dashboard.surveys'), value: n(d.biz.surveys_open), tone: tone(d.biz.surveys_to_review), href: '/admin/surveys', hint: t('p.dashboard.toReview', { count: d.biz.surveys_to_review }) } },
      { key: 'partners', need: '/admin/partners', props: { label: t('p.dashboard.activePartners'), value: n(d.biz.active_partners), tone: tone(d.biz.partners_to_review), href: '/admin/partners', hint: t('p.dashboard.toReview', { count: d.biz.partners_to_review }) } },
      { key: 'quotations', need: '/admin/quotations', props: { label: t('p.dashboard.quotationsOpen'), value: n(d.biz.quotations_open), href: '/admin/quotations?status=SUBMITTED' } },
      { key: 'wonLost', need: '/admin/reports', props: { label: t('p.dashboard.wonLost'), value: `${n(d.leads.won)} / ${n(d.leads.lost)}`, hint: t('p.dashboard.conversion', { percent: conversion }), href: '/admin/reports' } },
      { key: 'ordersToConfirm', need: '/admin/orders', props: { label: t('p.dashboard.ordersToConfirm'), value: n(d.biz.orders_to_confirm), tone: tone(d.biz.orders_to_confirm), href: '/admin/orders?status=PARTNER_ACCEPTED', hint: t('p.dashboard.awaitingPartner', { count: d.biz.orders_awaiting_partner }) } },
      { key: 'avgResponse', need: '/admin/leads', props: { label: t('p.dashboard.avgResponse'), value: d.leads.avg_response_hours === null ? '—' : t('p.dashboard.hours', { count: Number(d.leads.avg_response_hours).toFixed(1) }), hint: t('p.dashboard.responseTarget') } },
      ...(can('commission.view') ? [
        { key: 'gov', need: '/admin/orders', props: { label: t('p.dashboard.grossOrderValue'), value: formatINR(d.biz.gross_order_value, locale), hint: t('p.dashboard.notAiecRevenue'), href: '/admin/orders' } },
        { key: 'collections', need: '/admin/collections', props: { label: t('p.dashboard.verifiedCollections'), value: formatINR(d.biz.verified_collections, locale), href: '/admin/collections' } },
        { key: 'commissionEarned', need: '/admin/commissions', props: { label: t('p.dashboard.commissionEarned'), value: formatINR(d.biz.commission_earned, locale), tone: 'blue', href: '/admin/commissions' } },
        { key: 'commissionCollected', need: '/admin/commissions', props: { label: t('p.dashboard.commissionCollected'), value: formatINR(d.biz.commission_collected, locale), tone: 'green', href: '/admin/commissions' } },
      ] satisfies Tile[] : []),
    ]) },
    { title: t('p.dashboard.projectControl'), tiles: visible([
      { key: 'capacity', need: '/admin/projects', props: { label: t('p.dashboard.capacity'), value: `${d.projects.active} / ${d.max}`, tone: full ? 'red' : 'green', href: '/admin/projects', hint: full ? t('p.dashboard.capacityFull') : t('p.dashboard.capacityFree', { count: d.max - d.projects.active }) } },
      { key: 'notReady', need: '/admin/projects', props: { label: t('p.dashboard.notReady'), value: n(d.projects.not_ready), tone: tone(d.projects.not_ready), href: '/admin/projects?status=PLANNING' } },
      { key: 'delayed', need: '/admin/projects', props: { label: t('p.dashboard.delayed'), value: n(d.projects.delayed), tone: tone(d.projects.delayed, 'red'), href: '/admin/projects', hint: t('p.dashboard.milestonesOverdue', { count: d.projects.milestones_overdue }) } },
      { key: 'nearHandover', need: '/admin/projects', props: { label: t('p.dashboard.nearHandover'), value: n(d.projects.near_handover), href: '/admin/projects?status=QC', hint: t('p.dashboard.onHold', { count: d.projects.on_hold }) } },
    ]) },
    { title: t('p.dashboard.risk'), tiles: visible([
      { key: 'licence', need: '/admin/compliance', props: { label: t('p.dashboard.licenceInvalid'), value: n(d.risk.licence_invalid), tone: tone(d.risk.licence_invalid, 'red'), href: '/admin/compliance?tab=partners', hint: t('p.dashboard.expiringSoon', { count: Number(d.risk.licences_expiring) + Number(d.risk.insurance_expiring) }) } },
      { key: 'docs', need: '/admin/compliance', props: { label: t('p.dashboard.docsPending'), value: n(d.risk.docs_pending), tone: tone(d.risk.docs_pending), href: '/admin/compliance' } },
      { key: 'collectionsReview', need: '/admin/collections', props: { label: t('p.dashboard.collectionsToReview'), value: n(d.risk.collections_to_review), tone: tone(d.risk.collections_to_review), href: '/admin/collections', hint: t('p.dashboard.paymentDisputes', { count: d.risk.payment_disputes }) } },
      { key: 'commissionOverdue', need: '/admin/commissions', props: { label: t('p.dashboard.commissionOverdue'), value: n(d.risk.commission_overdue), tone: tone(d.risk.commission_overdue, 'red'), href: '/admin/commissions?tab=invoices' } },
      { key: 'incidents', need: '/admin/incidents', props: { label: t('p.dashboard.incidentsOpen'), value: n(d.risk.incidents_open), tone: tone(d.risk.incidents_open, 'red'), href: '/admin/incidents' } },
      { key: 'defects', need: '/admin/qc', props: { label: t('p.dashboard.defectsOpen'), value: n(d.risk.defects_open), tone: tone(d.risk.defects_open), href: '/admin/qc' } },
      { key: 'tickets', need: '/admin/service', props: { label: t('p.dashboard.ticketsOpen'), value: n(d.risk.tickets_open), tone: tone(d.risk.tickets_overdue, 'red'), href: '/admin/service', hint: t('p.dashboard.ackOverdue', { count: d.risk.tickets_overdue }) } },
      { key: 'disputes', need: '/admin/disputes', props: { label: t('p.dashboard.disputesOpen'), value: n(d.risk.disputes_open), tone: tone(d.risk.disputes_open), href: '/admin/disputes' } },
      { key: 'blocked', need: '/admin/partners', props: { label: t('p.dashboard.partnersBlocked'), value: n(d.risk.partners_blocked), tone: tone(d.risk.partners_blocked, 'red'), href: '/admin/partners?status=SUSPENDED' } },
      { key: 'duplicates', need: '/admin/leads', props: { label: t('p.dashboard.duplicatesOpen'), value: n(d.risk.duplicates_open), tone: tone(d.risk.duplicates_open), href: '/admin/leads' } },
      { key: 'failedLogins', need: '/admin/audit', props: { label: t('p.dashboard.failedLogins'), value: n(d.risk.failed_logins), tone: Number(d.risk.failed_logins) > 10 ? 'red' : 'gray', href: '/admin/audit?action=auth.otp_failed', hint: t('p.dashboard.last24h') } },
    ]) },
  ];

  return (
    <>
      <PageHeader title={t('p.dashboard.title')} subtitle={t('p.dashboard.subtitle')}
        actions={<ActionForm action={expirySweepAction} hideSuccess><SubmitButton variant="secondary" size="sm">{t('a.runHousekeeping')}</SubmitButton></ActionForm>} />

      {Number(d.risk.incidents_emergency) > 0 && <Alert tone="red" className="mb-4" title={t('p.dashboard.emergency', { count: d.risk.incidents_emergency })} />}
      {Number(d.projects.stop_work) > 0 && <Alert tone="red" className="mb-4" title={t('p.dashboard.stopWork', { count: d.projects.stop_work })} />}

      {sections.filter((sec) => sec.tiles.length > 0).map((sec, i) => (
        <section key={sec.title}>
          <h2 className={`${i ? 'mt-7 ' : ''}mb-2 text-sm font-semibold tracking-wide text-slate-500 uppercase`}>{sec.title}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{sec.tiles.map((tile) => <Stat key={tile.key} {...tile.props} />)}</div>
        </section>
      ))}
    </>
  );
}
