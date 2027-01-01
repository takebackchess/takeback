'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { db } from '@/lib/db';
import { freshAccuracy } from '@/lib/games';
import { queue, type QueueState } from '@/lib/analysis/queue';
import type { GameRow, OpportunityRow } from '@/lib/types';
import type { Tag } from '@/lib/analysis/tags';
import { ownMove } from '@/lib/comic/own';
import type { Panel } from '@/lib/comic/story';
import { firstImport, ledger, overallRating } from '@/lib/mastery';
import { drillWork, loadStarts } from '@/lib/plan/starts';
import { countedOpportunities, countsInStats } from '@/lib/stats';
import { getStatSpeeds, SPEEDS, type Speed } from '@/lib/settings';
import { heldBack } from '@/lib/review/self';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import { ButtonLink, optionClass, PageHeader, TRACK } from '@/components/ui';
import { sheetTitle } from '@/components/ui/Sheet';
import Joke from '@/components/coach/Joke';

export const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const RELOAD_MS = 15_000;

export const SECTIONS = ['overview', 'patterns', 'thinking', 'openings'] as const;
export type Section = (typeof SECTIONS)[number];
export const sectionHref = (s: Section) => (s === 'overview' ? '/profile' : `/profile/${s}`);

/** What every profile page needs: the analysed games that count, and the settings that decide which do. W7: a game
 *  waiting for your own review counts in every figure once analysed; `held` only hides its per-game verdicts. */
export type Base = { analysed: GameRow[] /* every analysed game */; done: GameRow[] /* those that count, under the speed filter */;
  counted: number /* the games that count at every counted speed, as the verdicts and leaks read them */; pending: number;
  speeds: Speed[]; only?: Speed[] /* the speed filter's, within the setting; unset: all counted */; held: Set<string> };

/** The profile's own speed filter: all = the speeds counted in Settings; it never changes that setting. */
export const SPEED_FILTERS = ['all', 'slow', 'blitz'] as const;
export type SpeedFilter = (typeof SPEED_FILTERS)[number];
const FILTER_SPEEDS: Record<SpeedFilter, Speed[] | undefined> = { all: undefined, slow: ['rapid', 'classical', 'correspondence'], blitz: ['blitz'] };
// shortcut: the pick is module state, so it holds across profile pages for this visit and resets on reload; store it if people ask
let filter: SpeedFilter = 'all';
const listeners = new Set<() => void>();
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
const setFilter = (f: SpeedFilter) => { filter = f; listeners.forEach((l) => l()); };
export const useFilter = () => useSyncExternalStore(subscribe, () => filter, () => 'all' as const);

export async function loadBase(by = filter): Promise<Base> {
  const counted = await getStatSpeeds(), pick = FILTER_SPEEDS[by];
  // a filter narrows the setting, never widens it; games of unknown speed then stay out
  const only = pick && counted.filter((s) => pick.includes(s)), speeds = only ?? counted;
  const [pending, counts, all, analysed, held] = await Promise.all([
    db.games.where('analysis').equals('pending').count(), countsInStats(only), only ? countsInStats() : undefined,
    db.games.where('analysis').equals('done').toArray().then(freshAccuracy), heldBack(),
  ]);
  // W7: a game waiting for your own review counts like any other once analysed, as the plan's season counts it, so
  // the figures aren't only the games you chose to review; until you review it, its drills and its own verdicts wait
  const done = analysed.filter(counts);
  return { analysed, done, counted: all ? analysed.filter(all).length : done.length, pending, speeds, only, held };
}

/** The counted opportunities under the profile's speed filter: the rate tables and charts. */
export const loadOpps = (base: Base): Promise<OpportunityRow[]> => countedOpportunities(base.only);

/** W8: the counted opportunities at every counted speed, whatever the filter: the ledger's verdicts and the leaks'
 *  ranking read these, as the plan does, so a filter is never a fresh look at the test. */
export const verdictOpps = (): Promise<OpportunityRow[]> => countedOpportunities();

/** What you trained and whether it helped, from the opportunities at every counted speed (verdictOpps). */
export async function loadLedger(base: Base, all: OpportunityRow[]) {
  const [attempts, planned, cards] = await Promise.all([db.puzzleAttempts.toArray(), loadStarts(), drillWork()]);
  const overall = overallRating(attempts);
  return { attempts, overall, rows: ledger(attempts, all, overall, firstImport(base.analysed), planned, cards, Date.now()) };
}

/** Your newest mistake among `opps`, of the pattern the page's title names if it names one, drawn for the title card.
 *  A game waiting for your own review gives none away. */
export async function newestMistake(base: Base, opps: OpportunityRow[], tag?: Tag): Promise<Panel | undefined> {
  const last = opps.filter((o) => (tag ? o.missed.includes(tag) : o.bad) && !base.held.has(o.gameId)).sort((a, b) => b.date - a.date || b.ply - a.ply).slice(0, 20);
  const m = (await db.mistakes.bulkGet(last.map((o) => `${o.gameId}:${o.ply}`))).find((x) => x); // a slip too small to be a mistake has no row
  return ownMove(m && { fen: m.fen, uci: m.playedUci });
}

/**
 * One profile page: loads its own data (reloading as the analysis queue finishes games), then the page title, the
 * section strip and the page, or the empty state while no game is analysed. `load` must be a stable function;
 * `start`: what the empty page says first, in place of the joke; `title`, the page's fact once its data is in (the section's name until then); `art`, your move in the title card.
 */
export default function ProfileFrame<D extends { base: Base }>({ section, load, title, art, start, children }: {
  section: Section; load: () => Promise<D>; title?: (data: D) => string; art?: (data: D) => Panel | undefined; start?: ReactNode; children: (data: D) => ReactNode;
}) {
  const [data, setData] = useState<D | null>(null);
  const [error, setError] = useState('');
  const seq = useRef(0);
  const t = useT();
  const picked = useFilter(); // a new pick reloads every mounted profile page
  const speeds = useSpeedsLine(picked === 'all' || section === 'overview' ? data?.base.speeds : undefined);

  useEffect(() => {
    let alive = true;
    let last: QueueState | undefined;
    const reload = () => {
      const my = ++seq.current;
      load().then((d) => { if (alive && my === seq.current) { setData(d); setError(''); } })
        .catch((e) => { if (alive && my === seq.current) setError(t('profile.loadError', { error: (e as Error).message })); });
    };
    // reload as games finish, at most every RELOAD_MS while a long queue runs (each reload reads every game), and
    // always once when the queue goes idle
    let lastAt = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const soon = () => {
      if (timer) return;
      timer = setTimeout(() => { timer = undefined; lastAt = Date.now(); reload(); }, Math.max(0, lastAt + RELOAD_MS - Date.now()));
    };
    const unsub = queue.subscribe((s) => {
      const prev = last;
      last = s;
      if (!prev) return;
      if (s.status === 'idle' && prev.status !== 'idle') { clearTimeout(timer); timer = undefined; reload(); }
      else if (s.gameId !== prev.gameId || s.pending < prev.pending) soon();
    });
    reload(); // the subscription may never report idle
    return () => { alive = false; clearTimeout(timer); unsub(); };
  }, [t, load, picked]);

  if (error) return <main className={MAIN} role="alert">{error}</main>;
  const base = data?.base;
  // the strip stays put while a page loads, so moving between sections doesn't jump; the title turns into a fact
  const named = section === 'overview' ? t('profile.title') : t(`profile.${section}.title`);
  // nothing analysed: the title is the one plain sentence of the empty page
  const empty = base && !base.analysed.length && t(base.pending > 0 ? 'profile.analysing' : 'profile.empty');
  const fact = empty || (data && base?.analysed.length && title ? title(data) : named);
  // the overview is the short list: no drawing and no filter, and its "Look closer" leads to the other sections
  const short = section === 'overview' && !empty;
  const header = short ? <ProfileHeader fact={fact} /> : <>
    <ProfileHeader fact={fact} lead={speeds} art={art && !data ? null : (data && art?.(data)) ?? 'profile'} />
    <ProfileNav current={section} picked={picked} filter={!empty} />
    {/* W8: a filter narrows the rates and charts; the verdicts and the leaks stay on every counted speed */}
    {picked !== 'all' && <p data-testid="speed-note" className="-mt-10 mb-12 text-sm text-ink-soft">{t('profile.speedFilter.note')}</p>}
  </>;
  if (!data || !base) return <main className={short ? `${MAIN} short-page` : MAIN}>{header}<p>{t('home.loading')}</p></main>;
  if (base.analysed.length === 0) // games only of excluded speeds still open the profile, with the note on what counts
    return (
      <main className={MAIN}>
        {header}
        {base.pending > 0 ? <Joke at="profile-analysing" /> : <>
          {start && <div className="mb-6">{start}</div>}
          <div className="flex flex-wrap gap-3">
            <ButtonLink variant="primary" href="/import">{t('home.hero.import')}</ButtonLink>
            <ButtonLink href="/openings/play">{t('nav.play')}</ButtonLink>
          </div>
          {!start && <Joke at="profile-empty" className="mt-10" />}
        </>}
      </main>
    );
  return (
    <main className={short ? `${MAIN} short-page` : MAIN}>
      {header}
      {children(data)}
    </main>
  );
}

/** The profile's header, also on the report: the title as a fact, one small lead line, the page's own actions. */
export function ProfileHeader({ fact, lead, actions, art }: { fact: string; lead?: ReactNode; actions?: ReactNode; art?: Panel | 'profile' | null }) {
  return <PageHeader art={art} title={<span className={`block max-sm:[overflow-wrap:anywhere] max-sm:hyphens-auto ${sheetTitle(fact.length > 32)}`}>{fact}</span>}
    lead={lead && <span className="text-xs">{lead}</span>} actions={actions} />;
}

/** "Counting games played as: …", while Settings counts fewer than every speed; nothing otherwise. */
export function useSpeedsLine(speeds: Speed[] | undefined): ReactNode {
  const t = useT();
  const locale = useLocale();
  return speeds && speeds.length < SPEEDS.length && <>
    {t('profile.speeds', { speeds: new Intl.ListFormat(locale).format(speeds.map((s) => t(`settings.speed.${s}`))) })}{' '}
    <Link href="/settings" className="underline underline-offset-4">{t('profile.speeds.change')}</Link>
  </>;
}

/** The profile's pages as one ruled strip under the title. The speed filter sits at the strip's end as a row of options
 *  (optionClass), on a line of its own under the sections on a phone; with nothing analysed there is nothing to filter. */
function ProfileNav({ current, picked, filter: shown }: { current: Section; picked: SpeedFilter; filter: boolean }) {
  const t = useT();
  // a filter none of whose speeds Settings counts would empty the profile with no reason given: it can't be picked
  const [counted, setCounted] = useState<Speed[]>([...SPEEDS]);
  useEffect(() => { void getStatSpeeds().then(setCounted); }, []);
  return (
    <ProfileStrip current={current}>
      {shown && <div role="group" aria-label={t('profile.speedFilter')} className={`${TRACK} max-sm:mb-3 max-sm:[&>button]:px-2`}>
        {SPEED_FILTERS.map((f) => (
          <button key={f} type="button" aria-pressed={f === picked} onClick={() => setFilter(f)}
            disabled={f !== picked && !!FILTER_SPEEDS[f] && !FILTER_SPEEDS[f]!.some((x) => counted.includes(x))}
            className={`${optionClass(f === picked)} disabled:cursor-not-allowed disabled:text-ink-soft/50`}>
            {t(`profile.speedFilter.${f}`)}
          </button>
        ))}
      </div>}
    </ProfileStrip>
  );
}

/**
 * The strip itself, also on the weekly report: progress is one place, the profile's sections and "This week" (U21).
 * The current page has a 2px ink underline, as Tabs do.
 */
export function ProfileStrip({ current, children }: { current: Section | 'week'; children?: ReactNode }) {
  const t = useT();
  const links = [...SECTIONS.map((s) => [s, sectionHref(s)] as const), ['week', '/report'] as const];
  const list = useRef<HTMLUListElement>(null);
  // a phone scrolls the strip to the current page, which may sit past its edge (the report, the last one)
  useEffect(() => { list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [current]);
  return (
    <div className="tabs mb-6 flex flex-wrap items-center justify-between gap-x-6 border-b border-rule">
      <nav aria-label={t('profile.nav.label')} className="min-w-0 max-w-full max-sm:basis-full">
        {/* one line: too wide for a phone, it scrolls sideways rather than drop one section alone onto a second line;
            the speed filter then takes the next line */}
        <ul ref={list} className="flex scroll-pe-6 gap-x-4 overflow-x-auto whitespace-nowrap sm:gap-x-6">
          {links.map(([s, href]) => (
            <li key={s} className={s === 'week' ? 'relative z-[1] bg-[var(--ground)]' : undefined}>
              <Link href={href} aria-current={s === current ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center text-base hover:text-ink sm:text-[1.125rem] ${
                  s === current ? 'font-medium text-ink underline decoration-ink decoration-2 underline-offset-8' : 'text-ink-soft no-underline'}`}>
                {t(`profile.nav.${s}`)}
              </Link>
            </li>
          ))}
          {/* a phone: there is more to the side. It holds the strip's edge until the last tab comes, then lies under it */}
          <li aria-hidden="true" className="pointer-events-none sticky end-0 -ms-10 flex w-6 shrink-0 items-center justify-end bg-[var(--ground)] text-title font-bold min-[33rem]:hidden">›</li>
        </ul>
      </nav>
      {children}
    </div>
  );
}
