'use client';

import { useEffect, useRef, useState } from 'react';
import PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import { Button, Segmented, SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { NOT_OFFLINE, PuzzleLoadError } from '@/lib/puzzles/data';
import { toSessionStart } from '@/lib/puzzles/session';
import { away, boardMs, current, drawNewSet, loadSet, nextCycle, order, record, results, saveProgress, saveSet, SIZES, target, visibility, type CycleSet } from '@/lib/puzzles/cycle';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
type Size = `${(typeof SIZES)[number]}`;

export default function CyclePage() {
  const t = useT();
  const fmt = useFormat();
  const [set, setSet] = useState<CycleSet | null | undefined>(); // undefined: loading, null: none yet
  const [picking, setPicking] = useState(false);
  const [size, setSize] = useState<Size>('25');
  const [drawing, setDrawing] = useState(false);
  const [short, setShort] = useState(0); // the set just drawn holds fewer puzzles than asked for
  const [error, setError] = useState('');
  const [at, setAt] = useState(0); // the puzzle on screen; the stored `done` moves on as soon as it's answered

  useEffect(() => {
    let alive = true;
    loadSet().then((s) => { if (!alive) return; setSet(s ?? null); if (s) setAt(current(s).done); },
      (e) => alive && setError(t('puzzles.loadFailedDetail', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t]);

  const n = set ? set.cycles.length : 0;
  const list = set ? order(set, n) : [];
  const puzzle = set && at < list.length ? list[at] : undefined;
  const slot = puzzle && set ? `${set.startedAt}:${n}:${at}` : ''; // this set, this cycle, this puzzle

  // The board times a puzzle from playable to its first answer; the time the page was hidden comes off that.
  const hidden = useRef(away(false, 0));
  const recorded = useRef('');
  useEffect(() => {
    if (!slot) return;
    hidden.current = away(document.hidden, performance.now());
    const onVis = () => { hidden.current = visibility(hidden.current, document.hidden, performance.now()); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [slot]);

  const saveFailed = (e: unknown) => setError(t('puzzles.saveFailed', { error: (e as Error).message }));
  // shown at once; if another tab is further on, the board goes on from there (after this puzzle, if it's the same cycle)
  const save = (s: CycleSet) => {
    setSet(s);
    saveProgress(s).then((kept) => {
      if (kept === s) return;
      setSet(kept);
      if (kept.startedAt !== s.startedAt || kept.cycles.length !== s.cycles.length || current(s).done === 0) setAt(current(kept).done);
    }, saveFailed);
  };

  function onDone(r: { solved: boolean; timeMs: number }) {
    if (!set || !slot || recorded.current === slot) return;
    recorded.current = slot;
    save(record(set, r.solved, boardMs(r.timeMs, hidden.current, performance.now()), Date.now()));
  }

  async function start() {
    setDrawing(true);
    setError('');
    try {
      const s = await drawNewSet(Number(size), Date.now(), set?.puzzles.map((p) => p.id));
      if (!s.puzzles.length) { setError(t('puzzles.cycle.none')); return; }
      setSet(s);
      saveSet(s).catch(saveFailed);
      setShort(s.puzzles.length < Number(size) ? s.puzzles.length : 0);
      setAt(0);
      setPicking(false);
    } catch (e) {
      setError(e instanceof PuzzleLoadError ? t(e.message === NOT_OFFLINE ? 'puzzles.notOffline' : 'puzzles.loadFailed') : t('puzzles.loadFailedDetail', { error: (e as Error).message }));
    } finally { setDrawing(false); }
  }

  const dur = (ms: number) => ms < 60_000
    ? fmt.number(Math.round(ms / 1000), { style: 'unit', unit: 'second', unitDisplay: 'short' })
    : fmt.number(ms / 60_000, { style: 'unit', unit: 'minute', unitDisplay: 'short', maximumFractionDigits: ms < 600_000 ? 1 : 0 });

  // shown over the current set, which stays mounted so its puzzle and time are kept if you keep it
  const picker = (set === null || picking) && (
    <section aria-labelledby="cycle-new" className="space-y-4">
      <SectionHead id="cycle-new">{t('puzzles.cycle.pick')}</SectionHead>
      <p className="max-w-[40rem] text-ink-soft">{t('puzzles.cycle.pickText')}</p>
      <Segmented label={t('puzzles.cycle.size')} value={size} onChange={setSize}
        options={SIZES.map((v) => ({ value: `${v}` as Size, label: fmt.number(v) }))} />
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" disabled={drawing} onClick={start}>{t(drawing ? 'puzzles.cycle.drawing' : 'puzzles.cycle.start')}</Button>
        {set && <Button variant="quiet" disabled={drawing} onClick={() => setPicking(false)}>{t('puzzles.cycle.keep')}</Button>}
      </div>
    </section>
  );

  let body;
  if (set === undefined) body = !error && <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (set) {
    const c = current(set);
    const total = set.puzzles.length;
    const rows = results(set);
    const goal = target(set);
    body = (
      <>
        {short > 0 && <p data-testid="cycle-short">{t('puzzles.cycle.short', { count: short })}</p>}
        {puzzle ? (
            <PuzzleBoard lead={
              <p role="status" data-testid="cycle-progress" className="text-ink-soft tabular-nums">
                {t('puzzles.cycle.progress', { n, i: Math.min(at + 1, total), total, time: dur(c.ms) })}
              </p>} key={slot} id={puzzle.id} start={toSessionStart(puzzle)} themes={puzzle.themes} game={puzzle.game}
              onDone={onDone} onNext={() => setAt(current(set).done)} />
        ) : (
          <div className="space-y-4">
            <p role="status" data-testid="cycle-done" className="text-title font-semibold">
              {t('puzzles.cycle.done', { n, time: dur(c.ms), solved: c.solved, total })}
            </p>
            <Button variant="primary" onClick={() => { save(nextCycle(set, Date.now())); setAt(0); }}>{t('puzzles.cycle.next', { n: n + 1 })}</Button>
          </div>
        )}
        {goal && <p data-testid="cycle-target" className="w-fit rounded-md bg-[color-mix(in_srgb,var(--mark)_16%,var(--surface))] px-3 py-1.5 text-title font-semibold tabular-nums">{t('puzzles.cycle.target', { time: dur(goal.ms), n: goal.of })}</p>}
        <section aria-labelledby="cycle-log" className="mt-12 space-y-4">
          <SectionHead id="cycle-log">{t('puzzles.cycle.log')}</SectionHead>
          {rows.length === 0 ? <p className="text-ink-soft">{t('puzzles.cycle.noCycles')}</p> : (
            <div className="max-w-[36rem] overflow-hidden rounded-md border border-rule bg-surface">
            <table data-testid="cycle-log" className="w-full border-collapse text-start tabular-nums">
              <thead>
                <tr className="border-b border-rule bg-surface-2 text-sm">
                  <th scope="col" className="py-2.5 ps-4 pe-4 text-start font-medium text-ink-soft">{t('puzzles.cycle.colCycle')}</th>
                  <th scope="col" className="py-2.5 pe-4 text-end font-medium text-ink-soft">{t('puzzles.cycle.colTime')}</th>
                  <th scope="col" className="py-2.5 pe-4 text-end font-medium text-ink-soft">{t('puzzles.cycle.colChange')}</th>
                  <th scope="col" className="py-2.5 pe-4 text-end font-medium text-ink-soft">{t('puzzles.cycle.colFirst')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.n} className="border-b border-rule last:border-b-0">
                    <th scope="row" className="py-2.5 ps-4 pe-4 text-start font-medium">{fmt.number(r.n)}</th>
                    <td className="py-2.5 pe-4 text-end">{dur(r.ms)}</td>
                    {/* faster than the cycle before (a fall in time) in the accent, slower in the danger colour */}
                    <td className={`py-2.5 pe-4 text-end${r.change === undefined || r.change === 0 ? '' : r.change < 0 ? ' text-accent' : ' text-danger'}`}>{r.change === undefined ? '—' : fmt.percent(r.change, { signDisplay: 'exceptZero', maximumFractionDigits: 0 })}</td>
                    <td className="py-2.5 pe-4 text-end">
                      {t('puzzles.cycle.first', { solved: r.solved, total: r.total })}
                      {r.gained !== undefined && ` (${fmt.number(r.gained, { signDisplay: 'exceptZero' })})`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
          <p className="note text-sm text-ink-soft">{t('puzzles.cycle.unrated')}</p>
        </section>
      </>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.cycle.title')} lead={t('puzzles.cycle.intro')}
        actions={set && !picking && <Button onClick={() => { if (window.confirm(t('puzzles.cycle.confirmNew'))) setPicking(true); }}>{t('puzzles.cycle.new')}</Button>} />
      {picker && <div className="mb-12">{picker}</div>}
      <div className="space-y-4">{body}</div>
      {error && <p role="alert" className="mt-4 font-bold text-danger">{error}</p>}
    </main>
  );
}
