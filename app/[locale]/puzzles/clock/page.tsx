'use client';

import Blank from '@/components/comic/Blank';
import ResetOnHide from '@/components/ResetOnHide';
import FromDue from '@/components/puzzle/FromDue';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import Board from '@/components/Board';
import PuzzleBoard, { BOARD_COLS, LookEngine } from '@/components/puzzle/PuzzleBoard';
import { clock } from '@/components/puzzle/RunPage';
import { Button, ButtonLink, SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { loadClock, loadPace, nextPace, PACE, savePace, type ClockPosition, type Pace } from '@/lib/puzzles/clockDrill';
import { keepMiss } from '@/lib/puzzles/missed';
import { alsoGood, disposeRefuteEngine } from '@/lib/puzzles/refute';
import { toSan } from '@/lib/play/game';
import { recordAttempt } from '@/lib/srs';
import { keyIs } from '@/lib/keys';
import SoloBar from '@/components/puzzle/SoloBar';
import { figurines, San } from '@/components/chess/San';
import ResultBlock from '@/components/puzzle/ResultBlock';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const TICK_MS = 250;
// Spoken at half time, 10 s and 5 s left (those under the budget): often enough to pace yourself, not every second.
const milestones = (budget: number) => [...new Set([Math.round(budget / 2000) * 1000, 10_000, 5000])].filter((m) => m < budget).sort((a, b) => b - a);

/** `shown`: you asked for the move. */
type Result = { solved: boolean; timeMs: number; shown?: boolean };

function ClockPage() {
  const t = useT();
  const format = useFormat();
  const secs = (ms: number) => format.number(ms / 1000, { style: 'unit', unit: 'second', maximumFractionDigits: 1 });
  const [list, setList] = useState<ClockPosition[] | null>(null);
  const [pace, setPace] = useState<Pace>(PACE);
  const [limit, setLimit] = useState<number | null>(null); // this position's clock; null: none
  const [late, setLate] = useState(false); // the clock ran out, the board stays open
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [found, setFound] = useState(0); // in this round, late ones too
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [now, setNow] = useState(0);
  const [say, setSay] = useState('');
  const [started, setStarted] = useState(0); // 0: not started yet
  const [moved, setMoved] = useState<number | null>(null); // when a move went to the engine for checking: the clock stops there
  const marks = useRef<number[]>([]);
  const region = useRef<HTMLDivElement>(null);

  function begin(next: ClockPosition | undefined, p = pace) {
    if (!next) return;
    const at = Date.now();
    const ms = p.off ? null : p.ms;
    setStarted(at);
    setMoved(null);
    setLimit(ms);
    setLate(false);
    marks.current = ms === null ? [] : milestones(ms);
    setNow(at);
    setResult(null);
    setSay(ms === null ? '' : t('puzzles.clock.say.start', { time: secs(ms) }));
  }

  function keepPace(p: Pace) {
    setPace(p);
    void savePace(p).catch(() => {}); // not stored: it holds until the page is left
  }

  useEffect(() => {
    let alive = true;
    Promise.all([loadClock(Date.now()), loadPace()]).then(([d, p]) => {
      if (!alive) return;
      setPace(p);
      setList(d.list); // the clock waits for Start, like the speed runs
    }, (e) => alive && setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t, round]); // loads once a round (again only if the language changes)
  useEffect(() => () => disposeRefuteEngine(), []);

  const p = list?.[i];

  function record(r: Result) {
    if (!p || result) return;
    setResult(r);
    if (r.solved) setFound((n) => n + 1);
    if (limit !== null && !late) keepPace(nextPace(pace, r.solved)); // time up has moved it already
    const at = Date.now();
    void recordAttempt({ puzzleId: p.id, mode: 'clock', solved: r.solved, timeMs: r.timeMs, at })
      .then(() => { if (!r.solved && p.puzzle) return keepMiss(p.puzzle, at); }, () => {}); // not stored: <SaveFailed> says it
  }

  const onDone = (r: { solved: boolean }) => record({ solved: r.solved, timeMs: (moved ?? Date.now()) - started });

  const show = () => record({ solved: false, shown: true, timeMs: Date.now() - started });

  function noClock(off: boolean) {
    const to = { ...pace, off };
    keepPace(to);
    if (!started || result || late || !p) return;
    if (off) setLimit(null); // this position goes on without one
    else begin(p, to);
  }

  function start() {
    begin(p);
    // the board in view under the sticky header: on a phone the intro would otherwise push it below the fold
    requestAnimationFrame(() => { region.current?.focus({ preventScroll: true }); region.current?.scrollIntoView({ block: 'nearest' }); });
  }

  function next() {
    if (!list) return;
    setI((n) => n + 1);
    if (i + 1 === list.length) return setResult(null); // the round's own result takes over, and the focus
    begin(list[i + 1]);
    requestAnimationFrame(() => region.current?.focus({ preventScroll: true }));
  }

  function more() {
    setList(null);
    setStarted(0);
    setI(0);
    setFound(0);
    setRound((n) => n + 1);
    region.current?.focus({ preventScroll: true }); // the button goes away
  }

  const tick = useEffectEvent(() => {
    if (!p) return;
    const at = Date.now();
    setNow(at);
    if (moved !== null) return;
    const left = limit! - (at - started);
    if (left <= 0) {
      setLate(true);
      keepPace(nextPace(pace, false));
      return setSay(t('puzzles.clock.timeUp'));
    }
    let crossed: number | undefined;
    while (marks.current.length && left <= marks.current[0]) crossed = marks.current.shift();
    if (crossed !== undefined) setSay(t('puzzles.say.left', { time: clock(crossed) }));
  });
  const ticking = !!p && !result && started > 0 && limit !== null && !late;
  useEffect(() => {
    if (!ticking) return;
    const h = setInterval(tick, TICK_MS);
    return () => clearInterval(h);
  }, [ticking]);

  // Any result (the board's own Next and keys give way to it): Enter or N moves on from here.
  const over = !!result;
  const keys = useEffectEvent((e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || el.closest?.('input, textarea, select')) return;
    if ((e.key === 'Enter' && !el.closest?.('a, button')) || keyIs(e, 'n')) { e.preventDefault(); next(); }
  });
  useEffect(() => {
    if (!over) return;
    const h = (e: KeyboardEvent) => keys(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [over]);

  const yours = (
    <section aria-labelledby="clock-yours" className="mt-12">
      <SectionHead id="clock-yours">{t('puzzles.clock.yours')}</SectionHead>
      <div className="mt-2 max-w-[36rem] space-y-2">
        {!pace.off && <p data-testid="clock-pace" className="font-medium">{pace.ms === PACE.ms ? t('puzzles.clock.pace', { now: secs(pace.ms) }) : t('puzzles.clock.paceNow', { first: secs(PACE.ms), now: secs(pace.ms) })}</p>}
        <p className="text-ink-soft">{t('puzzles.clock.rule')}</p>
        <label className="flex min-h-11 w-fit items-center gap-3">
          <input type="checkbox" className="size-5 shrink-0 accent-[var(--accent)]" checked={!!pace.off} onChange={(e) => noClock(e.target.checked)} />
          {t('puzzles.clock.off')}
        </label>
      </div>
    </section>
  );

  let body;
  if (error) body = <p role="alert">{error}</p>;
  else if (!list) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!list.length) body = <Blank>{t('puzzles.clock.none')}</Blank>;
  else if (!p) body = (
    <ResultBlock testid="clock-end" verdict={t('puzzles.clock.done', { found, total: list.length })} actions={<>
      <Button variant="primary" onClick={more}>{t('puzzles.clock.more')}</Button>
      <ButtonLink href="/puzzles">{t('puzzles.back')}</ButtonLink>
    </>} />
  );
  else if (!started) body = <Blank action={<Button variant="primary" onClick={start}>{t('puzzles.start')}</Button>} />;
  else {
    const used = result ? result.timeMs : (moved ?? now) - started;
    const left = late || limit === null ? 0 : Math.max(0, limit - used);
    const best = toSan(p.fen, p.bestUci) ?? p.bestUci;
    const from = p.bestUci.slice(0, 2), to = p.bestUci.slice(2, 4);
    const game = p.game && <p><ButtonLink variant="quiet" href={`/games/${encodeURIComponent(p.game.id)}?ply=${p.game.ply}`}>{t('puzzles.openGame')}</ButtonLink></p>;
    const onward = <>
      <Button variant="primary" onClick={next}>{t('puzzles.clock.next')}</Button>
      <p className="note text-sm text-ink-soft pointer-coarse:hidden">{t('puzzles.clock.keys')}</p>
    </>;
    // the clock's verdict is the only result: the board's own (its status, Take it back) gives way to it
    const verdict = !result ? '' : late ? (result.solved ? t('puzzles.clock.late', { time: secs(Math.ceil((result.timeMs - limit!) / 1000) * 1000) }) : t('puzzles.clock.missedFree'))
      : limit === null ? t(result.solved ? 'puzzles.clock.foundFree' : 'puzzles.clock.missedFree', { time: secs(result.timeMs) })
      : t(result.solved ? 'puzzles.clock.found' : 'puzzles.clock.missed', { time: secs(result.timeMs), budget: secs(limit) });
    const answered = result && !result.shown && (
      <ResultBlock testid="clock-result" tone={result.solved ? '' : 'text-danger'} actions={onward} verdict={verdict}>
        <p>{t('puzzles.judge.best')} <San className="font-semibold">{best}</San></p>
        {game}
      </ResultBlock>
    );
    // beside the board (under it on phones), so the board starts at the top; soft rules: the result below keeps the only ink ones
    const strip = (
      <div className="space-y-3 border-b border-rule-soft pb-3">
        <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
          {limit !== null && (
            <>
              <p className="font-num text-headline font-semibold tabular-nums leading-none">
                <span className="sr-only">{t('puzzles.timeLeft')} </span>
                <span data-testid="clock-left" className={left <= 5000 ? 'text-danger' : ''}>{clock(left)}</span>
              </p>
              <p className="font-medium" data-testid="clock-budget">{t('puzzles.clock.budget', { time: secs(limit) })}</p>
            </>
          )}
          <p className="text-ink-soft">{t('puzzles.clock.count', { n: i + 1, total: list.length })}</p>
          <p className="text-ink-soft" data-testid="clock-from">{t(p.game ? 'puzzles.clock.fromGame' : 'puzzles.clock.fromPuzzle')}</p>
        </div>
        {!result && late && <p className="font-medium" data-testid="clock-up">{t('puzzles.clock.timeUp')}</p>}
        {!result && <Button onClick={show}>{t('puzzles.clock.show')}</Button>}
      </div>
    );
    body = result?.shown ? (
          <>
          <SoloBar />
          <div className={BOARD_COLS}>
            <div className="min-w-0">
              <Board fen={p.fen} orientation={p.fen.split(' ')[1] === 'b' ? 'black' : 'white'} interactive={false} arrows={[{ from, to }]} announce={false} />
            </div>
            <div className="min-w-0 space-y-5">
              {strip}
              <ResultBlock testid="clock-shown" verdict={figurines(t('puzzles.clock.shown', { san: best }))} actions={onward}>{game}</ResultBlock>
              <LookEngine key={p.id} fen={p.fen} />
            </div>
          </div>
          </>
    ) : (
          <PuzzleBoard key={p.id} lead={strip} id={p.id} start={{ fen: p.fen, solution: [p.bestUci] }} themes={[]} onDone={onDone} onNext={next}
            alternative={(uci) => { setMoved(Date.now()); return alsoGood(p.fen, uci, p.bestUci); }} result={() => answered} ownShow />
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.clock.title')} lead={t('puzzles.clock.intro')} actions={<FromDue />} />
      <div ref={region} tabIndex={-1} className="scroll-mt-16 outline-none">{body}</div>
      <p aria-live="polite" className="sr-only" data-testid="clock-say">{say}</p>
      {yours}
    </main>
  );
}

/** Coming back loads a new set: a kept answer or place in the old one would show on a position you never saw. */
export default function Page() {
  return <ResetOnHide><ClockPage /></ResetOnHide>;
}
