'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from '@/components/LocaleLink';
import PuzzleBoard, { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { sendSetEnd } from '@/lib/setEndEvent';
import { askedFrom, dueCards } from '@/lib/srs';
import { db } from '@/lib/db';
import { loadIndex, NOT_OFFLINE, PuzzleLoadError, type Puzzle } from '@/lib/puzzles/data';
import { nextPuzzle } from '@/lib/puzzles/next';
import { getLineLength, setLineLength, LINE_LENGTHS, type LineLength } from '@/lib/settings';
import { addJudging, nextReview, settleCritical, settleLessonMistake, settleMistake, settlePuzzle } from '@/lib/puzzles/play';
import { loadCritical, rescanRecent, type Critical } from '@/lib/puzzles/critical';
import { queue } from '@/lib/analysis/queue';
import { disposeRefuteEngine, weighOwn } from '@/lib/puzzles/refute';
import { DaySet } from '@/lib/plan/day';
import { mistakeStart } from '@/lib/puzzles/mistakeLine';
import MistakeNote from '@/components/puzzle/MistakeNote';
import { ratingProvisional } from '@/lib/puzzles/rating';
import { toSessionStart } from '@/lib/puzzles/session';
import { forTag, trainHref } from '@/lib/puzzles/targets';
import { ownFirst } from '@/lib/puzzles/ownFirst';
import { heldBack } from '@/lib/review/self';
import { loadTargets } from '@/lib/skillRecord';
import { TAG_DRILL, type Tag } from '@/lib/analysis/tags';
import { themeLabel } from '@/lib/puzzles/themes';
import type { MistakeRow } from '@/lib/types';
import CriticalBoard from '@/components/puzzle/CriticalBoard';
import { Button, ButtonLink, Segmented } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { ROW_FIGURE } from '@/components/ui/Sheet';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { T } from '@/components/i18n/T';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import SoloBar from '@/components/puzzle/SoloBar';
import type { T as TFn } from '@/lib/i18n/t';

const MODES = ['targeted', 'rated', 'theme', 'mistakes', 'critical'] as const;
type Mode = (typeof MODES)[number];
type DbMode = Exclude<Mode, 'mistakes' | 'critical'>;

type State =
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'empty'; text: string; missed?: { count: number; left: number /* not found since */; tomorrow: boolean } }
  | { kind: 'held'; n: number /* games waiting for your own review, and no card yet */ }
  | { kind: 'notarget' }
  | { kind: 'notheme' }
  | { kind: 'puzzle'; p: Puzzle; rating: number; n: number /* rated attempts before it */ }
  | { kind: 'mistake'; m: MistakeRow; start: Awaited<ReturnType<typeof mistakeStart>>; again?: boolean /* a second try, practice */ }
  | { kind: 'critical'; c: Critical; left: number }
  | { kind: 'nocritical'; unscanned: number };

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

async function mistakeState(m: MistakeRow, again = false): Promise<State> {
  return { kind: 'mistake', m, start: await mistakeStart(m), again };
}

type Miss = { m: MistakeRow; found?: boolean /* on a second try */ };
/** The end of a round with misses: how many, and whether every one of them is asked again tomorrow (415). */
async function missedOf(misses: Miss[]) {
  const now = Date.now(), tomorrow = new Date(now).setHours(24, 0, 0, 0);
  const cards = await db.cards.bulkGet(misses.map((x) => x.m.id));
  return { count: misses.length, left: misses.filter((x) => !x.found).length, tomorrow: cards.every((c) => c && askedFrom(c.fsrs, now) <= tomorrow) };
}

async function loadNext(mode: Mode, theme: string, tag: Tag | undefined, seen: Set<string>, t: TFn, fromNow: (at: number) => string): Promise<State> {
  if (mode === 'mistakes') {
    const next = (await dueCards()).find((d) => !seen.has(d.card.id));
    if (next) return mistakeState(next.mistake);
    const at = await nextReview();
    const held = at === undefined ? (await heldBack()).size : 0;
    if (held) return { kind: 'held', n: held };
    return { kind: 'empty', text: at === undefined ? t('puzzles.noMistakes') : t('puzzles.noCards', { when: fromNow(at) }) };
  }
  if (mode === 'critical') {
    const { list, scanned, analysed } = await loadCritical();
    const open = list.filter((c) => !seen.has(c.id));
    return open.length ? { kind: 'critical', c: open[0], left: open.length } : { kind: 'nocritical', unscanned: analysed - scanned };
  }
  if (mode === 'theme' && (theme === 'mix' || !Object.hasOwn(await loadIndex(), theme))) return { kind: 'notheme' };
  const own = mode === 'theme' && tag && await ownFirst(tag, seen);
  if (own) return mistakeState(own);
  let keys = mode === 'rated' ? ['mix'] : [theme];
  if (mode === 'targeted') {
    keys = (await loadTargets()).themes;
    if (!keys.length) return { kind: 'notarget' };
  }
  const next = await nextPuzzle(mode, keys, mode === 'theme' ? theme : undefined, seen);
  return next ? { kind: 'puzzle', ...next } : { kind: 'empty', text: t('puzzles.noneLeft') };
}

function Play({ mode, theme, tag }: { mode: Mode; theme: string; tag?: Tag /* the pattern of yours that led here (?for=) */ }) {
  const t = useT();
  const fmt = useFormat();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [result, setResult] = useState<{ before: number; after: number }>();
  const [tick, setTick] = useState(0);
  // This session's tally; `last` is set while the finished puzzle is on screen.
  const [tally, setTally] = useState<{ solved: number; tried: number; last?: boolean }>({ solved: 0, tried: 0 });
  const seen = useRef(new DaySet());
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  // your mistakes: the ones missed this session, and the ones waiting in a second round of them
  const misses = useRef<Miss[]>([]), again = useRef<MistakeRow[]>([]);
  const region = useRef<HTMLDivElement>(null);
  // S5: Lichess modes only; your-mistakes cards and critical moments keep their own lengths
  const [len, setLen] = useState<LineLength>();
  const { level } = usePrefs(); // the default follows the level
  const lichess = mode !== 'mistakes' && mode !== 'critical';
  useEffect(() => {
    let alive = true;
    if (lichess) getLineLength(mode === 'theme' ? theme : undefined).then((v) => alive && setLen(v), () => {});
    return () => { alive = false; };
  }, [lichess, mode, theme, level]);

  useEffect(() => { if (state.kind === 'empty') sendSetEnd(); }, [state.kind]);
  useEffect(() => disposeRefuteEngine, []); // free the Stockfish worker when leaving the page

  // targets trained in a drill of their own (TAG_DRILL) add no puzzles here: link them instead
  const [drills, setDrills] = useState<Tag[]>([]);
  useEffect(() => {
    let alive = true;
    if (mode === 'targeted') loadTargets().then((o) => alive && setDrills(o.tags.filter((x) => TAG_DRILL[x])), () => {});
    return () => { alive = false; };
  }, [mode]);

  useEffect(() => {
    let alive = true;
    saving.current
      .then(async () => {
        if (again.current.length) return mistakeState(again.current[0], true);
        const s = await loadNext(mode, theme, tag, seen.current.today(), t, (at) => fmt.fromNow(at));
        return s.kind === 'empty' && misses.current.length ? { ...s, missed: await missedOf(misses.current) } : s;
      })
      .then((s) => {
        if (!alive) return;
        if (s.kind === 'mistake' && s.again) again.current.shift();
        if (s.kind === 'puzzle') seen.current.today().add(s.p.id);
        if (s.kind === 'mistake') seen.current.today().add(s.m.id);
        if (s.kind === 'critical') seen.current.today().add(s.c.id);
        // a left page that comes back loads a new puzzle too: the last one's result goes with it
        setResult(undefined);
        setTally((x) => ({ ...x, last: undefined }));
        setState(s);
        if (tick > 0) region.current?.focus({ preventScroll: true }); // after "Next puzzle", keep keyboard focus in the puzzle area
      })
      .catch((e) => alive && setState({
        kind: 'error',
        message: e instanceof PuzzleLoadError ? t(e.message === NOT_OFFLINE ? 'puzzles.notOffline' : 'puzzles.loadFailed') : t('puzzles.loadFailedDetail', { error: (e as Error).message }),
      }));
    return () => { alive = false; };
  }, [mode, theme, tag, tick, t, fmt]);

  const next = () => { setState({ kind: 'loading' }); setResult(undefined); setTally((t) => ({ ...t, last: undefined })); setTick((t) => t + 1); };

  // after the attempt this verdict belongs to is saved (saving runs in order)
  const onJudged = (puzzleId: string, j: { bestListed: boolean; missedKinds: string[] }) =>
    void (saving.current ?? Promise.resolve()).then(() => addJudging(puzzleId, j)).catch(() => {});

  const tryAgain = () => { again.current = misses.current.filter((x) => !x.found).map((x) => x.m); next(); };

  function onDone(r: { solved: boolean; timeMs: number; partial?: boolean; calc?: boolean }) {
    if (state.kind === 'mistake' && state.again) { // practice: the first answer keeps its result and its date
      if (r.solved) misses.current = misses.current.map((x) => (x.m.id === state.m.id ? { ...x, found: true } : x));
      return;
    }
    if (state.kind === 'mistake' && mode === 'mistakes' && !r.solved) misses.current.push({ m: state.m });
    setTally((t) => ({ solved: t.solved + Number(r.solved), tried: t.tried + 1, last: r.solved }));
    const fail = () => {}; // <SaveFailed> says it
    if (state.kind === 'puzzle') saving.current = settlePuzzle(state.p, mode as DbMode, r).then(setResult, fail);
    else if (state.kind === 'mistake') saving.current = (mode === 'mistakes' ? settleMistake : settleLessonMistake)(state.m.id, r).catch(fail);
    else if (state.kind === 'critical') saving.current = settleCritical(state.c.id, r).catch(fail);
  }

  const title = mode === 'theme' ? (theme && state.kind !== 'notheme' ? t('puzzles.themePuzzles', { theme: themeLabel(theme, t) }) : t('puzzles.themePuzzlesAny'))
    : mode === 'mistakes' ? t('puzzles.mistakes') : mode === 'critical' ? t('puzzles.critical.title') : t(`puzzles.modeTitle.${mode}`);

  let body, rated;
  const report = tally.tried > 0 && (
    <p data-testid="puzzle-session" className="text-ink-soft"><T k="puzzles.session" vars={{ solved: tally.solved, tried: tally.tried }} components={{ b: (x) => <span className="font-bold text-ink tabular-nums">{x}</span> }} /></p>
  );

  const own = drills.length > 0 && (
    <div data-testid="target-drills" className="text-sm">
      <p className="text-ink-soft">{t('puzzles.ownDrill')}</p>
      <ul className="flex flex-wrap gap-x-4">
        {drills.map((x) => <li key={x}><Link className="link inline-flex min-h-11 items-center" href={trainHref(x)!}>{t(`tag.${x}`)}: {t(`puzzles.${TAG_DRILL[x]!}`)}</Link></li>)}
      </ul>
    </div>
  );

  // an empty diagram where the board will be, so nothing jumps and no stand-in position shows
  if (state.kind === 'loading') body = <><SoloBar ownToggle /><div className={BOARD_COLS}><div aria-hidden="true" className="board-diagram w-full max-w-[var(--board-max,480px)] xl:max-w-[var(--board-max,600px)]"><div className="board-frame board-swatch aspect-square" /></div></div><p className="text-ink-soft">{t('puzzles.loading')}</p></>;
  else if (state.kind === 'error')
    body = <div role="alert" className="space-y-3"><p>{state.message}</p><Button onClick={next}>{t('puzzles.tryAgain')}</Button></div>;
  else if (state.kind === 'empty' && state.missed) {
    const { count, left, tomorrow } = state.missed;
    body = (
      <ResultBlock testid="puzzle-end" verdict={t('puzzles.end.solved', { solved: tally.solved, tried: tally.tried })} actions={<>
        {left > 0 && <Button variant="primary" onClick={tryAgain}>{t('puzzles.end.again', { count: left })}</Button>}
        <ButtonLink variant={left ? undefined : 'primary'} href="/puzzles">{t('puzzles.back')}</ButtonLink>
      </>}>
        <p>{t(tomorrow ? 'puzzles.end.tomorrow' : 'puzzles.end.later', { count })}</p>
        {left === 0 && <p>{t('puzzles.end.found')}</p>}
      </ResultBlock>
    );
  }
  else if (state.kind === 'empty')
    body = <><p className="text-title">{state.text}</p><ButtonLink href="/puzzles">{t('puzzles.back')}</ButtonLink>{report}</>;
  else if (state.kind === 'held')
    body = <p className="max-w-[40rem] text-title"><T k="puzzles.heldGames" vars={{ n: state.n }} components={{ link: (x) => <Link className="link" href="/games">{x}</Link> }} /></p>;
  else if (state.kind === 'notarget')
    body = <>{own}<p><T k={drills.length ? 'puzzles.noTargetDrills' : 'puzzles.noTarget'} components={{ link: (x) => <Link className="link" href="/puzzles/rated">{x}</Link> }} /></p></>;
  else if (state.kind === 'nocritical')
    body = <NoCritical unscanned={state.unscanned} report={report} />;
  else if (state.kind === 'critical') {
    const { c } = state;
    body = (
      <CriticalBoard key={c.id} c={c} themes={[]} onDone={onDone} onJudged={onJudged} onNext={next}>
        {tally.last !== undefined && report}
        <p className="text-sm text-ink-soft">
          {t(c.found ? 'puzzles.critical.found' : 'puzzles.critical.missed')}{' '}
          <span className="tabular-nums">{t('puzzles.critical.left', { count: state.left })}</span>
        </p>
      </CriticalBoard>
    );
  }
  else if (state.kind === 'notheme')
    body = <p className="text-title"><Link className="link" href="/puzzles#theme">{t('puzzles.chooseTheme')}</Link></p>;
  else if (state.kind === 'puzzle') {
    const { p } = state;
    const delta = result && result.after - result.before;
    rated = (
        <p role="status" data-testid="puzzle-rating" className="text-sm text-ink-soft">
          {level !== 'new' && ratingProvisional(state.n + Number(!!result)) ? t('rating.provisional', { what: t('puzzles.rating') }) : t('puzzles.rating')}{' '}
          <span className={`${ROW_FIGURE} text-ink`}>{result ? result.after : state.rating}</span>
          {delta !== undefined && <span className={`font-num font-bold ${delta > 0 ? 'text-accent' : delta < 0 ? 'text-danger' : ''}`}>{` (${delta >= 0 ? '+' : '-'}${Math.abs(delta)})`}</span>}
        </p>
    );
    const lengths = len && !(mode === 'theme' && theme?.startsWith('mateIn')) && ( // a mate in n has its length already
      <div className="space-y-2">
        <Segmented label={t('puzzles.length.label')} value={len} onChange={(v) => { setLen(v); void setLineLength(v); }}
          options={LINE_LENGTHS.map((v) => ({ value: v, label: t(`puzzles.length.${v}`) }))} />
        <p className="note text-sm text-ink-soft">{t('puzzles.length.hint')}</p>
      </div>
    );
    body = (
      <PuzzleBoard id={p.id} start={toSessionStart(p)} themes={p.themes} game={p.game} onDone={onDone} onJudged={onJudged} onNext={next} comesBack={!!result} option={level === 'new' && lengths}>
        {tally.last !== undefined && report}
        {/* it sets the next puzzle, so it stands last in the column, out of the board's way */}
        {level !== 'new' && lengths}
        {own}
      </PuzzleBoard>
    );
  } else {
    const { m } = state;
    const from = (
      <p className="text-sm text-ink-soft">
        {/* the kind of mistake waits for the result: before it, its name would give the move away */}
        {m.tags.length && tally.last !== undefined ? t('puzzles.fromGameTags', { tags: m.tags.map((x) => t(`tag.${x}`)).join(', ') }) : t('puzzles.fromGame')}{' '}
        <ButtonLink variant="quiet" href={`/games/${encodeURIComponent(m.gameId)}?ply=${m.ply}`}>{t('puzzles.openGame')}</ButtonLink>
      </p>
    );
    body = (
      <PuzzleBoard id={m.id} start={state.start} themes={[]} alternative={weighOwn(m)} onDone={onDone} onJudged={state.again ? undefined : onJudged} onNext={next}
        review={<MistakeNote m={m} solution={state.start.solution} />}>{state.again ? <p>{t('puzzles.again.note')}</p> : tally.last !== undefined && report}{from}</PuzzleBoard>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={title} actions={rated} />
      {/* outline as a style: the global :focus-visible ring is unlayered and beats the outline-none utility, so focusing
          this region after "Next puzzle" drew a stray border round the whole puzzle */}
      <div ref={region} tabIndex={-1} style={{ outline: 'none' }} className="space-y-4">{body}</div>
    </main>
  );
}

// Games analysed before critical moments existed carry no gaps: offer to look at the newest ones again.
function NoCritical({ unscanned, report }: { unscanned: number; report: React.ReactNode }) {
  const t = useT();
  const [queued, setQueued] = useState<number>();
  return (
    <>
      <p className="text-title">{t('puzzles.critical.none')}</p>
      {unscanned > 0 && queued === undefined && (
        <div className="space-y-2">
          <p className="max-w-[40rem] text-ink-soft">{t('puzzles.critical.rescanText', { count: unscanned })}</p>
          <Button onClick={async () => { const n = await rescanRecent(); setQueued(n); void queue.start(); }}>{t('puzzles.critical.rescan', { count: Math.min(unscanned, 20) })}</Button>
        </div>
      )}
      {queued !== undefined && <p role="status">{t('puzzles.critical.queued', { count: queued })}</p>}
      <ButtonLink href="/puzzles">{t('puzzles.back')}</ButtonLink>
      {report}
    </>
  );
}

function ModePage() {
  const t = useT();
  const mode = String(useParams<{ mode: string }>().mode);
  const search = useSearchParams(), theme = search.get('theme') ?? '', tag = forTag(search.get('for'));
  if (!(MODES as readonly string[]).includes(mode))
    return <main className={MAIN}>{t('puzzles.noMode')} <Link className="link" href="/puzzles">{t('puzzles.back')}</Link></main>;
  return <Play key={`${mode}:${theme}:${tag}`} mode={mode as Mode} theme={theme} tag={tag} />;
}

export default function PuzzleModePage() {
  const t = useT();
  return <Suspense fallback={<main className={MAIN}>{t('puzzles.loading')}</main>}><ModePage /></Suspense>;
}
