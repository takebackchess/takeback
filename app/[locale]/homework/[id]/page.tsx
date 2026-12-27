'use client';

import { Suspense, useEffect, useState } from 'react';
import { notFound, useParams } from 'next/navigation';
import { Button, ButtonLink, PageHeader } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { readLink } from '@/lib/share/client';
import { cleanHomework, dueDay, type Homework } from '@/lib/share/homework';
import { LINK_ID } from '@/lib/share/snapshot';
import { addHomework, getHomework } from '@/lib/share/sets';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

/** The student's side of a homework link: what it holds, and "Add to my training" (kept in this browser). */
function HomeworkLink() {
  const t = useT();
  const fmt = useFormat();
  const id = String(useParams<{ id: string }>().id);
  if (!LINK_ID.test(id)) notFound(); // not an address a link could have: no "expired" for a typo
  const [hw, setHw] = useState<Homework | 'expired' | 'error' | null>(null);
  const [added, setAdded] = useState(''); // the title of the set, once it is on this device
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    readLink<unknown>(id).then((r) => {
      if (!alive) return;
      if ('error' in r) return setHw(r.error === 'expired' ? 'expired' : 'error');
      setHw((r.kind === 'homework' && cleanHomework(r.data)) || 'expired');
    });
    getHomework(id).then((s) => alive && setAdded(s?.title ?? ''), () => {});
    return () => { alive = false; };
  }, [id]);

  const start = <ButtonLink variant="primary" href={`/puzzles/homework?set=${encodeURIComponent(id)}`}>{t('homework.start')}</ButtonLink>;
  if (!hw) return <main className={MAIN}>{t('home.loading')}</main>;
  if (hw === 'expired' || hw === 'error') return (
    added ? ( // the link is gone or can't be read, the homework is not
      <main className={MAIN}>
        <PageHeader title={<bdi>{added}</bdi>} lead={t('homework.here')} />
        {start}
      </main>
    ) : <main className={MAIN}>
      <PageHeader title={t(hw === 'expired' ? 'shared.expired' : 'shared.error')} lead={t(hw === 'expired' ? 'shared.expiredLead' : 'shared.errorLead')} />
    </main>
  );

  async function add(h: Homework) {
    try {
      await addHomework(id, h, Date.now());
      setAdded(h.title);
      setMessage(t('homework.added'));
    } catch {
      setMessage(t('homework.addFailed'));
    }
  }
  const due = hw.due && fmt.day(dueDay(hw.due));
  return (
    <main className={MAIN}>
      <PageHeader title={<bdi>{hw.title}</bdi>}
        lead={due ? t('homework.summaryDue', { count: hw.positions.length, date: due }) : t('homework.summary', { count: hw.positions.length })} />
      {/* D13: no box and no tile; the header's rule sits above, and its lead already counts the positions */}
      <div className="max-w-[40rem]">
        <p className="max-w-prose">{t('homework.howTo')}</p>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {added
            ? start
            : <Button variant="primary" onClick={() => void add(hw)}>{t('homework.add')}</Button>}
        </div>
      </div>
      <p role="status" className="mt-4 font-semibold">{message}</p>
    </main>
  );
}

// useParams is runtime data: outside Suspense it blocks the prerender (cacheComponents)
export default function Page() {
  return <Suspense fallback={<main className={MAIN}>{useT()('home.loading')}</main>}><HomeworkLink /></Suspense>;
}
