'use client';

import Blank from '@/components/comic/Blank';
import ResetOnHide from '@/components/ResetOnHide';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Board from '@/components/Board';
import { describePosition } from '@/lib/puzzles/describe';
import { Button, ButtonLink, SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { ScoreSheet } from '@/components/puzzle/ScoreSheet';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { yourScore } from '@/lib/analysis/score';
import { loadCompare, type Comparison } from '@/lib/puzzles/compare';
import { recordAttempt } from '@/lib/srs';
import type { AttemptRow, Score } from '@/lib/types';
import { keyIs } from '@/lib/keys';
import { figurines, San } from '@/components/chess/San';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import ResultBlock from '@/components/puzzle/ResultBlock';

// disabled before an answer: the plate drops to soft ink on the page, still above 4.5:1 in dark (a 50% plate was 3.7:1)
const NEXT_OFF = 'disabled:bg-transparent! disabled:border-rule-strong! disabled:text-ink-soft! disabled:opacity-100!';
const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
// an answer: a ruled row, its number in plain figures at the left; the chosen one ink (D13: never yellow)
const ANSWER = 'group flex min-h-11 w-full items-center gap-3 px-2 py-2 text-start transition-colors duration-150 hover:bg-surface-2' +
  ' disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent aria-pressed:bg-ink aria-pressed:text-paper disabled:aria-pressed:opacity-100';
// once answered, the engine's move is outlined in ink, beside your pick's ink plate
const ENGINE = 'outline-2 -outline-offset-2 outline-ink disabled:opacity-100!';
type Which = 'played' | 'best';

function ComparePage() {
  const t = useT();
  const fmt = useFormat();
  const [list, setList] = useState<Comparison[] | null>(null);
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<Which | null>(null);
  const shown = useRef(0);
  const askRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    // the order of the two moves is drawn here, in the load, never while rendering
    loadCompare().then((d) => {
      if (!alive) return;
      setList(d.list);
      setAttempts(d.attempts);
      shown.current = Date.now();
    }, (e) => alive && setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t]);

  const p = list?.[i];
  const order: Which[] = p?.bestFirst ? ['best', 'played'] : ['played', 'best'];

  function pick(w: Which) {
    if (!p || picked) return;
    const a: AttemptRow = { puzzleId: p.id, mode: 'compare', solved: w === 'best', timeMs: Date.now() - shown.current, at: Date.now() };
    setPicked(w);
    void recordAttempt(a).then(() => setAttempts((xs) => [...xs, a]), () => {}); // not stored: not in the list, <SaveFailed> says it
  }
  function next() {
    if (!picked) return;
    setPicked(null);
    setI((n) => n + 1);
    shown.current = Date.now();
    requestAnimationFrame(() => askRef.current?.focus({ preventScroll: true }));
  }

  // 1 or 2 picks, Enter or N moves on
  const keys = useRef({ pick, next, order });
  useLayoutEffect(() => { keys.current = { pick, next, order }; }); // before the position is painted: a key pressed at once counts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || el.closest?.('input, textarea, select')) return;
      if (e.key === '1' || e.key === '2') keys.current.pick(keys.current.order[Number(e.key) - 1]);
      else if ((e.key === 'Enter' && !el.closest?.('a, button')) || keyIs(e, 'n')) keys.current.next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const right = attempts.filter((a) => a.solved).length;
  const score = (
    <section aria-labelledby="compare-score" className="mt-12">
      <SectionHead id="compare-score">{t('puzzles.compare.score')}</SectionHead>
      {attempts.length === 0 ? <p className="mt-2 text-ink-soft">{t('puzzles.compare.noAnswers')}</p> : (
        <ScoreSheet className="mt-4" data-testid="compare-score" rows={[[attempts.length, t('puzzles.compare.answers')], [fmt.percent(right / attempts.length), t('puzzles.compare.rightPct')]]} />
      )}
    </section>
  );

  const evalOf = (side: 'white' | 'black', s?: Score, win?: number) =>
    [s && yourScore(s, side, t), win !== undefined && t('puzzles.compare.win', { win: fmt.percent(win / 100) })].filter(Boolean).join(', ') || t('puzzles.compare.noEval');

  let body;
  if (error) body = <p role="alert">{error}</p>;
  else if (!list) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!p) body = <div ref={askRef} tabIndex={-1} className="outline-none"><Blank done={!!(list.length || attempts.length)}>{t(list.length || attempts.length ? 'puzzles.compare.done' : 'puzzles.compare.none') /* compared them all lately: not "none yet" */}</Blank></div>;
  else {
    const side = p.fen.split(' ')[1] === 'b' ? 'black' : 'white';
    body = (
      <section aria-label={t('puzzles.compare.title')} className={BOARD_COLS}>
        <div className="min-w-0">
          <p className="sr-only" data-testid="compare-position">{describePosition(p.fen, t)}</p>
          <Board fen={p.fen} orientation={side} interactive={false} announce={false} />
        </div>
        <div className="min-w-0 space-y-5">
          <div>
            <p className="text-title font-semibold">{t('puzzles.compare.question')}</p>
            <p className="mt-1 text-ink-soft">{t(`puzzles.judge.side.${side}`)}</p>
          </div>
          {/* the group, not its first answer, takes the focus on the next position: Enter again must not answer */}
          <div ref={askRef} tabIndex={-1} role="group" aria-label={t('puzzles.compare.question')} className="divide-y divide-rule-soft border-y-[1.5px] border-ink" data-testid="compare-moves">
            {order.map((w, k) => (
              <button key={w} type="button" disabled={picked !== null} aria-pressed={picked === w} className={`${ANSWER} ${picked && w === 'best' ? ENGINE : ''}`} onClick={() => pick(w)}>
                <span aria-hidden="true" className="font-num w-4 text-lg font-bold text-ink-soft group-aria-pressed:text-paper">{k + 1}</span><San className="font-semibold">{p[w].san}</San>
              </button>
            ))}
          </div>
          {picked ? (
            <ResultBlock testid="compare-reveal" tone={picked === 'best' ? 'text-accent' : 'text-danger'}
              verdict={figurines(t(picked === 'best' ? 'puzzles.compare.right' : 'puzzles.compare.wrong', { san: p.best.san }))}
              actions={<>
                <Button variant="primary" onClick={next}>{t('puzzles.compare.next')}</Button>
                <p className="note text-sm text-ink-soft pointer-coarse:hidden">{t('puzzles.compare.keys')}</p>
              </>}>
              <ul className="space-y-1 tabular-nums">
                {order.map((w) => (
                  <li key={w}>
                    <San className="font-semibold">{p[w].san}</San> {t(w === 'best' ? 'puzzles.compare.engine' : 'puzzles.compare.yours')}{' '}
                    <bdi>{w === 'best' ? evalOf(side, p.bestScore, p.bestWin) : evalOf(side, p.playedScore, p.playedWin)}</bdi>
                  </li>
                ))}
              </ul>
              <p><ButtonLink variant="quiet" href={`/games/${encodeURIComponent(p.gameId)}?ply=${p.ply}`}>{t('puzzles.openGame')}</ButtonLink></p>
            </ResultBlock>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" disabled className={NEXT_OFF}>{t('puzzles.compare.next')}</Button>
              <p className="note text-sm text-ink-soft pointer-coarse:hidden">{t('puzzles.compare.keys')}</p>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.compare.title')} lead={t('puzzles.compare.intro')} />
      {body}
      {score}
    </main>
  );
}

/** Coming back loads a new set: a kept answer or place in the old one would show on a position you never saw. */
export default function Page() {
  return <ResetOnHide><ComparePage /></ResetOnHide>;
}
