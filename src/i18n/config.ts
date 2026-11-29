import type { Locale } from '@/lib/enums';

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'aiec_locale';
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', hi: 'हिन्दी', mr: 'मराठी' };
