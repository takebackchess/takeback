'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { ButtonLink } from '@/components/ui';
import { getOtto } from '@/lib/otto/book';
import { ottoSkipped } from '@/lib/settings';
import { DAYS, titleKey, waiting, type OttoBook } from '@/lib/otto/play';
import { dayKey } from '@/lib/plan/day';

/** On Today, for someone who began Otto's week and has games since: the page that was promised for today (342). */
export default function OttoToday() {
  const t = useT();
  const [book, setBook] = useState<OttoBook>();
  useEffect(() => { Promise.all([getOtto(), ottoSkipped()]).then(([b, skipped]) => { if (!skipped && (b.days.length || b.now) && waiting(b, dayKey(Date.now())).length) setBook(b); }, () => {}); }, []);
  if (!book) return null;
  const d = book.days.length;
  return (
    <section aria-labelledby="otto-today" className="c-boxed mt-8 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
      <div>
        <h2 id="otto-today" className="text-title font-bold">{t('otto.today.h')}</h2>
        <p className="mt-1">{t(d < DAYS ? titleKey(d, book) : 'otto.today.back')}</p>
      </div>
      <ButtonLink variant="secondary" href="/otto">{t('otto.today.go')}</ButtonLink>
    </section>
  );
}
