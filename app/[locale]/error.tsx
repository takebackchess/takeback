'use client';

import { useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { Button } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';
import { splitLocale } from '@/lib/i18n/config';

// A page that throws lands here, inside the [locale] layout: nav, footer and the layout's messages (root in
// lib/i18n/route-keys.json) still work. The digest names the error in the server's logs; the feedback form sends it on.
// "Try again" loads the whole page: code that did not arrive once stays missing until then (397).
export default function ErrorPage({ error }: { error: unknown }) {
  const t = useT();
  const [path, setPath] = useState('');
  useEffect(() => {
    console.error(error);
    setPath(splitLocale(window.location.pathname)[1]); // eslint-disable-line react-hooks/set-state-in-effect -- the address, once mounted
  }, [error]);
  const digest = error instanceof Error && 'digest' in error && typeof error.digest === 'string' ? error.digest : '';
  const q = new URLSearchParams({ ...(path && { from: path }), ...(digest && { digest }) });
  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <h1 className="rule-double text-headline font-bold">{t('error.title')}</h1>
      <div className="mt-8 max-w-[36rem] space-y-4">
        <p className="text-title">{t('error.text')}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>{t('error.retry')}</Button>
        <p className="flex flex-wrap gap-x-4">
          <Link className="link" href="/">{t('notFound.home')}</Link>
          <Link className="link" href={`/feedback?${q}`}>{t('error.report')}</Link>
        </p>
      </div>
    </main>
  );
}
