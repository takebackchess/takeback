'use client';

import type { AnchorHTMLAttributes } from 'react';
import { LOCALE_COOKIE, type Locale } from '@/lib/i18n/config';

/** A language link in Settings that remembers the pick for a year, so the bare site URL opens in it (proxy.ts). */
export default function LocalePick({ locale, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { locale: Locale }) {
  return (
    <a {...props} onClick={() => { document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`; }} />
  );
}
