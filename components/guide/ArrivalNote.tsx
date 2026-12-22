'use client';

import { useEffect, useState } from 'react';
import { liveQuery } from 'dexie';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { OttoSays } from '@/components/mascot/OttoSays';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { Button } from '@/components/ui';
import { FIRST_WEEK, loadGuideProgress, markStep, type Progress, type WeekId } from '@/lib/firstWeek';
import { MOVE_EVENT } from '@/lib/moveEvent';
import { sendStep } from './sent';
import './ArrivalNote.css';

const pathOf = (href: string) => href.replace(/#.*$/, '');

// the pages with a position to solve or a game to look at: one line there, no Otto, and it steps back at the first move (DESIGN.md, One Position)
const ON_BOARD = /^\/(games\/|puzzles\/|due$|learn\/|masters\/lessons\/|openings\/)/;
const HAS_OTTO = /^\/(blindfold|masters|openings|profile\/thinking)$/; // Otto already stands on these: one a screen
const LINES = ['review', 'due', 'targeted', 'lesson', 'focus', 'opening', 'masters'] as const;

/** Otto's line on the page a first-week step leads to (and the pages under it: a game's review is under Games). Once the
 *  step is done it offers the next one. */
export default function ArrivalNote({ id, path }: { id: WeekId; path: string }) {
  const t = useT(), { otto } = usePrefs();
  const step = FIRST_WEEK.find((s) => s.id === id); // the stored id may be from an older version
  const here = !!step && (path === pathOf(step.href) || path.startsWith(`${pathOf(step.href)}/`));
  const look = !!step && 'look' in step;
  const [progress, setProgress] = useState<Progress>();
  useEffect(() => {
    if (!here) return;
    if (look) void markStep(id, 'seen').catch(() => {}); // not stored: the step stays open
    const sub = liveQuery(() => loadGuideProgress()).subscribe({ next: setProgress, error: () => {} });
    return () => sub.unsubscribe();
  }, [here, look, id]);
  const line = LINES.find((x) => x === id), board = here && !!line && ON_BOARD.test(path);
  const [played, setPlayed] = useState(false);
  useEffect(() => {
    if (!board || played) return;
    const moved = () => setPlayed(true);
    window.addEventListener(MOVE_EVENT, moved);
    return () => window.removeEventListener(MOVE_EVENT, moved);
  }, [board, played]);
  // the router scrolls to the page under the note, which on a phone leaves the note above the window
  useEffect(() => { if (here) scrollTo({ top: 0, behavior: 'instant' }); }, [here]);
  const done = !!step && progress?.status[FIRST_WEEK.indexOf(step)] === 'done';
  useEffect(() => { if (!here && (done || played)) sendStep(null); }, [here, done, played]); // done and left: coming back later is an ordinary visit
  if (!here) return null;
  const next = done && progress.next !== undefined ? FIRST_WEEK[progress.next] : undefined;
  const close = () => { document.getElementById('main')?.focus({ preventScroll: true }); sendStep(null); };
  // after the first move the words go and their row stays, or the board would jump under the hand
  if (board) return (
    <aside aria-hidden={played || undefined} aria-label={t('guide.here.label')} data-testid="guide-arrival" className="arrival-slim px-4 sm:px-6">
      {!played && (
        <div className="flex h-full items-center gap-x-5 border-b border-rule text-sm leading-5">
          <p>{t(`guide.line.${line!}`)}</p>
          <Button variant="quiet" className="shrink-0 text-sm" onClick={close}>{t('guide.gotIt')}</Button>
        </div>
      )}
    </aside>
  );
  return (
    <aside aria-label={t('guide.here.label')} data-testid="guide-arrival" className="px-4 pt-3 sm:px-6">
      <OttoSays pose={HAS_OTTO.test(path) ? null : 'point'} className={otto && HAS_OTTO.test(path) ? 'border-b border-rule pb-3' : ''} action={(
        <>
          {next && <Link href={next.href} onClick={() => sendStep(next.id)} className="inline-flex min-h-11 items-center link">{t('guide.next', { step: t(`guide.week.${next.id}`) })}</Link>}
          <Button variant="quiet" onClick={close}>{t('guide.gotIt')}</Button>
        </>
      )}>
        <p>{done && !look && <strong className="font-bold">{t('guide.week.done')}. </strong>}{t(`guide.do.${id}`)}</p>
      </OttoSays>
    </aside>
  );
}
