'use client';

import { Fragment, useEffect, useEffectEvent, useMemo, useState, type ReactNode } from 'react';
import Board from '@/components/Board';
import { buttonClass, ButtonLink } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { moverWinPct } from '@/lib/analysis/classify';
import { yourScore } from '@/lib/analysis/score';
import { bucket } from '@/lib/puzzles/judge';
import { costs, lineSteps, lineTokens } from '@/lib/puzzles/line';
import type { Score } from '@/lib/types';
import { keyIs } from '@/lib/keys';
import { figurines } from '@/components/chess/San';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { markOn, type Sign } from '@/components/review/MoveSign';

// One result screen for the drills from your games (threat, deep, positional, defence): the verdict, the drill's own
// detail, the engine line to step through on the board, the game move and what it cost, then Next.

/** The engine line's step, kept by the page so its board can show it; a new line starts again from its position.
 *  Keyed by the line's text, not its array, so a caller passing a fresh array each render doesn't reset the step.
 *  Until the first step the board keeps your own move, `answer`, in the colour of its sign. */
export function useDrillLine(fen: string | undefined, moves: string[] | undefined, answer?: { uci: string; sign?: Sign }) {
  const key = fen && moves ? `${fen}|${moves.join(' ')}` : '';
  const steps = useMemo(() => (fen && moves ? lineSteps(fen, moves) : []), [fen, moves]);
  const [pos, setPos] = useState({ key, at: 0, moved: false });
  const same = pos.key === key;
  const at = same ? Math.min(pos.at, steps.length) : 0;
  const yours = fen && answer && !at && !(same && pos.moved) ? lineSteps(fen, [answer.uci])[0] : undefined;
  return {
    fen: fen ?? '', steps, at, moved: same && pos.moved,
    view: at ? steps[at - 1] : yours, // the board shows this while stepping, the puzzle's position at the start
    mark: markOn(yours?.last, answer?.sign),
    go: (to: number) => setPos({ key, at: Math.max(0, Math.min(steps.length, to)), moved: true }),
  };
}
export type DrillLine = ReturnType<typeof useDrillLine>;

type Props = {
  testid: string;
  verdict: string;
  line: DrillLine;
  lineLabel?: string;
  orientation: 'white' | 'black' /* yours: the small board beside the line on phones */;
  played?: string /* SAN of your move in the game */;
  playedScore?: Score /* White's view, after it */;
  cost?: number /* win % it lost */;
  best?: boolean /* the game move was the engine's best: said so, no cost */;
  win?: number /* your win % after it, when playedScore isn't given */;
  gameHref: string;
  nextLabel: string;
  onNext: () => void;
  children?: ReactNode /* the drill's own detail, under the verdict */;
};

// A move that lost nothing, said as the position stood: "kept your winning chances" only when you were better
// per lib/puzzles/judge.ts bucket: +− and ± kept your chances; ⩲, = and ⩱ the balance; ∓ and −+ lost nothing more
const KEPT = ['puzzles.result.costNone', 'puzzles.result.costNone', 'puzzles.result.costNoneEqual', 'puzzles.result.costNoneEqual', 'puzzles.result.costNoneEqual', 'puzzles.result.costNoneWorse', 'puzzles.result.costNoneWorse'] as const;

export default function DrillResult({ testid, verdict, line, lineLabel, orientation, played, playedScore, cost, best, win, gameHref, nextLabel, onNext, children }: Props) {
  const t = useT();
  const format = useFormat();
  // ResultBlock focuses the verdict, not Next: an engine answer already in hand puts the result up inside the Enter
  // keydown of a typed move, and that Enter's keypress then clicked a just-focused Next.

  // ‹ › step the line like a game review; Enter or N moves on (not while typing, nor Enter on another button or link)
  const keys = useEffectEvent((e: KeyboardEvent) => {
    const el = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || el.closest?.('input, textarea, select')) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') line.go(line.at + (e.key === 'ArrowRight' ? 1 : -1));
    else if ((e.key === 'Enter' && !el.closest?.('a, button')) || keyIs(e, 'n')) onNext();
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => keys(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const tokens = lineTokens(line.fen, line.steps);
  const stepBtn = buttonClass('secondary', 'min-w-11 !px-0 text-title');
  const announce = line.at ? tokens[line.at - 1] : line.moved ? t('puzzles.result.start') : '';
  const after = playedScore ? moverWinPct(playedScore, orientation === 'white' ? 'w' : 'b') : win;
  return (
    <>
      <ResultBlock testid={testid} verdict={figurines(verdict)} actions={<>
        <button type="button" className={buttonClass('primary')} onClick={onNext}>{nextLabel}</button>
        <p className="note text-sm text-ink-soft pointer-coarse:hidden">{t('puzzles.result.keys')}</p>
      </>}>
        {children}
        {tokens.length > 0 && (
          // phones: the page's board is above, off screen, so a small one steps beside the line; no coordinates on it:
          // at 128px they sat on the pieces of the edge squares
          <div className="flex items-start gap-3">
          <div aria-hidden="true" className="w-32 shrink-0 lg:hidden [&_coords]:!hidden" data-testid="drill-mini-board">
            <Board fen={line.view?.fen ?? line.fen} lastMove={line.view?.last} mark={line.mark} orientation={orientation} interactive={false} announce={false} />
          </div>
          {/* aria-disabled, not disabled: a focused button that disabled itself would drop keyboard focus to the page */}
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex gap-1">
              <button type="button" className={stepBtn} aria-label={t('review.prev')} title={t('review.prev')} aria-disabled={line.at === 0} onClick={() => line.go(line.at - 1)}>
                <span aria-hidden="true" className="inline-block rtl:-scale-x-100">‹</span>
              </button>
              <button type="button" className={stepBtn} aria-label={t('review.nextMove')} title={t('review.nextMove')} aria-disabled={line.at === tokens.length} onClick={() => line.go(line.at + 1)}>
                <span aria-hidden="true" className="inline-block rtl:-scale-x-100">›</span>
              </button>
            </div>
            <p className="min-w-0 tabular-nums" data-testid="drill-line">
              <span className="font-medium">{lineLabel ?? t('puzzles.result.line')}</span>{' '}
              <bdi>
                {tokens.map((s, i) => (
                  <Fragment key={i}>
                    {i > 0 && ' '}
                    <span aria-current={i + 1 === line.at ? 'step' : undefined} className={i + 1 === line.at ? 'font-semibold underline underline-offset-4' : undefined}>{figurines(s)}</span>
                  </Fragment>
                ))}
              </bdi>
            </p>
          </div>
          </div>
        )}
        {played && (
          <p>
            {figurines(playedScore ? t('puzzles.result.inGameEval', { san: played, score: yourScore(playedScore, orientation, t) }) : t('puzzles.result.inGame', { san: played }))}
            {/* what the game move cost: red when it cost, plain when it lost nothing */}
            {(best || cost !== undefined) && <>{' '}<span className={`font-semibold ${!best && costs(cost!) ? 'text-danger' : ''}`}>
              {best ? t('puzzles.result.costBest') : costs(cost!) ? t('puzzles.result.cost', { cost: format.percent(cost! / 100) }) : t(KEPT[after === undefined ? 0 : bucket(after)])}
            </span></>}
          </p>
        )}
        {/* in the block: its specs read the link from the result */}
        <p><ButtonLink variant="quiet" href={gameHref}>{t('puzzles.openGame')}</ButtonLink></p>
      </ResultBlock>
      <p aria-live="polite" className="sr-only">{announce}</p>
    </>
  );
}
