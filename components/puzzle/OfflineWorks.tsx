'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { engineSaved } from '@/lib/pwa/offline';

// What public/sw.js precaches, or what runs from this browser's own data once a page is cached.
const WORKS = ['games', 'drills', 'kept', 'study', 'analysis'] as const;
const ENGINE: readonly string[] = ['drills', 'analysis'];

// Drills and analysis are promised only once the engine they run on is on this device.
export default function OfflineWorks() {
  const t = useT();
  const [engine, setEngine] = useState(false);
  useEffect(() => { if (typeof caches !== 'undefined') engineSaved().then(setEngine, () => {}); }, []);
  return (
    <>
      <ul className="border-y-[1.5px] border-ink">
        {WORKS.filter((k) => engine || !ENGINE.includes(k)).map((k) => <li key={k} className="border-t border-rule-soft py-2.5 first:border-t-0">{t(`puzzles.offlinePage.works.${k}`)}</li>)}
      </ul>
      <p className="mt-4 text-ink-soft">{t('puzzles.offlinePage.needs')}{!engine && ` ${t('puzzles.offlinePage.noEngine')}`}</p>
    </>
  );
}
