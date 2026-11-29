import { LOCALES, type Locale } from '@/lib/enums';
import { DEFAULT_LOCALE } from './config';
import { lookup, makeT, type TFunction } from './translate';
import { en } from './messages/en';
import { hi } from './messages/hi';
import { mr } from './messages/mr';

type Deep<T> = { [K in keyof T]: T[K] extends string ? string : Deep<T[K]> };
/** Every locale must provide exactly the same keys as English (enforced by the compiler). */
export type Messages = Deep<typeof en>;

export { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALE_NAMES } from './config';
export type { TFunction, TParams } from './translate';

const dictionaries: Record<Locale, Messages> = { en, hi, mr };

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function getMessages(locale: Locale): Messages {
  return dictionaries[locale] ?? dictionaries[DEFAULT_LOCALE];
}

/**
 * Namespaces that browser-side components (and the helpers they import) translate, plus those used by server-action
 * success messages, which ActionForm translates in the browser. Only these are sent to the browser; the rest stays on
 * the server. tests/unit.test.ts fails if a client component uses a namespace that is not listed here.
 */
export const CLIENT_NAMESPACES = ['a', 'auth', 'common', 'e', 'enquiry', 'err', 'f', 'm', 'mk', 'nav', 'p', 'site', 'zone'] as const;

/** The active language's dictionary, reduced to what the browser needs. */
export function getClientMessages(locale: Locale): Partial<Messages> {
  const all = getMessages(locale) as unknown as Record<string, unknown>;
  return Object.fromEntries(CLIENT_NAMESPACES.map((ns) => [ns, all[ns]])) as Partial<Messages>;
}

/** Server-side translator: the locale's dictionary with English fallback. */
export function createT(locale: Locale): TFunction {
  return makeT(getMessages(locale), en);
}

export function hasMessage(key: string): boolean {
  return lookup(en, key) !== undefined;
}
