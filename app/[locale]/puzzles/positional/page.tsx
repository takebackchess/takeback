'use client';

import Blank from '@/components/comic/Blank';
import ResetOnHide from '@/components/ResetOnHide';
import FromDue from '@/components/puzzle/FromDue';
import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from '@/components/Board';
import { describePosition } from '@/lib/puzzles/describe';
import MoveInput from '@/components/play/MoveInput';
import DrillResult, { useDrillLine } from '@/components/puzzle/DrillResult';
import { SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { COL_HEAD, ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { yourScore } from '@/lib/analysis/score';
import { disposeRefuteEngine, topMoves } from '@/lib/puzzles/refute';
import { gradePositional, loadPositional, positionalProgress, type Graded, type PositionalCandidate, type PositionalStats } from '@/lib/puzzles/positional';
import { toSan } from '@/lib/play/game';
import { recordAttempt } from '@/lib/srs';
import type { AttemptRow } from '@/lib/types';
import { figurines } from '@/components/chess/San';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import SoloBar from '@/components/puzzle/SoloBar';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

type Result = Graded & { uci: string; played: string /* SAN */ };

function sanToUci(fen: string, san: string): string | undefined {
  try { const m = new Chess(fen).move(san); return m.from + m.to + (m.promotion ?? ''); } catch { return undefined; }
}

function PositionalPage() {
  const t = useT();
  const format = useFormat();
  const [list, setList] = useState<PositionalCandidate[] | null>(null);
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [now, setNow] = useState(0);
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [grading, setGrading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [say, setSay] = useState('');
  const started = useRef(0);
  const region = useRef<HTMLDivElement>(null);
  const pos = list?.[i];

  useEffect(() => {
    let alive = true;
    loadPositional().then((d) => {
      if (!alive) return;
      setList(d.list);
      setAttempts(d.attempts);
      setNow(Date.now());
    }, (e) => alive && setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t]);
  useEffect(() => () => disposeRefuteEngine(), []);

  // a new position: the clock starts and the engine's top moves are searched while you think (kept for grading)
  const fen = pos?.fen;
  useEffect(() => {
    if (!fen) return;
    started.current = Date.now();
    void topMoves(fen);
  }, [fen]);
  const prompt = pos && t(pos.fen.split(' ')[1] === 'w' ? 'puzzles.positional.prompt.white' : 'puzzles.positional.prompt.black');

  const san = (uci: string) => (pos && toSan(pos.fen, uci)) ?? uci;
  const top = result?.top[0];
  const line = useDrillLine(pos?.fen, top && (top.pv ?? [top.uci]), result ? { uci: result.uci, sign: result.grade === 'unknown' ? undefined : result.credit === 1 ? 'right' : result.credit ? '?!' : 'wrong' } : undefined);

  const outcomeText = (r: Result) => t(`puzzles.positional.grade.${r.grade}`, { played: r.played });

  async function guess(uci: string) {
    const p = pos;
    if (!p || result || grading) return;
    setGrading(true);
    setSay(t('puzzles.positional.checking'));
    const g = await gradePositional(p.fen, uci);
    const at = Date.now();
    const r: Result = { ...g, uci, played: toSan(p.fen, uci) ?? uci };
    setGrading(false);
    setResult(r);
    setNow(at);
    setSay(outcomeText(r));
    // a move the engine couldn't evaluate in time is shown, not counted
    if (g.grade !== 'unknown') {
      const a: AttemptRow = { puzzleId: p.id, mode: 'positional', solved: g.credit >= 0.5, credit: g.credit, lossCp: g.lossCp, timeMs: at - started.current, at, ...(p.tag && { tag: p.tag }) };
      void recordAttempt(a).then(() => setAttempts((xs) => [...xs, a]), () => {}); // not stored: not in the list, <SaveFailed> says it
    }
  }

  function next() {
    if (!list) return;
    setResult(null);
    setSay('');
    setI((n) => n + 1);
    requestAnimationFrame(() => region.current?.focus({ preventScroll: true }));
  }

  // no clock reads while rendering (prerendering forbids them): `now` is set when attempts load or are added
  const progress = positionalProgress(attempts, now);
  const cell = (s: PositionalStats) => (s.n ? format.percent(s.creditPct / 100) : '—');
  const score = (
    <section aria-labelledby="positional-progress" className="mt-12">
      <SectionHead id="positional-progress">{t('puzzles.positional.progress')}</SectionHead>
      {progress.recent.n + progress.before.n === 0 ? <p className="mt-2 text-ink-soft">{t('puzzles.positional.noAttempts')}</p> : (
        <Sheet data-testid="positional-progress" className="mt-4 max-w-[30rem] text-start tabular-nums">
          <thead>
            <tr>
              <th scope="col" className={`${COL_HEAD} text-start`}>{t('puzzles.positional.period')}</th>
              <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.positional.positions')}</th>
              <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.positional.creditPct')}</th>
            </tr>
          </thead>
          <tbody>
            {([['week', progress.recent], ['before', progress.before]] as const).map(([k, s]) => (
              <tr key={k} className={ROW_CELLS}>
                <th scope="row" className="pe-2 text-start font-medium">{t(`puzzles.positional.${k}`)}</th>
                <td className={`${ROW_FIGURE} text-end`}>{s.n}</td>
                <td className={`${ROW_FIGURE} text-end`}>{cell(s)}</td>
              </tr>
            ))}
          </tbody>
        </Sheet>
      )}
    </section>
  );

  let body;
  if (error) body = <p role="alert">{error}</p>;
  else if (!list) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!pos) body = <Blank done={!!(list.length || attempts.length)}>{t(list.length || attempts.length ? 'puzzles.positional.done' : 'puzzles.positional.none')}</Blank>;
  else {
    const p = pos;
    const best = top?.uci;
    body = (
      <><SoloBar />
      <div className={BOARD_COLS}>
        <div className="min-w-0">
          <p className="sr-only" data-testid="positional-position">{describePosition(line.view?.fen ?? p.fen, t)}</p>
          <Board fen={line.view?.fen ?? p.fen} lastMove={line.view?.last} mark={line.mark} orientation={p.userColor} interactive={!result && !grading} announce={false}
            arrows={best && best !== result?.uci && !line.at ? [{ from: best.slice(0, 2), to: best.slice(2, 4) }] : undefined}
            onMove={(from, to, promotion) => void guess(from + to + (promotion ?? ''))} />
        </div>
        <div className="min-w-0 space-y-5">
          <div className="min-w-0 space-y-1">
            <p className="solo-off text-sm text-ink-soft tabular-nums">{t('puzzles.positional.count', { n: i + 1 })}</p>
            <h2 className="text-title font-semibold">{prompt}</h2>
            <p data-testid="positional-status">{t('puzzles.positional.status')}</p>
          </div>
          {!result ? (
            <div className="space-y-3">
              <MoveInput key={p.id} fen={p.fen} disabled={grading} label={t('puzzles.positional.yourMove')}
                onMove={(s) => { const uci = sanToUci(p.fen, s); if (uci) void guess(uci); }} />
              {grading && <p className="text-ink-soft">{t('puzzles.positional.checking')}</p>}
            </div>
          ) : (
            <DrillResult testid="positional-result" verdict={outcomeText(result)} line={line} orientation={p.userColor} played={p.played} playedScore={p.playedScore} cost={p.cost}
              gameHref={`/games/${encodeURIComponent(p.gameId)}?ply=${p.ply}`} nextLabel={t('puzzles.positional.next')} onNext={next}>
              {result.grade !== 'unknown' && (
                <p>{t('puzzles.positional.credit', { credit: format.percent(result.credit), loss: ((result.lossCp ?? 0) / 100).toFixed(2) })}</p>
              )}
              {result.top.length > 0 && (
                <div>
                  <h3 className="font-semibold">{t('puzzles.positional.top')}</h3>
                  <ol className="mt-1 list-decimal ps-6 tabular-nums" data-testid="positional-top">
                    {result.top.slice(0, 3).map((l) => (
                      <li key={l.uci}>{figurines(san(l.uci))} {yourScore(l.score, p.userColor, t)}{l.uci === result.uci && `, ${t('puzzles.positional.yours')}`}</li>
                    ))}
                  </ol>
                </div>
              )}
              {result.mine && <p>{figurines(t('puzzles.positional.mine', { san: result.played ?? '', score: yourScore(result.mine, p.userColor, t) }))}</p>}
            </DrillResult>
          )}
        </div>
      </div></>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.positional.title')} lead={t('puzzles.positional.intro')} actions={<FromDue />} />
      <div ref={region} tabIndex={-1} className="outline-none">{body}</div>
      <p aria-live="polite" className="sr-only" data-testid="positional-say">{say || (prompt && `${prompt} ${t('puzzles.positional.status')}`)}</p>
      {score}
    </main>
  );
}

/** Coming back loads a new set: a kept answer or place in the old one would show on a position you never saw. */
export default function Page() {
  return <ResetOnHide><PositionalPage /></ResetOnHide>;
}
