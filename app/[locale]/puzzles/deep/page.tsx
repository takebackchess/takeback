'use client';

import Blank from '@/components/comic/Blank';
import ResetOnHide from '@/components/ResetOnHide';
import FromDue from '@/components/puzzle/FromDue';
import { useEffect, useRef, useState } from 'react';
import Board from '@/components/Board';
import { describePosition } from '@/lib/puzzles/describe';
import { Button, Field, SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { COL_HEAD, ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import DrillResult, { useDrillLine } from '@/components/puzzle/DrillResult';
import { useFormat, useLocale, useT } from '@/components/i18n/I18nProvider';
import { disposeRefuteEngine, topMoves } from '@/lib/puzzles/refute';
import { deepProgress, FIRST_POINTS, gradeDeep, loadDeep, MAX_SIDES, MOVE_POINTS, numbered, parseMain, parseSide,
  type DeepExercise, type DeepResult, type DeepStats, type LineGrade } from '@/lib/puzzles/deep';
import { recordAttempt } from '@/lib/srs';
import type { AttemptRow } from '@/lib/types';
import { figurines } from '@/components/chess/San';
import { sanFromLocal } from '@/lib/play/notation';
import { costs, lineMoves } from '@/lib/puzzles/line';
import { isolated, ltr } from '@/lib/i18n/t';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import SoloBar from '@/components/puzzle/SoloBar';


const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

type Checked = { result: DeepResult; main: string[]; sides: string[][] /* UCI, sides from the opponent's reply */; nums: number[] /* each side's number on the form */ } | 'unknown';

function DeepPage() {
  const t = useT();
  const locale = useLocale();
  const format = useFormat();
  const [list, setList] = useState<DeepExercise[] | null>(null);
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [now, setNow] = useState(0);
  const [error, setError] = useState('');
  const [i, setI] = useState(0);
  const [mainText, setMainText] = useState('');
  const [sides, setSides] = useState<{ key: number; text: string }[]>([]);
  const [inputError, setInputError] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [say, setSay] = useState(''); // one live region, always mounted: one inserted already filled is often not read
  const [checked, setChecked] = useState<Checked | null>(null);
  const started = useRef(0);
  const nextKey = useRef(0);
  const region = useRef<HTMLDivElement>(null);
  const ex = list?.[i];

  useEffect(() => {
    let alive = true;
    loadDeep().then((d) => {
      if (!alive) return;
      setList(d.list);
      setAttempts(d.attempts);
      setNow(Date.now());
    }, (e) => alive && setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t]);
  useEffect(() => () => disposeRefuteEngine(), []);

  // a new exercise: the clock starts and the engine's top moves are searched while you think (kept for grading)
  const fen = ex?.fen;
  useEffect(() => {
    if (!fen) return;
    started.current = Date.now();
    void topMoves(fen);
  }, [fen]);

  const white = ex?.fen.split(' ')[1] === 'w';
  // numbered from move 1, as the exercise's own lines are
  const engine = useDrillLine(checked && checked !== 'unknown' ? ex?.fen.replace(/\d+$/, '1') : undefined, ex?.bestLine);
  const sideName = (n: number) => t('puzzles.deep.side', { n });

  async function check() {
    const e = ex;
    if (!e || progress) return;
    // the page language's piece letters are read as English ones; an error names the move as it was typed
    const english = (s: string) => sanFromLocal(s, locale);
    const typed = (s: string, token = '') => ltr(lineMoves(s)[lineMoves(english(s)).indexOf(token)] ?? token);
    const main = parseMain(e.fen, english(mainText));
    if ('error' in main) {
      setInputError(main.error === 'illegal' ? t('puzzles.deep.error.illegal', { line: t('puzzles.deep.main'), token: typed(mainText, main.token) }) : t('puzzles.deep.error.empty'));
      return;
    }
    const sideUcis: string[][] = [], sideNums: number[] = [];
    for (const [n, s] of sides.entries()) {
      if (!s.text.trim()) continue;
      const p = parseSide(e.fen, main.ucis, english(s.text));
      if ('error' in p && p.error === 'empty') continue; // a bare move number: nothing written yet
      if ('error' in p) {
        setInputError(p.error === 'illegal' ? t('puzzles.deep.error.illegal', { line: sideName(n + 1), token: typed(s.text, p.token) }) : t('puzzles.deep.error.start', { line: sideName(n + 1) }));
        return;
      }
      sideUcis.push(p.ucis);
      sideNums.push(n + 1); // its number on the form, so the result names the same line
    }
    setInputError('');
    setProgress({ done: 0, total: 1 });
    const r = await gradeDeep(e, main.ucis, sideUcis, topMoves, (done, total) => setProgress({ done, total }));
    const at = Date.now();
    setProgress(null);
    setNow(at);
    setChecked(r ? { result: r, main: main.ucis, sides: sideUcis, nums: sideNums } : 'unknown');
    setSay(r ? t('puzzles.deep.total', { points: r.points, max: e.maxPoints }) : t('puzzles.deep.unknown'));
    // an exercise the engine couldn't check is shown, not counted
    if (r) {
      const a: AttemptRow = { puzzleId: e.id, mode: 'deep', solved: 2 * r.points >= e.maxPoints, points: r.points, maxPoints: e.maxPoints, timeMs: at - started.current, at };
      void recordAttempt(a).then(() => setAttempts((xs) => [...xs, a]), () => {}); // not stored: not in the list, <SaveFailed> says it
    }
  }

  function next() {
    setSay('');
    setChecked(null);
    setMainText('');
    setSides([]);
    setInputError('');
    setI((n) => n + 1);
    requestAnimationFrame(() => region.current?.focus({ preventScroll: true }));
  }

  // no clock reads while rendering (prerendering forbids them): `now` is set when attempts load or are added
  const stats = deepProgress(attempts, now);
  const cell = (s: DeepStats) => (s.n ? format.percent(s.pct) : '—');
  const log = (
    <section aria-labelledby="deep-log" className="mt-12 space-y-6">
      <SectionHead id="deep-log">{t('puzzles.deep.log')}</SectionHead>
      {stats.log.length === 0 ? <p className="text-ink-soft">{t('puzzles.deep.noAttempts')}</p> : (
        <>
          <Sheet data-testid="deep-log" className="max-w-[30rem] text-start tabular-nums">
            <thead>
              <tr>
                <th scope="col" className={`${COL_HEAD} text-start`}>{t('puzzles.deep.logDate')}</th>
                <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.deep.logPoints')}</th>
              </tr>
            </thead>
            <tbody>
              {stats.log.map((a) => (
                <tr key={a.id ?? a.at} className={ROW_CELLS}>
                  <td className={ROW_FIGURE}>{format.day(a.at)}</td>
                  <td className={`${ROW_FIGURE} text-end`}>{t('puzzles.deep.logScore', { points: a.points ?? 0, max: a.maxPoints ?? 0 })}</td>
                </tr>
              ))}
            </tbody>
          </Sheet>
          <div>
            <h3 className="font-semibold">{t('puzzles.deep.average')}</h3>
            <Sheet data-testid="deep-average" className="mt-2 max-w-[30rem] text-start tabular-nums">
              <thead>
                <tr>
                  <th scope="col" className={`${COL_HEAD} text-start`}>{t('puzzles.deep.period')}</th>
                  <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.deep.exercises')}</th>
                  <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.deep.share')}</th>
                </tr>
              </thead>
              <tbody>
                {([['recent', stats.recent], ['before', stats.before]] as const).map(([k, s]) => (
                  <tr key={k} className={ROW_CELLS}>
                    <th scope="row" className="pe-2 text-start font-medium">{t(`puzzles.deep.${k}`)}</th>
                    <td className={`${ROW_FIGURE} text-end`}>{s.n}</td>
                    <td className={`${ROW_FIGURE} text-end`}>{cell(s)}</td>
                  </tr>
                ))}
              </tbody>
            </Sheet>
          </div>
        </>
      )}
    </section>
  );

  let body;
  if (error) body = <p role="alert">{error}</p>;
  else if (!list) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!ex) body = <Blank done={!!(list.length || attempts.length)}>{t(list.length || attempts.length ? 'puzzles.deep.done' : 'puzzles.deep.none')}</Blank>;
  else {
    const e = ex;
    const busy = !!progress;
    const result = checked && checked !== 'unknown' ? checked : null;
    // a line's moves from the start as numbered SAN, printed from `from`
    const line = (ucis: string[], from = 0) => numbered(e.fen, ucis, from);
    const why = (g: LineGrade, full: string[]) => {
      const s = g.stop;
      if (!s) return null;
      const move = line(full.slice(0, s.ply + 1), s.ply);
      const better = s.better ? line([...full.slice(0, s.ply), s.better], s.ply) : '';
      const cost = s.why === 'move' && costs(s.cost) ? format.percent(s.cost / 100) : '';
      return <p className="text-ink-soft">{figurines(cost ? t('puzzles.deep.stop.moveCost', { move, better, cost }) : t(`puzzles.deep.stop.${s.why}`, { move, better }))}</p>;
    };
    const mainMax = FIRST_POINTS + MOVE_POINTS + (e.bestLine.length >= 5 ? MOVE_POINTS : 0);
    body = (
      <><SoloBar />
      <div className={BOARD_COLS}>
        <div className="min-w-0">
          <p className="sr-only" data-testid="deep-position">{describePosition(engine.view?.fen ?? e.fen, t)}</p>
          <Board fen={engine.view?.fen ?? e.fen} lastMove={engine.view?.last} orientation={e.userColor} interactive={false} announce={false} />
        </div>
        <div className="min-w-0 space-y-5">
          <div className="min-w-0 space-y-1">
            <p className="solo-off text-sm text-ink-soft tabular-nums">{t('puzzles.deep.count', { n: i + 1 })}</p>
            <h2 className="text-title font-semibold">{t(white ? 'puzzles.deep.prompt.white' : 'puzzles.deep.prompt.black')}</h2>
            <p className="solo-off font-semibold tabular-nums" data-testid="deep-worth">{t('puzzles.deep.worth', { n: e.maxPoints })}</p>
            <p className="note text-sm text-ink-soft">{t('puzzles.deep.numbering')}</p>
          </div>
          <p className="sr-only" aria-live="polite" data-testid="deep-say">{progress ? t('puzzles.deep.checking', { done: progress.done, total: progress.total }) : say}</p>
          {!result ? (
            <div className="space-y-4">
              <Field label={t('puzzles.deep.main')} hint={t('puzzles.deep.mainHint')}>
                <textarea rows={2} dir="ltr" spellCheck={false} autoCapitalize="off" autoComplete="off" value={mainText} disabled={busy}
                  className="font-mono" onChange={(ev) => setMainText(ev.target.value)} />
              </Field>
              {sides.map((s, n) => (
                <div key={s.key} className="space-y-2">
                  <Field label={sideName(n + 1)} hint={t(white ? 'puzzles.deep.sideHint.white' : 'puzzles.deep.sideHint.black')}>
                    <textarea rows={2} dir="ltr" spellCheck={false} autoCapitalize="off" autoComplete="off" value={s.text} disabled={busy}
                      className="font-mono" onChange={(ev) => setSides((xs) => xs.map((x) => (x.key === s.key ? { ...x, text: ev.target.value } : x)))} />
                  </Field>
                  <Button variant="quiet" className="text-danger" disabled={busy} onClick={() => setSides((xs) => xs.filter((x) => x.key !== s.key))}>
                    {t('puzzles.deep.removeSide', { n: n + 1 })}
                  </Button>
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                <Button disabled={busy || sides.length >= MAX_SIDES} onClick={() => setSides((xs) => [...xs, { key: nextKey.current++, text: '' }])}>
                  {t('puzzles.deep.addSide')}
                </Button>
                <Button variant="primary" disabled={busy} onClick={() => void check()}>{t('puzzles.deep.check')}</Button>
                {/* an exercise you can't solve, or the engine can't check, must not block the rest */}
                <Button variant="quiet" disabled={busy} onClick={next} data-testid="deep-skip">{t('puzzles.deep.skip')}</Button>
              </div>
              {inputError && <p role="alert" className="font-semibold text-danger" data-testid="deep-input-error">{isolated(inputError)}</p>}
              {checked === 'unknown' && <p role="alert">{t('puzzles.deep.unknown')}</p>}
              <p className="text-ink-soft" data-testid="deep-progress">
                {progress && t('puzzles.deep.checking', { done: progress.done, total: progress.total })}
              </p>
            </div>
          ) : (
            <DrillResult testid="deep-result" verdict={t('puzzles.deep.total', { points: result.result.points, max: e.maxPoints })} line={engine}
              lineLabel={t('puzzles.deep.engineMain')} orientation={e.userColor} played={e.played} cost={e.cost} best={e.found} win={e.win}
              gameHref={`/games/${encodeURIComponent(e.gameId)}?ply=${e.ply}`} nextLabel={t('puzzles.deep.next')} onNext={next}>
              <ul className="space-y-3">
                <li data-testid="deep-line">
                  <p>{t('puzzles.deep.linePoints', { line: t('puzzles.deep.main'), points: result.result.main.points, max: mainMax })}</p>
                  <p className="font-mono">{figurines(line(result.main))}</p>
                  {why(result.result.main, result.main)}
                </li>
                {result.result.sides.map((g, n) => {
                  const full = [result.main[0], ...result.sides[n]];
                  return (
                    <li key={n} data-testid="deep-line">
                      <p>{t('puzzles.deep.linePoints', { line: sideName(result.nums[n] ?? n + 1), points: g.points, max: MOVE_POINTS })}</p>
                      <p className="font-mono">{figurines(line(full, 1))}</p>
                      {why(g, full)}
                    </li>
                  );
                })}
              </ul>
              {result.result.answers.length > 0 && (
                <div>
                  <h3 className="font-semibold">{t('puzzles.deep.answers')}</h3>
                  {/* no list numbers: each line already starts with its move number */}
                  <ul className="mt-1 space-y-1 font-mono" data-testid="deep-answers">
                    {result.result.answers.map((a) => (
                      <li key={a.defence}>{figurines(line([result.result.first, a.defence, ...(a.answer ? [a.answer] : [])]))}</li>
                    ))}
                  </ul>
                </div>
              )}
            </DrillResult>
          )}
        </div>
      </div></>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.deep.title')} lead={t('puzzles.deep.intro')} actions={<FromDue />} />
      <div ref={region} tabIndex={-1} className="outline-none">{body}</div>
      {log}
    </main>
  );
}

/** Coming back loads a new set: a kept answer or place in the old one would show on a position you never saw. */
export default function Page() {
  return <ResetOnHide><DeepPage /></ResetOnHide>;
}
