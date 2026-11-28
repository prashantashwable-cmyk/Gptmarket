import { Alert, PageHeader, Section, buttonClass } from '@/components/ui';
import { isoDateIST } from '@/lib/format';
import { load, pageCtx } from '@/server/page';
import { getExportSetup } from '@/server/services/accounting-export';

const CONTROL = 'mt-1 block w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-200 focus:outline-none';

export default async function AccountingExportPage() {
  const { ctx, t } = await pageCtx('admin');
  const { kinds, gstState } = await load(() => getExportSetup(ctx));
  const today = isoDateIST();
  const monthStart = `${today.slice(0, 8)}01`;
  return (
    <>
      <PageHeader title={t('mk.acct.title')} subtitle={t('mk.acct.subtitle')} />
      <div className="mb-5 space-y-2">
        {gstState ? <Alert tone="blue">{t('mk.acct.stateSet', { state: gstState })}</Alert> : <Alert tone="amber">{t('mk.acct.stateMissing')}</Alert>}
        <Alert tone="blue">{t('mk.acct.b2bNote')}</Alert>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {kinds.map((kind) => (
          <Section key={kind} title={t(`mk.acct.kind.${kind}`)} description={t(`mk.acct.kindHint.${kind}`)}>
            {/* A plain GET form: the browser downloads the file directly, no script needed. */}
            <form method="get" action="/api/market/exports" className="flex flex-wrap items-end gap-2" data-export={kind}>
              <input type="hidden" name="kind" value={kind} />
              <label className="text-sm text-slate-800">{t('mk.acct.from')}
                <input type="date" name="from" required defaultValue={monthStart} max={today} className={CONTROL} /></label>
              <label className="text-sm text-slate-800">{t('mk.acct.to')}
                <input type="date" name="to" required defaultValue={today} className={CONTROL} /></label>
              <button type="submit" className={buttonClass()}>{t('mk.acct.download')}</button>
            </form>
          </Section>
        ))}
      </div>
      <p className="mt-4 text-xs text-slate-500">{t('mk.acct.audited')}</p>
    </>
  );
}
