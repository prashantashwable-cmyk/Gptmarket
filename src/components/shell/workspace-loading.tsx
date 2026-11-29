import { getT } from '@/i18n/server';

/** Shown inside the workspace shell while a page renders on the server, so a tap gets instant feedback. */
export async function WorkspaceLoading() {
  const { t } = await getT();
  return (
    <div role="status" aria-busy="true" className="animate-pulse space-y-4">
      <span className="sr-only">{t('common.loading')}</span>
      <div className="h-7 w-48 rounded-lg bg-slate-200" />
      <div className="h-4 w-72 max-w-full rounded bg-slate-200" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-24 rounded-xl bg-slate-200" />)}
      </div>
      <div className="h-48 rounded-xl bg-slate-200" />
      <div className="h-32 rounded-xl bg-slate-200" />
    </div>
  );
}
