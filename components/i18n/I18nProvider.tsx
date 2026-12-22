'use client';

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { localeHref, type Locale } from '@/lib/i18n/config';
import { formatters } from '@/lib/i18n/format';
import type { Catalog } from '@/lib/i18n/messages';
import { createT, type T } from '@/lib/i18n/t';

const Ctx = createContext<{ locale: Locale; t: T; messages: Catalog }>({ locale: 'en', t: createT('en', {}), messages: {} });

// Mounted by app/[locale]/layout.tsx with the layout's messages, then by components/i18n/Messages.tsx in each segment
// with that segment's: a nested provider adds its messages to its parent's (English already merged in for gaps).
export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Catalog; children: ReactNode }) {
  const parent = useContext(Ctx).messages;
  const value = useMemo(() => {
    const all = { ...parent, ...messages };
    return { locale, messages: all, t: createT(locale, all) };
  }, [locale, parent, messages]);
  return <Ctx value={value}>{children}</Ctx>;
}

export const useLocale = () => useContext(Ctx).locale;
export const useT = () => useContext(Ctx).t;
export const useHref = (path: string) => localeHref(useLocale(), path);
export const useFormat = () => {
  const locale = useLocale();
  return useMemo(() => formatters(locale), [locale]);
};
