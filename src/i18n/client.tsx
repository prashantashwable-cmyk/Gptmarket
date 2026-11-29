'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Locale } from '@/lib/enums';
import type { Messages } from './index';
import { makeT, type TFunction } from './translate';

const I18nContext = createContext<{ locale: Locale; t: TFunction } | null>(null);

/** Receives only the active language's dictionary, reduced to CLIENT_NAMESPACES (Hindi and Marathi are complete by type, so no fallback is shipped). */
export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Partial<Messages>; children: ReactNode }) {
  const value = useMemo(() => ({ locale, t: makeT(messages) }), [locale, messages]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): { locale: Locale; t: TFunction } {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

export function useT(): TFunction {
  return useI18n().t;
}
