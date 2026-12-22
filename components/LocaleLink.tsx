'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';
import { useLocale } from '@/components/i18n/I18nProvider';
import { localeHref } from '@/lib/i18n/config';

// next/link that keeps the current locale. The only importer of next/link (lib/i18n/links.test.ts checks).
export default function LocaleLink({ href, ...props }: ComponentProps<typeof Link>) {
  const locale = useLocale();
  const to = typeof href === 'string' ? localeHref(locale, href) : { ...href, pathname: href.pathname && localeHref(locale, href.pathname) };
  return <Link href={to} {...props} />;
}
