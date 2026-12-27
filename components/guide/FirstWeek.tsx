'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { liveQuery } from 'dexie';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { Otto } from '@/components/mascot/Otto';
import { Button, ButtonLink } from '@/components/ui';
import { FIRST_WEEK, loadGuideProgress, markStep, type Progress, type Status } from '@/lib/firstWeek';
import { getWeekHidden, hideWeek } from '@/lib/settings';
import { Mini, type MiniId } from './Mini';
import { sendStep } from './sent';

type Week = { progress: Progress | null; hidden: boolean; hide(): void };
const Ctx = createContext<Week>({ progress: null, hidden: true, hide: () => {} }); // progress null: not read yet, or no storage to read

/** Reads the first-week signals after the first paint, and again when the stored data they come from changes (an answer
 *  in the session above ticks its step), for everything under it: Today's step, the Guide page's list and its loop. */
export function GuideProgress({ children }: { children: ReactNode }) {
  const [progress, setProgress] = useState<Progress | null>(null);
  const [hidden, setHidden] = useState(true); // Today waits for the stored choice
  useEffect(() => {
    let alive = true;
    getWeekHidden().then((h) => alive && setHidden(h), () => {});
    const sub = liveQuery(() => loadGuideProgress()).subscribe({ next: (p) => {
      setProgress(p);
      if (p.next === undefined) { setHidden(true); void hideWeek().catch(() => {}); } // over: a bot game later does not begin it again (265)
    }, error: () => {} }); // no storage: nothing ticked, no mark
    return () => { alive = false; sub.unsubscribe(); };
  }, []);
  const value = useMemo(() => ({
    progress, hidden,
    // the button goes with its section: focus moves to the page (app/[locale]/layout.tsx #main) instead of being dropped
    hide: () => { document.getElementById('main')?.focus({ preventScroll: true }); setHidden(true); void hideWeek().catch(() => {}); }, // not stored: back on the next visit
  }), [progress, hidden]);
  return <Ctx value={value}>{children}</Ctx>;
}

/** Whether Today still has a first-week step to offer. */
export const useWeekOpen = () => { const { progress, hidden } = useContext(Ctx); return !hidden && progress?.next !== undefined; };

const Tick = () => <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.25"><path d="M2.500 8.500l3.500 3.500 7.500-8.500" /></svg>;
const DAYS = [...new Set(FIRST_WEEK.map((s) => s.day))];
const settled = (s: Status | undefined) => s === 'done' || s === 'skipped';

/** Today's one step of the first week: what it is for, a picture of it, the button that goes there. Gone once every
 *  step is done or skipped, or when it is hidden. `lead`: nothing is due, so this is the page's one thing to do. */
export default function FirstWeek({ lead = false }: { lead?: boolean }) {
  const t = useT();
  const { progress, hidden, hide } = useContext(Ctx), { otto } = usePrefs();
  if (hidden || progress?.next === undefined) return null;
  const s = FIRST_WEEK[progress.next];
  return (
    // after the session it steps back with the rest while a position is solved (.focus-dim)
    <section aria-labelledby="week-h" data-testid="first-week" className={lead ? 'c-boxed' : 'focus-dim c-boxed'}>
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2">
        <h2 id="week-h" className="text-title font-bold">{t('guide.week.today', { day: s.day, days: DAYS.length })}</h2>
        <ol aria-label={t('guide.week.title')} className="flex ps-[1.5px]">
          {DAYS.map((d) => {
            const of = progress.status.filter((_, i) => FIRST_WEEK[i].day === d), over = of.every(settled), done = over && of.includes('done'), on = d === s.day;
            return (
              // ink, not yellow: on Today, where you are is the session's round
              <li key={d} aria-current={on ? 'step' : undefined} className={`-ms-[1.5px] flex size-9 items-center justify-center border-[1.5px] border-ink font-num text-[1.375rem] font-bold leading-none ${on ? 'bg-ink text-paper' : 'bg-surface'}`}>
                {done ? <><span className="sr-only">{d}, {t('guide.week.done')}</span><Tick /></> : over ? <><s aria-hidden="true" className="text-ink-soft">{d}</s><span className="sr-only">{d}, {t('guide.week.skipped')}</span></> : d}
              </li>
            );
          })}
        </ol>
      </div>
      <div className="mt-6 grid items-end gap-x-14 gap-y-8 md:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        {/* a phone keeps Otto beside the button, so the words have the whole width */}
        <div className={otto ? 'grid grid-cols-[auto_minmax(0,1fr)] items-end gap-x-5 border-b-[1.5px] border-ink max-[20rem]:block sm:gap-x-8' : ''}>
          <Otto pose={s.id === 'blindfold' ? 'band' : 'look'} className="row-start-2 size-24 sm:row-span-2 sm:row-start-1 sm:size-36" />
          <div className="col-span-2 sm:col-span-1 sm:col-start-2">
            <h3 data-testid="week-step" className="font-display text-[2.25rem] font-bold leading-[2.25rem] text-balance lg:text-headline">{t(`guide.week.${s.id}`)}</h3>
            <p className="mt-3 max-w-[36rem] text-title font-normal text-pretty max-sm:text-base">{t(`guide.why.${s.id}`)}</p>
          </div>
          <div className="col-start-2 flex flex-wrap items-center gap-x-6 gap-y-2 pb-5 pt-4">
            <ButtonLink variant={lead ? 'primary' : 'secondary'} href={s.href} onClick={() => sendStep(s.id)}>{t('guide.try')}</ButtonLink>
            <Button variant="quiet" onClick={() => void markStep(s.id, 'skipped').catch(() => {})}>{t('guide.week.skip')}</Button>
          </div>
        </div>
        <Mini key={s.id} id={s.id} className="w-full max-w-[20rem] max-md:hidden" />
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-x-6 text-sm">
        <Link href="/guide" className="inline-flex min-h-11 items-center link">{t('guide.week.all')}</Link>
        <Button variant="quiet" onClick={hide}>{t('guide.week.hide')}</Button>
      </p>
    </section>
  );
}

/** The Guide page's list: every step with its picture, one sentence and its button, ticked once the device is read. */
export function WeekList() {
  const t = useT();
  const { progress } = useContext(Ctx);
  return (
    <ol data-testid="week-list" className="mt-3 grid gap-x-14 lg:grid-cols-2">
      {FIRST_WEEK.map((s, i) => {
        const status = progress?.status[i], next = progress?.next === i;
        return (
          <li key={s.id} data-done={status === 'done' || undefined} aria-current={next ? 'step' : undefined}
            className="grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-3 border-t-[1.5px] border-ink py-5 sm:grid-cols-[12rem_minmax(0,1fr)]">
            <Mini id={s.id} className="w-full max-w-[12rem]" />
            <div>
              <p className="flex min-h-5 items-center gap-2 text-sm text-ink-soft">
                {next ? <span className="bg-now px-1.5 font-bold text-on-now">{t('guide.day', { day: s.day })}</span> : t('guide.day', { day: s.day })}
                {status === 'done' && <span className="inline-flex items-center gap-1.5 font-semibold text-accent"><Tick />{t('guide.week.done')}</span>}
              </p>
              <h3 id={`week-${s.id}`} className="mt-1 text-title font-bold">{t(`guide.week.${s.id}`)}</h3>
              <p className="mt-1 text-ink-soft">{t(`guide.why.${s.id}`)}</p>
              <ButtonLink id={`try-${s.id}`} aria-labelledby={`try-${s.id} week-${s.id}`} variant={next ? 'primary' : 'secondary'} href={s.href} onClick={() => sendStep(s.id)} className="mt-3">{t('guide.try')}</ButtonLink>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

const STATIONS = [
  { id: 'games', mini: 'games', steps: [1] },
  { id: 'mistakes', mini: 'review', steps: [2] },
  { id: 'cards', mini: 'due', steps: [3, 4, 5] },
  { id: 'better', mini: 'better', steps: [6] },
] as const satisfies readonly { id: string; mini: MiniId; steps: number[] }[];

const Head = ({ className }: { className: string }) => <svg aria-hidden="true" viewBox="0 0 14 14" className={`absolute size-3.5 ${className}`}><path d="M1 0 13 7 1 14Z" fill="var(--ink)" /></svg>;

/** The loop the app runs, as one drawing: a track with four stations, and Otto on it where the player is now. */
export function Loop() {
  const t = useT();
  const step = useContext(Ctx).progress?.step, { otto } = usePrefs();
  return (
    <div data-testid="guide-loop" className={`relative max-lg:ps-7 lg:pb-14 ${otto ? 'lg:pt-32' : 'lg:pt-14'}`}>
      {/* the track: a closed line round the stations from 1024px, a line down the side below it */}
      <div aria-hidden="true" className={`absolute inset-y-2 start-1.5 border-s-2 border-ink lg:inset-x-0 lg:bottom-4 lg:border-2 ${otto ? 'lg:top-32' : 'lg:top-14'}`}>
        <Head className="-start-2 bottom-0 rotate-90 lg:hidden" />
        {['lg:start-[24%]', 'lg:start-[49%]', 'lg:start-[74%]'].map((x) => <Head key={x} className={`${x} -top-2 max-lg:hidden`} />)}
        <Head className="-bottom-2 start-1/2 rotate-180 max-lg:hidden" />
      </div>
      <ol className="grid gap-y-9 lg:grid-cols-4">
        {STATIONS.map((s) => {
          const on = step !== undefined && (s.steps as readonly number[]).includes(step);
          return (
            <li key={s.id} aria-current={on ? 'step' : undefined} className="relative lg:px-5 lg:pt-5">
              <div className={`flex items-end gap-2 max-lg:mb-3 ${otto ? 'max-lg:border-b-[1.5px] max-lg:border-ink' : ''} lg:absolute lg:bottom-full lg:start-5 ${on ? '' : 'hidden'}`}>
                <Otto pose="look" className="size-24 lg:size-28" />
                {on && <span data-testid="guide-here" className="mb-3 whitespace-nowrap bg-now px-2 py-0.5 text-sm font-bold text-on-now">{t('guide.here')}</span>}
              </div>
              <Mini id={s.mini} className="w-full max-w-[15rem]" />
              <h3 className="mt-3 text-title font-bold">{t(`guide.loop.${s.id}`)}</h3>
              <p className="mt-1 max-w-[32rem] text-ink-soft">{t(`guide.loop.${s.id}.text`)}</p>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

