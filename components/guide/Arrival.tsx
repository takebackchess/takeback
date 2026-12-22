'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { splitLocale } from '@/lib/i18n/config';
import { useSolo } from '@/lib/solo';
import { useStepSent } from './sent';

const ArrivalNote = dynamic(() => import('./ArrivalNote')); // only a visit sent from the first week loads it

/** "You are here because…": the line at the top of a page the first week sent you to, until it is put away. Mounted
 *  once in the layout. Focus mode clears it with the rest, and ticks its own step whichever page it is used on. */
export default function Arrival() {
  const [, path] = splitLocale(usePathname());
  const id = useStepSent();
  const solo = useSolo();
  useEffect(() => {
    if (solo) void import('@/lib/firstWeek').then((m) => m.markStep('focus', 'seen')).catch(() => {}); // not stored: the step stays open
  }, [solo]);
  return id && !solo ? <ArrivalNote key={id} id={id} path={path} /> : null;
}
