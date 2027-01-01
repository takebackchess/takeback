'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import { disposeRefuteEngine } from '@/lib/puzzles/refute';
import { toSessionStart } from '@/lib/puzzles/session';
import { themeLabel } from '@/lib/puzzles/themes';
import { clock, type Played } from '@/components/puzzle/RunPage';
import { Button, ButtonLink } from '@/components/ui';
import { COL_HEAD, RESULT_CELL, ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import { useT } from '@/components/i18n/I18nProvider';
import Joke from '@/components/coach/Joke';
import ResultBlock from '@/components/puzzle/ResultBlock';

// length, phase and evaluation tags name no idea of their own
const NOISE = new Set(['mix', 'crushing', 'advantage', 'equality', 'opening', 'middlegame', 'endgame', 'mate', 'short', 'long', 'veryLong', 'oneMove', 'master', 'masterVsMaster', 'superGM']);

/** The run as a row of result cells: 1 solved, a red 0 missed, the puzzle on the board yellow. */
export function RunCells({ played }: { played: Played[] }) {
  const t = useT();
  if (!played.length) return null;
  return (
    <ol data-testid="run-cells" aria-label={t('puzzles.run.cells')} className="flex flex-wrap ps-[1.5px] pt-[1.5px]">
      {played.map((x) => {
        const on = x.solved === undefined;
        return (
          <li key={x.puzzle.id} aria-current={on ? 'step' : undefined}
            className={`${RESULT_CELL} -ms-[1.5px] -mt-[1.5px] flex size-11 items-center justify-center sm:size-14 ${on ? '!bg-now text-on-now' : x.solved ? '' : 'text-danger'}`}>
            <span className="sr-only">{t(on ? 'puzzles.run.now' : x.solved ? 'puzzles.result.solved' : 'puzzles.result.missed')}</span>
            {!on && <span aria-hidden="true">{x.solved ? 1 : 0}</span>}
          </li>
        );
      })}
    </ol>
  );
}

type VerdictProps = {
  /** the run as a fact: "Storm: 3 solved in 2:50." */
  verdict: string;
  score: number;
  misses: number;
  combo: number;
  timed: boolean;
  /** The best score saved before this run, if any. */
  previous?: number;
  attempted: boolean;
  exhausted: boolean;
  /** It could not be stored, so it is no best: the next run would not know of it. */
  unsaved: boolean;
  onAgain: () => void;
};

/** The run's verdict and figures, then Run again and the way back. A streak's sits by its last board and doesn't scroll;
 *  on a phone its buttons stay at the foot, as a puzzle's do. */
export function RunVerdict({ verdict, score, misses, combo, timed, previous, attempted, exhausted, unsaved, onAgain }: VerdictProps) {
  const t = useT();
  // a new best is a plain line, and only a real one: above zero and above the best before it
  const isNew = attempted && !unsaved && score > 0 && (previous === undefined || score > previous);
  // one sentence under the verdict: the misses and combo of a timed run, then the best
  const best = isNew ? t('puzzles.result.newBest', { score }) : previous === undefined ? t('puzzles.result.noBest') : t('puzzles.run.previous', { score: previous });
  return (
    <ResultBlock className="max-w-[40rem]" scroll={timed} stick={!timed} verdict={verdict} verdictTestid="run-verdict" actions={<>
      <Button variant="primary" onClick={onAgain}>{t('puzzles.result.again')}</Button>
      <ButtonLink variant="quiet" href="/puzzles">{t('puzzles.back')}</ButtonLink>
    </>}>
      {exhausted && <p className="font-bold">{t('puzzles.result.noMore')}</p>}
      <p data-testid="run-tally">{timed && `${t('puzzles.run.tally', { count: misses, combo })} `}{best}</p>
    </ResultBlock>
  );
}

/** Under the verdict (a timed run's, given as children) or under a streak's last board: a sheet of the run's puzzles,
 *  each replayable here (a replay counts for nothing). */
export default function RunResult({ played, score, children }: { played: Played[]; score: number; children?: ReactNode }) {
  const t = useT();
  useEffect(() => disposeRefuteEngine, []); // a replay may start the engine
  const [open, setOpen] = useState<number>();
  return (
    <div data-testid="run-result" className="space-y-6">
      {children}
      {played.length > 0 && (
        <section aria-labelledby="run-puzzles" className="pt-8">
          <h2 id="run-puzzles" className="font-display text-section font-bold">{t('puzzles.result.list')}</h2>
          <Sheet data-testid="run-puzzles" aria-labelledby="run-puzzles" className="mt-4 max-w-3xl">
            <thead><tr>
              <th scope="col" className={`${COL_HEAD} w-10 text-start`}>{t('puzzles.run.col.no')}</th>
              <th scope="col" className={`${COL_HEAD} text-start`}>{t('puzzles.run.col.puzzle')}</th>
              <th scope="col" className={`${COL_HEAD} text-end max-sm:hidden`}>{t('puzzles.run.col.rating')}</th>
              <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.run.col.time')}</th>
              <th scope="col" className={`${COL_HEAD} text-center`}>{t('puzzles.run.col.result')}</th>
              <th scope="col" className={COL_HEAD}><span className="sr-only">{t('puzzles.result.replay')}</span></th>
            </tr></thead>
            <tbody>
              {played.map((x, i) => {
                const named = x.puzzle.themes.filter((k) => !NOISE.has(k));
                return (
                  <Fragment key={x.puzzle.id}>
                    <tr className={ROW_CELLS}>
                      <td className={`${ROW_FIGURE} text-ink-soft`}>{i + 1}</td>
                      <td className="font-bold">{(named.length ? named : x.puzzle.themes).map((k) => themeLabel(k, t)).join(', ')}</td>
                      <td className={`${ROW_FIGURE} text-end max-sm:hidden`}>{x.puzzle.rating}</td>
                      <td className={`${ROW_FIGURE} text-end`}>{x.ms === undefined ? '' : clock(x.ms)}</td>
                      <td className="text-center">
                        <span className={`${RESULT_CELL} inline-flex size-10 items-center justify-center ${x.solved ? '' : 'text-danger'}`}>
                          <span className="sr-only">{t(x.solved ? 'puzzles.result.solved' : 'puzzles.result.missed')}</span>
                          <span aria-hidden="true">{x.solved ? 1 : 0}</span>
                        </span>
                      </td>
                      <td className="text-end">
                        <Button variant="quiet" aria-expanded={open === i} aria-label={t('puzzles.result.replayN', { n: i + 1 })} onClick={() => setOpen(open === i ? undefined : i)}>
                          {t('puzzles.result.replay')}
                        </Button>
                      </td>
                    </tr>
                    {open === i && (
                      <tr><td colSpan={6} className="pb-6 pt-4">
                        {/* its own id: a streak's last puzzle may still be on the board above. Next opens the run's next puzzle; nothing is saved */}
                        <PuzzleBoard inPage id={`replay-${x.puzzle.id}`} start={toSessionStart(x.puzzle)} themes={x.puzzle.themes} game={x.puzzle.game} onDone={() => {}}
                          onNext={() => setOpen(i + 1 < played.length ? i + 1 : undefined)} />
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </Sheet>
        </section>
      )}
      <Joke at="run-result" seed={score} />
    </div>
  );
}
