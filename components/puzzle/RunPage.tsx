'use client';

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { PanelArt } from '@/components/comic/Panel';
import RunPlayer from '@/components/puzzle/RunPlayer';
import RunResult, { RunCells, RunVerdict } from '@/components/puzzle/RunResult';
import { getRating } from '@/lib/puzzles/rating';
import { startRating } from '@/lib/puzzles/runs/ladder';
import { BONUS_MS, PENALTY_MS, STORM_MS, remainingMs, stormEvent, stormStart, type StormState } from '@/lib/puzzles/runs/storm';
import { STREAK, TIMED } from '@/lib/comic/runs';
import { ghostAt } from '@/lib/puzzles/runs/ghost';
import { bestRun, ghostRun, saveRun } from '@/lib/puzzles/runs/store';
import type { PuzzleRunRow } from '@/lib/types';
import type { Puzzle } from '@/lib/puzzles/data';
import { Button } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { ROW_FIGURE } from '@/components/ui/Sheet';
import { T } from '@/components/i18n/T';
import { useT } from '@/components/i18n/I18nProvider';

type Mode = PuzzleRunRow['mode'];
type Info = { start: number; best?: PuzzleRunRow; ghost?: PuzzleRunRow };
// `at`: when it came on the board; `ms`: how long it took, once settled
export type Played = { puzzle: Puzzle; at: number; solved?: boolean /* unset while on the board */; ms?: number };
// `live`: the first puzzle is on the board, and the clock runs; `endedAt`: set when the run ends
type Run = StormState & { id: number; exhausted: boolean; live: boolean; played: Played[]; endedAt?: number };
type Event = { type: 'solve' | 'miss' | 'tick'; now: number };

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const MARK_MS = 30_000;
const BIG = 'font-num text-headline font-bold leading-none';

export const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Streak reuses the storm tally with no clock: one miss ends it.
const step = (mode: Mode, s: StormState, e: Event): StormState =>
  mode === 'streak' ? { ...stormEvent(s, e), deadline: Infinity, over: s.over || e.type === 'miss' } : stormEvent(s, e);

export default function RunPage({ mode }: { mode: Mode }) {
  const t = useT();
  const name = t(`puzzles.runName.${mode}`);
  const timed = mode !== 'streak';
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState('');
  const [run, setRun] = useState<Run | null>(null);
  const [now, setNow] = useState(0);
  const [say, setSay] = useState('');
  const [unsaved, setUnsaved] = useState(false); // <SaveFailed> says why
  const runRef = useRef<Run | null>(null); // the source of truth; `run` mirrors it for rendering
  const mark = useRef(0);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const region = useRef<HTMLDivElement>(null);

  // After a save, so a new best or ghost is already there.
  const load = useCallback(
    () => saving.current
      .then(() => Promise.all([getRating(), bestRun(mode), mode === 'race' ? ghostRun() : undefined]))
      .then(([r, best, ghost]): Info => ({ start: startRating(mode, r.rating), best, ghost })),
    [mode],
  );

  useEffect(() => {
    let alive = true;
    load().then((i) => alive && setInfo(i), (e) => alive && setError(t('puzzles.runsLoadFailed', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [load, t]);

  useEffect(() => { if (run) region.current?.focus({ preventScroll: true }); }, [run?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const fresh = (at: number): StormState => ({ ...stormStart(at), ...(timed ? {} : { deadline: Infinity }) });

  function begin() {
    const at = Date.now();
    const r = { ...fresh(at), id: at, exhausted: false, live: false, played: [] };
    runRef.current = r;
    mark.current = Math.ceil(remainingMs(r, at) / MARK_MS);
    setRun(r);
    setNow(at);
    setSay('');
    setUnsaved(false);
  }

  function update(next: Run) {
    const prev = runRef.current;
    if (!prev || next === prev) return;
    const end = Math.min(Date.now(), next.deadline);
    if (next.over && !prev.over) {
      // a puzzle still on the board when time runs out was never finished: not a miss, and not listed
      next = { ...next, played: next.played.filter((x) => x.solved !== undefined), endedAt: end };
      setSay(''); // no "0:30 left." under the result
    }
    runRef.current = next;
    setRun(next);
    if (!next.over || prev.over) return;
    // The run ends here, exactly once.
    if (next.solved + next.misses === 0) return;
    saving.current = saveRun({ mode, score: next.solved, misses: next.misses, combo: next.bestCombo, solves: next.solves, at: end, durationMs: end - next.startedAt })
      .catch(() => setUnsaved(true));
  }

  // The clock starts with the first puzzle on the board, not while it loads.
  // A puzzle that loads after time-up (before the next tick ends the run) is neither shown nor counted.
  function shown(p: Puzzle): boolean {
    const r = runRef.current;
    if (!r || r.over) return false;
    const at = Date.now();
    if (r.live && at >= r.deadline) {
      apply('tick');
      return false;
    }
    update({ ...r, ...(r.live ? {} : { ...fresh(at), live: true }), played: [...r.played, { puzzle: p, at }] });
    if (!r.live) setNow(at);
    return true;
  }

  function result(id: string, solved: boolean) {
    const r = runRef.current;
    if (!r || r.over) return;
    // a solve after time-up doesn't count (stormEvent): left unset, the run's end drops it
    const at = Date.now();
    if (at < r.deadline) runRef.current = { ...r, played: r.played.map((x) => (x.puzzle.id === id ? { ...x, solved, ms: at - x.at } : x)) };
    apply(solved ? 'solve' : 'miss');
  }

  function apply(type: Event['type']) {
    const prev = runRef.current;
    if (!prev) return;
    const at = Date.now();
    const next: Run = { ...prev, ...step(mode, prev, { type, now: at }) };
    const changed = !(next.over === prev.over && next.solved === prev.solved && next.misses === prev.misses && next.deadline === prev.deadline);
    if (timed && !next.over) {
      // The 30 s marks are crossed by plain ticks too, so check them before the no-change return.
      const words = [];
      if (next.solved > prev.solved) words.push(t('puzzles.say.solve', { count: next.solved }));
      if (next.misses > prev.misses) words.push(t('puzzles.say.miss', { time: clock(remainingMs(next, at)) }));
      const m = Math.ceil(remainingMs(next, at) / MARK_MS);
      if (m < mark.current && !words.length) words.push(t('puzzles.say.left', { time: clock(m * MARK_MS) }));
      mark.current = m;
      if (words.length) setSay(words.join(' '));
    }
    if (changed) update(next);
  }

  const tick = useEffectEvent(() => { setNow(Date.now()); apply('tick'); });
  const ticking = timed && !!run && run.live && !run.over;
  useEffect(() => {
    if (!ticking) return;
    const h = setInterval(tick, 250);
    return () => clearInterval(h);
  }, [ticking]);

  // as leaving the page does: an unfinished run isn't kept
  const stop = () => {
    runRef.current = null;
    setRun(null);
    region.current?.focus({ preventScroll: true }); // the button is gone
    load().then(setInfo, () => {}); // after a finished one the best may be new; else the old one stands
  };

  const again = () => {
    runRef.current = null;
    setRun(null);
    setInfo(null);
    load().then((i) => { setInfo(i); begin(); }, (e) => setError(t('puzzles.runsLoadFailed', { error: (e as Error).message })));
  };

  let body, figures;
  if (error) body = <p role="alert">{error}</p>;
  else if (!info) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!run)
    body = (
      <>
        {/* the rules, drawn; a screen reader gets the sentence */}
        <p className="sr-only">{mode === 'race' && `${t('puzzles.rules.storm')} `}{t(`puzzles.rules.${mode}`)}</p>
        <div aria-hidden="true" className="c-rules">
          {(timed ? TIMED : STREAK).map((p, i) => (
            <div key={i} className="c-panel c-new">
              <PanelArt p={p} />
              {timed && <div className="c-bang">{[clock(STORM_MS), `+${BONUS_MS / 1000}`, `−${PENALTY_MS / 1000}`][i]}{i > 0 && <small> {t('puzzles.rule.sec')}</small>}</div>}
            </div>
          ))}
        </div>
        <div className="c-start">
          <Button variant="primary" onClick={begin}>{t('puzzles.start')}</Button>
          <div className="min-w-0">
            <p className="text-title font-bold">
              {!info.best ? t('puzzles.noRuns') : !info.best.score ? t('puzzles.noSolves')
                : <T k="puzzles.yourBest" vars={{ score: info.best.score }} components={{ n: (x) => <span className="font-num">{x}</span> }} />}
            </p>
            {mode === 'race' && <p>{info.ghost ? t('puzzles.ghostSolved', { score: info.ghost.score }) : t('puzzles.noGhost')}</p>}
          </div>
        </div>
      </>
    );
  else {
    const left = run.over ? 0 : remainingMs(run, now);
    const elapsed = Math.min(now, run.deadline) - run.startedAt;
    const ghost = info.ghost && ghostAt(info.ghost.solves, elapsed);
    const verdict = run.over && (
      <RunVerdict
        verdict={t('puzzles.run.fact', { mode: name, count: run.solved, time: clock((run.endedAt ?? run.startedAt) - run.startedAt) })}
        score={run.solved}
        misses={run.misses}
        combo={run.bestCombo}
        timed={timed}
        previous={info.best?.score}
        attempted={run.solved + run.misses > 0}
        exhausted={run.exhausted}
        unsaved={unsaved}
        onAgain={again}
      />
    );
    // a streak's board stays up after the run, with its figures, and its verdict goes beside the board (under it on
    // phones), so the end of a run doesn't push the board down
    figures = (!run.over || !timed) && (
          <div className={`run-figures flex flex-wrap gap-x-10 gap-y-2 ${timed ? 'items-end' : 'items-center'}`}>
            {timed && (
              <p className={BIG}>
                <span className="sr-only">{t('puzzles.timeLeft')} </span>
                {/* the last 30 s are the rush: the clock goes red */}
                <span data-testid="run-clock" className={left < MARK_MS ? 'text-danger' : ''}>{clock(left)}</span>
              </p>
            )}
            {/* held sideways the menu makes room for the board (globals.css), so the way out is here */}
            <button type="button" data-stop="" data-testid="run-stop" onClick={stop}
              className="hidden min-h-11 cursor-pointer items-center border-3 border-current bg-surface px-3 font-bold sideways:inline-flex">{t('puzzles.board.stop')}</button>
            <p className="flex items-baseline gap-2">
              <span className="text-ink-soft">{t('puzzles.solved')}</span> <span data-testid="run-score" className={BIG}>{run.solved}</span>
            </p>
            {mode === 'race' && !run.over && (
              <p data-testid="race-score" className={ROW_FIGURE}>
                {ghost === undefined ? t('puzzles.race.score', { you: run.solved }) : t('puzzles.race.scoreGhost', { you: run.solved, ghost })}
              </p>
            )}
          </div>
    );
    body = (
      <div className="space-y-4 [--board-above:15.75rem]">{/* the row of puzzles stands over the board */}
        {(!run.over || !timed) && <RunCells played={run.played} />}{/* after a timed run the sheet below has the results */}
        {(!run.over || !timed) && (
          <RunPlayer
            key={run.id}
            mode={mode}
            startRating={info.start}
            stopped={run.over}
            result={timed ? undefined : verdict || undefined}
            onResult={(r) => result(r.puzzleId, r.solved)}
            onShown={shown}
            onExhausted={() => { const r = runRef.current; if (r && !r.over) update({ ...r, over: true, exhausted: true }); }}
          />
        )}
        {run.over && (
          <RunResult played={run.played} score={run.solved}>{timed && verdict}</RunResult>
        )}
      </div>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader id="run-h" title={t(`puzzles.runTitle.${mode}`)} actions={figures} />
      <div ref={region} tabIndex={-1} style={{ outline: 'none' }}>{body}</div>
      <p aria-live="polite" className="sr-only">{say}</p>
    </main>
  );
}
