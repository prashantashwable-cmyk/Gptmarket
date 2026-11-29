import type { TFunction } from '@/i18n';

/** Compatibility finding in the reader's language (shared by the screens and the quotation PDF). */
export function findingText(t: TFunction, f: { code: string; params?: Record<string, string | number> }): string {
  const p = { ...(f.params ?? {}) } as Record<string, string | number>;
  if (typeof p.category === 'string') p.category = t(`e.componentCategory.${p.category}`);
  if (typeof p.purpose === 'string') p.purpose = t(`e.liftPurpose.${p.purpose}`);
  if (typeof p.field === 'string') p.field = t(`mk.spec.${p.field}`);
  return t(`mk.finding.${f.code}`, p);
}
