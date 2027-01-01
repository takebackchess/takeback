'use client';

import Blank from '@/components/comic/Blank';
import ResetOnHide from '@/components/ResetOnHide';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Board from '@/components/Board';
import { describePosition } from '@/lib/puzzles/describe';
import { Button, ButtonLink, SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { ScoreSheet } from '@/components/puzzle/ScoreSheet';
import { useT } from '@/components/i18n/I18nProvider';
import { toSan } from '@/lib/play/game';
import { recordAttempt } from '@/lib/srs';
import { BUCKETS, SIGNS, bucket, calibration, evalText, grade, loadJudge, rangeOf, truthFor, type Position } from '@/lib/puzzles/judge';
import { isolated, ltr } from '@/lib/i18n/t';
import type { AttemptRow } from '@/lib/types';
import { keyIs } from '@/lib/keys';
import { San } from '@/components/chess/San';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import SoloBar from '@/components/puzzle/SoloBar';
import ResultBlock from '@/components/puzzle/ResultBlock';

// disabled before an answer: the plate drops to soft ink on the page, still above 4.5:1 in dark (a 50% plate was 3.7:1)
const NEXT_OFF = 'disabled:bg-transparent! disabled:border-rule-strong! disabled:text-ink-soft! disabled:opacity-100!';
const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const IDS = [0, 1, 2, 3, 4, 5, 6] as const;
// once answered, the engine's row is outlined in ink, beside your pick's ink plate
const ENGINE = 'outline-2 -outline-offset-2 outline-ink disabled:opacity-100!';
// an answer: a ruled row, its number in plain figures at the left; the chosen one ink (D13: never yellow)
const ANSWER = 'group flex min-h-11 w-full items-center gap-3 px-2 py-2 text-start transition-colors duration-150 hover:bg-surface-2' +
  ' disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent aria-pressed:bg-ink aria-pressed:text-paper disabled:aria-pressed:opacity-100';

function JudgePage() {
  const t = useT();
  const [list, setList] = useState<Position[] | null>(null);
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [judged, setJudged] = useState<number | null>(null);
  const shown = useRef(0);
  const askRef = useRef<HTMLDivElement>(null); // focus lands here on the next position, not on <body>

  useEffect(() => {
    let alive = true;
    loadJudge().then((d) => {
      if (!alive) return;
      setList(d.list);
      setAttempts(d.attempts);
      shown.current = Date.now();
    }, (e) => alive && setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t]);

  const p = list?.[i];

  function pick(b: number) {
    if (!p || judged !== null) return;
    const truth = truthFor(b, p.win); // a call this near a bucket line counts as the engine's
    const a: AttemptRow = { puzzleId: p.id, mode: 'judge', solved: b === truth, timeMs: Date.now() - shown.current, at: Date.now(), judged: b, truth, signs: true };
    setJudged(b);
    void recordAttempt(a).then(() => setAttempts((xs) => [...xs, a]), () => {}); // not stored: not in the list, <SaveFailed> says it
  }
  function next() {
    if (judged === null) return;
    setJudged(null);
    setI((n) => n + 1);
    shown.current = Date.now();
    requestAnimationFrame(() => askRef.current?.focus({ preventScroll: true }));
  }

  // 1–7 answers, Enter or N moves on
  const keys = useRef({ pick, next });
  useLayoutEffect(() => { keys.current = { pick, next }; }); // before the position is painted: a key pressed at once counts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || el.closest?.('input, textarea, select')) return;
      const n = Number(e.key);
      if (n >= 1 && n <= BUCKETS) keys.current.pick(n - 1);
      // Enter on a focused link or button is that control's own
      else if ((e.key === 'Enter' && !el.closest?.('a, button')) || keyIs(e, 'n')) keys.current.next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const cal = calibration(attempts);
  const bias = cal.higher - cal.lower;
  const score = (
    <section aria-labelledby="judge-score" className="mt-12">
      <SectionHead id="judge-score">{t('puzzles.judge.score')}</SectionHead>
      {cal.n === 0 ? <p className="mt-2 text-ink-soft">{t('puzzles.judge.noAnswers')}</p> : (
        <>
          <ScoreSheet className="mt-4" data-testid="judge-score" rows={[[cal.n, t('puzzles.judge.answers')], [`${cal.exact}%`, t('puzzles.judge.exactPct')], [`${cal.within}%`, t('puzzles.judge.withinPct')]]} />
          <p className="mt-3 text-ink-soft">{bias === 0 ? t('puzzles.judge.biasEven') : t(bias > 0 ? 'puzzles.judge.biasHigher' : 'puzzles.judge.biasLower', { count: Math.abs(bias) })}</p>
        </>
      )}
    </section>
  );

  let body;
  if (error) body = <p role="alert">{error}</p>;
  else if (!list) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!p) body = <div ref={askRef} tabIndex={-1} className="outline-none"><Blank done={!!(list.length)}>{t(list.length ? 'puzzles.judge.done' : 'puzzles.judge.none')}</Blank></div>;
  else {
    const truth = bucket(p.win);
    const best = p.bestUci && toSan(p.fen, p.bestUci);
    const g = judged === null ? null : grade(judged, p.win);
    body = (
      <><SoloBar />
      <section aria-label={t('puzzles.judge.title')} className={BOARD_COLS}>
        <div className="min-w-0">
          <p className="sr-only" data-testid="judge-position">{describePosition(p.fen, t)}</p>
          <Board fen={p.fen} orientation={p.side} interactive={false} announce={false} />
        </div>
        <div className="min-w-0 space-y-5">
          <div>
            <p className="text-title font-semibold">{t('puzzles.judge.question')}</p>
            <p className="mt-1 text-ink-soft">{t(`puzzles.judge.side.${p.side}`)}</p>
          </div>
          {/* the group, not its first answer, takes the focus on the next position: Enter again must not answer */}
          <div ref={askRef} tabIndex={-1} role="group" aria-label={t('puzzles.judge.question')} className="divide-y divide-rule-soft border-y-[1.5px] border-ink">
            {IDS.map((b) => (
              <button key={b} type="button" disabled={judged !== null} aria-pressed={judged === b} onClick={() => pick(b)}
                className={`${ANSWER} ${g && b === truth ? ENGINE : ''}`}>
                <span aria-hidden="true" className="font-num w-4 text-lg font-bold text-ink-soft group-aria-pressed:text-paper">{b + 1}</span>
                <bdi dir="ltr" className="inline-block min-w-6 font-semibold">{SIGNS[b]}</bdi>
                <span className="font-semibold">{t(`puzzles.judge.b.${b}`)}</span>
                <bdi dir="ltr" className="ms-auto text-sm tabular-nums text-ink-soft group-aria-pressed:text-paper">{rangeOf(b)}</bdi>
              </button>
            ))}
          </div>
          {g ? (
            <ResultBlock testid="judge-reveal" tone={g === 'exact' ? 'text-accent' : g === 'off' ? 'text-danger' : ''} verdict={t(`puzzles.judge.grade.${g}`)}
              actions={<>
                <Button variant="primary" onClick={next}>{t('puzzles.judge.next')}</Button>
                <p className="solo-off note text-sm text-ink-soft pointer-coarse:hidden">{t('puzzles.judge.keys')}</p>
              </>}>
              <p>{isolated(t('puzzles.judge.engine', { bucket: `${ltr(SIGNS[truth])} ${t(`puzzles.judge.b.${truth}`)}`, eval: ltr(evalText(p.win)) }))}</p>
              {best && <p>{t('puzzles.judge.best')} <San className="font-semibold">{best}</San></p>}
              <p><ButtonLink variant="quiet" href={`/games/${encodeURIComponent(p.gameId)}?ply=${p.ply}`}>{t('puzzles.openGame')}</ButtonLink></p>
            </ResultBlock>
          ) : (
            <div className="solo-off flex flex-wrap items-center gap-3">
              <Button variant="primary" disabled className={NEXT_OFF}>{t('puzzles.judge.next')}</Button>
              <p className="note text-sm text-ink-soft pointer-coarse:hidden">{t('puzzles.judge.keys')}</p>
            </div>
          )}
        </div>
      </section></>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.judge.title')} lead={t('puzzles.judge.intro')} />
      {body}
      {score}
    </main>
  );
}

/** Coming back loads a new set: a kept answer or place in the old one would show on a position you never saw. */
export default function Page() {
  return <ResetOnHide><JudgePage /></ResetOnHide>;
}
