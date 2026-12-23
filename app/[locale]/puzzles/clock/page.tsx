'use client';

import Blank from '@/components/comic/Blank';
import ResetOnHide from '@/components/ResetOnHide';
import FromDue from '@/components/puzzle/FromDue';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import Board from '@/components/Board';
import PuzzleBoard, { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import { clock } from '@/components/puzzle/RunPage';
import { Button, ButtonLink, SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { COL_HEAD, ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { clockProgress, loadClock, type ClockPosition, type ClockStats } from '@/lib/puzzles/clockDrill';
import { alsoGood, disposeRefuteEngine } from '@/lib/puzzles/refute';
import { toSan } from '@/lib/play/game';
import { recordAttempt } from '@/lib/srs';
import type { AttemptRow } from '@/lib/types';
import { keyIs } from '@/lib/keys';
import { LiveBoard } from '@/lib/solo';
import { figurines, San } from '@/components/chess/San';
import ResultBlock from '@/components/puzzle/ResultBlock';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const TICK_MS = 250;
// Spoken at half time, 10 s and 5 s left (those under the budget): often enough to pace yourself, not every second.
const milestones = (budget: number) => [...new Set([Math.round(budget / 2000) * 1000, 10_000, 5000])].filter((m) => m < budget).sort((a, b) => b - a);

type Result = { solved: boolean; timeMs: number; timeout?: boolean };

function ClockPage() {
  const t = useT();
  const format = useFormat();
  const secs = (ms: number) => format.number(ms / 1000, { style: 'unit', unit: 'second', maximumFractionDigits: 1 });
  const [list, setList] = useState<ClockPosition[] | null>(null);
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [error, setError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [i, setI] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [now, setNow] = useState(0);
  const [say, setSay] = useState('');
  const [started, setStarted] = useState(0); // 0: not started yet
  const [moved, setMoved] = useState<number | null>(null); // when a move went to the engine for checking: the clock stops there
  const marks = useRef<number[]>([]);
  const region = useRef<HTMLDivElement>(null);

  function begin(p: ClockPosition | undefined) {
    if (!p) return;
    const at = Date.now();
    setStarted(at);
    setMoved(null);
    marks.current = milestones(p.budgetMs);
    setNow(at);
    setResult(null);
    setSay(t('puzzles.clock.say.start', { time: secs(p.budgetMs) }));
  }

  useEffect(() => {
    let alive = true;
    loadClock().then((d) => {
      if (!alive) return;
      setList(d.list);
      setAttempts(d.attempts); // the clock waits for Start, like the speed runs
    }, (e) => alive && setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t]); // loads once (again only if the language changes)
  useEffect(() => () => disposeRefuteEngine(), []);

  const p = list?.[i];

  function record(r: Result) {
    if (!p || result) return;
    const a: AttemptRow = { puzzleId: p.id, mode: 'clock', solved: r.solved, timeMs: Math.min(r.timeMs, p.budgetMs), budgetMs: p.budgetMs, at: Date.now() };
    setResult(r);
    setAttempts((xs) => [...xs, a]);
    if (r.timeout) setSay(t('puzzles.clock.timeUp', { san: toSan(p.fen, p.bestUci) ?? p.bestUci }));
    recordAttempt(a).catch((e) => setSaveError(t('puzzles.saveFailed', { error: (e as Error).message })));
  }

  function onDone(r: { solved: boolean }) {
    if (!p) return;
    const used = (moved ?? Date.now()) - started;
    // a move in the last tick before the clock showed zero is still too late
    record({ solved: r.solved && used <= p.budgetMs, timeMs: used });
  }

  function start() {
    begin(p);
    // the board in view under the sticky header: on a phone the intro would otherwise push it below the fold
    requestAnimationFrame(() => { region.current?.focus({ preventScroll: true }); region.current?.scrollIntoView({ block: 'nearest' }); });
  }

  function next() {
    if (!list) return;
    setI((n) => n + 1);
    begin(list[i + 1]);
    requestAnimationFrame(() => region.current?.focus({ preventScroll: true }));
  }

  const tick = useEffectEvent(() => {
    if (!p) return;
    const at = Date.now();
    setNow(at);
    if (moved !== null) return;
    const left = p.budgetMs - (at - started);
    if (left <= 0) return record({ solved: false, timeMs: p.budgetMs, timeout: true });
    let crossed: number | undefined;
    while (marks.current.length && left <= marks.current[0]) crossed = marks.current.shift();
    if (crossed !== undefined) setSay(t('puzzles.say.left', { time: clock(crossed) }));
  });
  const ticking = !!p && !result && started > 0;
  useEffect(() => {
    if (!ticking) return;
    const h = setInterval(tick, TICK_MS);
    return () => clearInterval(h);
  }, [ticking]);

  // Any result (the board's own Next and keys give way to it): Enter or N moves on from here.
  const timedOut = !!result?.timeout;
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

  // no clock reads while rendering (prerendering forbids them): before a drill starts, "now" is the latest attempt
  const progress = clockProgress(attempts, now || attempts.reduce((m, a) => Math.max(m, a.at), 0));
  const cell = (s: ClockStats, k: 'solvedPct' | 'usedPct') => (s.n ? format.percent(s[k] / 100) : '—');
  const score = (
    <section aria-labelledby="clock-progress" className="mt-12">
      <SectionHead id="clock-progress">{t('puzzles.clock.progress')}</SectionHead>
      {progress.recent.n + progress.before.n === 0 ? <p className="mt-2 text-ink-soft">{t('puzzles.clock.noAttempts')}</p> : (
        <>
          <Sheet data-testid="clock-progress" className="mt-4 max-w-[36rem] text-start tabular-nums">
            <thead>
              <tr>
                <th scope="col" className={`${COL_HEAD} text-start`}>{t('puzzles.clock.period')}</th>
                <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.clock.positions')}</th>
                <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.clock.solvedPct')}</th>
                <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.clock.usedPct')}</th>
              </tr>
            </thead>
            <tbody>
              {([['week', progress.recent], ['before', progress.before]] as const).map(([k, s]) => (
                <tr key={k} className={ROW_CELLS}>
                  <th scope="row" className="pe-2 text-start font-medium">{t(`puzzles.clock.${k}`)}</th>
                  <td className={`${ROW_FIGURE} text-end`}>{s.n}</td>
                  <td className={`${ROW_FIGURE} text-end`}>{cell(s, 'solvedPct')}</td>
                  <td className={`${ROW_FIGURE} text-end`}>{cell(s, 'usedPct')}</td>
                </tr>
              ))}
            </tbody>
          </Sheet>
          <p className="mt-3 note text-sm text-ink-soft">{t('puzzles.clock.usedHint')}</p>
        </>
      )}
    </section>
  );

  let body;
  if (error) body = <p role="alert">{error}</p>;
  else if (!list) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!p) body = <Blank done={!!(list.length)}>{t(list.length ? 'puzzles.clock.done' : 'puzzles.clock.none')}</Blank>;
  else if (!started) body = <Blank action={<Button variant="primary" onClick={start}>{t('puzzles.start')}</Button>} />;
  else {
    const used = result ? result.timeMs : (moved ?? now) - started;
    const left = Math.max(0, p.budgetMs - used);
    const best = toSan(p.fen, p.bestUci) ?? p.bestUci;
    const from = p.bestUci.slice(0, 2), to = p.bestUci.slice(2, 4);
    const game = <p><ButtonLink variant="quiet" href={`/games/${encodeURIComponent(p.gameId)}?ply=${p.ply}`}>{t('puzzles.openGame')}</ButtonLink></p>;
    const onward = <>
      <Button variant="primary" onClick={next}>{t('puzzles.clock.next')}</Button>
      <p className="note text-sm text-ink-soft pointer-coarse:hidden">{t('puzzles.clock.keys')}</p>
    </>;
    // the clock's verdict is the only result: the board's own (its status, Try again, One move back) gives way to it
    const answered = result && !result.timeout && (
      <ResultBlock testid="clock-result" tone={result.solved ? '' : 'text-danger'} actions={onward}
        verdict={t(result.solved ? 'puzzles.clock.found' : 'puzzles.clock.missed', { time: secs(result.timeMs), budget: secs(p.budgetMs) })}>
        <p>{t('puzzles.judge.best')} <San className="font-semibold">{best}</San></p>
        {game}
      </ResultBlock>
    );
    // beside the board (under it on phones), so the board starts at the top; soft rules: the result below keeps the only ink ones
    const strip = (
          <div className="flex flex-wrap items-end gap-x-8 gap-y-2 border-b border-rule-soft pb-3">
            <p className="font-num text-headline font-semibold tabular-nums leading-none">
              <span className="sr-only">{t('puzzles.timeLeft')} </span>
              <span data-testid="clock-left" className={left <= 5000 ? 'text-danger' : ''}>{clock(left)}</span>
            </p>
            <p className="font-medium" data-testid="clock-budget">{t('puzzles.clock.budget', { time: secs(p.budgetMs) })}</p>
            <p className="text-ink-soft">{t('puzzles.clock.count', { n: i + 1, total: list.length })}</p>
          </div>
    );
    const spent = <p className="text-sm text-ink-soft">{t(p.lowClock ? 'puzzles.clock.spentLow' : 'puzzles.clock.spent', { time: secs(p.spentMs) })} {t('puzzles.clock.formula')}</p>;
    body = timedOut ? (
          <div className={BOARD_COLS}>
            <LiveBoard />
            <div className="min-w-0">
              <Board fen={p.fen} orientation={p.fen.split(' ')[1] === 'b' ? 'black' : 'white'} interactive={false} arrows={[{ from, to }]} announce={false} />
            </div>
            <div className="min-w-0 space-y-5">
              {strip}
              <ResultBlock testid="clock-timeout" verdict={figurines(t('puzzles.clock.timeUp', { san: best }))} actions={onward}>{game}</ResultBlock>
              {spent}
            </div>
          </div>
    ) : (
          <PuzzleBoard key={p.id} lead={strip} id={p.id} start={{ fen: p.fen, solution: [p.bestUci] }} themes={[]} onDone={onDone} onNext={next}
            alternative={(uci) => { setMoved(Date.now()); return alsoGood(p.fen, uci, p.bestUci); }} result={() => answered}>{spent}</PuzzleBoard>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.clock.title')} lead={t('puzzles.clock.intro')} actions={<FromDue />} />
      <div ref={region} tabIndex={-1} className="scroll-mt-16 outline-none">{body}</div>
      <p aria-live="polite" className="sr-only" data-testid="clock-say">{say}</p>
      {saveError && <p role="alert" className="mt-4 font-bold text-danger">{saveError}</p>}
      {score}
    </main>
  );
}

/** Coming back loads a new set: a kept answer or place in the old one would show on a position you never saw. */
export default function Page() {
  return <ResetOnHide><ClockPage /></ResetOnHide>;
}
