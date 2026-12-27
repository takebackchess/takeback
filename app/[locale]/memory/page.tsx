'use client';

import ResetOnHide from '@/components/ResetOnHide';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from '@/components/LocaleLink';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key, Role } from '@lichess-org/chessground/types';
import dynamic from 'next/dynamic';
import { describePieces } from '@/lib/puzzles/describe';
import { MemoryLoadError, ownPosition, randomPosition, realPosition, type Placement } from '@/lib/memory/positions';
import { diffText, nextSetting, type Diff, type Setting } from '@/lib/memory/score';
import { DEFAULTS, bestFor, loadAdaptive, loadSettings, realVsRandom, recordRun, saveAdaptive, saveSettings } from '@/lib/memory/runs';
import { reduce, type RunEvent, type RunState } from '@/lib/memory/run';
import { Button, PageHeader, buttonClass } from '@/components/ui';
import { CHECK, FIELD, FORM, OPTION, RADIO, Row } from '@/components/settings/Entry';
import { T } from '@/components/i18n/T';
import { useT } from '@/components/i18n/I18nProvider';
import type { T as TFn } from '@/lib/i18n/t';
import CoachTip from '@/components/coach/CoachTip';
import DrillHeader from '@/components/puzzle/DrillHeader';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { errorLine } from '@/lib/saving';

// chessground loads only when a board is shown; the placeholder keeps the board's square.
const square = () => <div className="aspect-square w-full max-w-[var(--board-max,480px)]" />;
const Board = dynamic(() => import('@/components/Board'), { loading: square });
const EditorBoard = dynamic(() => import('@/components/memory/EditorBoard'), { loading: square });

const TIMES: Setting['seconds'][] = [3, 5, 10, 30, 0];
const SOURCES: Setting['source'][] = ['real', 'random', 'own'];
const ROLE: Record<string, Role> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
// Wide screens: the board on the left across both rows, the rest on the right. DOM order is unchanged.
// --board-max keeps the board on the first screen under the low header of a run (globals.css .head-compact).
const SPLIT = 'board-side grid gap-4 [--board-max:max(17rem,min(480px,100svh_-_var(--board-above,11rem)))] lg:grid-cols-[minmax(0,var(--board-max))_minmax(0,1fr)] side:grid-rows-[auto_1fr] lg:gap-x-10';
const LEFT = 'side:col-start-1 side:row-span-2 side:row-start-1';
const RIGHT = 'min-w-0 space-y-4 side:col-start-2';
const timeText = (s: number, t: TFn) => (s ? t('memory.secondsCount', { count: s }) : t('memory.unlimitedTime'));
// Setup on wide screens: the settings on the left, real-versus-random beside them.
const SETUP = 'grid gap-12 lg:grid-cols-[minmax(0,1fr)_22rem]';
const clamp = (n: number) => Math.min(32, Math.max(2, n));

type Stats = Awaited<ReturnType<typeof realVsRandom>>;
type Problem = { kind: 'load'; text: string } | { kind: 'nogames' };

function shapesFor(d: Diff): DrawShape[] {
  return [
    ...d.correct.map((s) => ({ orig: s as Key, brush: 'green' })),
    ...[...d.wrongPiece, ...d.extra].map((x) => ({ orig: x.square as Key, brush: 'red' })),
    // missed (D13 red, not chessground's orange "yellow", which reads as "where you are"); the ghost piece shows what was wanted
    ...d.missing.flatMap((m) => [
      { orig: m.square as Key, brush: 'red' },
      { orig: m.square as Key, brush: 'red', piece: { role: ROLE[m.want.toLowerCase()], color: m.want === m.want.toUpperCase() ? 'white' as const : 'black' as const } },
    ]),
  ];
}

const side = (x: Stats['real'], t: TFn) => (x.avg === undefined ? t('memory.notEnough') : t('memory.avg', { avg: x.avg, n: x.n }));

function MemoryPage() {
  const t = useT();
  const [setting, setSetting] = useState<Setting | null>(null);
  const [piecesText, setPiecesText] = useState(String(DEFAULTS.pieces));
  const [adaptive, setAdaptive] = useState(true);
  const [run, setRun] = useState<RunState>({ phase: 'settings' });
  const [played, setPlayed] = useState<Setting>(); // the setting the current run started with
  const [answer, setAnswer] = useState<Placement>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [outcome, setOutcome] = useState<{ first: boolean; newBest: boolean; next?: Setting } | null>(null);
  const [best, setBest] = useState<number>();
  const [stats, setStats] = useState<Stats>();
  const [statsTick, setStatsTick] = useState(0);
  const [error, setError] = useState('');
  const pendingRef = useRef<(() => Placement | null) | null>(null);
  const studyRef = useRef<HTMLElement>(null);
  const rebuildRef = useRef<HTMLElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  const prevPhase = useRef(run.phase);
  const send = (e: RunEvent) => setRun((s) => reduce(s, e));

  useEffect(() => {
    Promise.all([loadSettings(), loadAdaptive()])
      .then(([s, a]) => {
        const asked = Number(new URLSearchParams(location.search).get('pieces')); // a link can ask for a number of pieces
        const pieces = Number.isInteger(asked) && asked >= 2 && asked <= 32 ? asked : s.pieces;
        setSetting({ ...s, pieces }); setPiecesText(String(pieces)); setAdaptive(a);
      })
      .catch((e) => setError(t('memory.settingsFailed', { error: errorLine(e) })));
  }, [t]);

  useEffect(() => {
    if (!setting) return;
    let alive = true;
    bestFor(setting).then((b) => alive && setBest(b), () => alive && setBest(undefined));
    return () => { alive = false; };
  }, [setting, statsTick]);

  const count = run.phase === 'settings' ? setting?.pieces : run.count;
  useEffect(() => {
    if (count === undefined) return;
    let alive = true;
    realVsRandom(count).then((s) => alive && setStats(s), () => alive && setStats(undefined));
    return () => { alive = false; };
  }, [count, statsTick]);

  // One interval, owned here; it stops on any phase change and on unmount.
  const counting = run.phase === 'study' && run.left !== undefined;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => send({ type: 'tick' }), 1000);
    return () => clearInterval(id);
  }, [counting]);

  useEffect(() => {
    // a run's screens fit from the top of the page; Start sits lower, and focus must not scroll the board away
    if (run.phase === 'study' || run.phase === 'rebuild') scrollTo({ top: 0 });
    if (run.phase === 'study') studyRef.current?.focus({ preventScroll: true });
    else if (run.phase === 'rebuild') rebuildRef.current?.querySelector('input')?.focus({ preventScroll: true });
    else if (prevPhase.current !== 'settings') startRef.current?.focus({ preventScroll: true }); // back from Stop / Change settings, not on first load
    prevPhase.current = run.phase;
  }, [run.phase]);

  const shapes = useMemo(() => (run.phase === 'result' ? shapesFor(run.diff) : undefined), [run]);

  async function start() {
    if (!setting || busy) return;
    const s = setting;
    setBusy(true);
    setProblem(null);
    setError('');
    setPiecesText(String(s.pieces));
    try {
      await saveSettings(s).catch(() => {}); // not kept: the run starts all the same (324)
      const pos = s.source === 'random' ? { fen: randomPosition(s.pieces), count: s.pieces }
        : s.source === 'real' ? await realPosition(s.pieces) : await ownPosition(s.pieces);
      if (!pos) {
        send({ type: 'again' });
        setProblem({ kind: 'nogames' });
        return;
      }
      setPlayed(s);
      setAnswer({});
      setOutcome(null);
      send({ type: 'start', fen: pos.fen, count: pos.count, seconds: s.seconds });
    } catch (e) {
      send({ type: 'again' });
      setProblem({ kind: 'load', text: e instanceof MemoryLoadError ? t('memory.positionsFailed') : t('memory.positionsFailedDetail', { error: errorLine(e) }) });
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!played || run.phase !== 'rebuild') return;
    // applies typed text not yet entered; null = bad tokens. Before the lazy board loads, nothing is typed.
    const applied = pendingRef.current ? pendingRef.current() : answer;
    if (!applied) return;
    const next = reduce(run, { type: 'submit', answer: applied });
    if (next.phase !== 'result') return;
    setRun(next);
    setBusy(true);
    try {
      const { first, newBest } = await recordRun({ pieces: next.count, seconds: played.seconds, source: played.source, accuracy: next.diff.accuracy, at: Date.now() });
      let after: Setting | undefined;
      if (adaptive) {
        after = nextSetting(played, next.diff.accuracy);
        setSetting(after);
        setPiecesText(String(after.pieces));
        await saveSettings(after).catch(() => {}); // the run itself is stored
      }
      setOutcome({ first, newBest, next: after });
      setStatsTick((t) => t + 1);
    } catch (e) {
      setError(t('memory.saveFailed', { error: errorLine(e) }));
    } finally {
      setBusy(false);
    }
  }

  function setPieces(n: number) {
    if (!setting) return;
    setSetting({ ...setting, pieces: clamp(n) });
    setPiecesText(String(clamp(n)));
  }

  // Polite announcements: start and end of the study, then the result. Not every second.
  let message = '';
  if (run.phase === 'study' && played) message = played.seconds ? t('memory.say.study', { time: timeText(played.seconds, t) }) : t('memory.say.studyOpen');
  else if (run.phase === 'rebuild') message = t(run.timedOut ? 'memory.say.timeUp' : 'memory.say.rebuild');
  else if (run.phase === 'result' && outcome) {
    const extra = outcome.first ? 'memory.say.first' : outcome.newBest ? 'memory.say.newBest' : undefined;
    message = [t('memory.say.accuracy', { accuracy: run.diff.accuracy }), extra && t(extra)].filter(Boolean).join(' ');
  }

  const closest = run.phase !== 'settings' && played && run.count !== played.pieces
    && <p>{t('memory.closest', { pieces: t('memory.pieceCount', { count: run.count }) })}</p>;

  let body;
  if (!setting && error) body = null;
  else if (run.phase === 'settings') {
    // Until the saved settings load, the form shows the defaults, disabled, so nothing below it moves.
    const shown = setting ?? DEFAULTS;
    body = (
      <fieldset disabled={!setting} className="min-w-0">
      <form onSubmit={(e) => { e.preventDefault(); start(); }}>
        <div className={FORM}>
          <Row label={t('memory.pieces')} htmlFor="memory-pieces">
            <div className="flex items-center gap-2">
              <input
                id="memory-pieces" type="number" min={2} max={32} value={piecesText}
                onChange={(e) => {
                  setPiecesText(e.target.value);
                  const n = Number(e.target.value);
                  if (Number.isInteger(n) && n >= 2 && n <= 32) setSetting({ ...shown, pieces: n });
                }}
                onBlur={() => setPiecesText(String(shown.pieces))}
                className={`${FIELD} !w-24 tabular-nums`}
              />
              <Button aria-label={t('memory.fewer')} className="min-w-11 text-title" onClick={() => setPieces(shown.pieces - 1)}>−</Button>
              <Button aria-label={t('memory.more')} className="min-w-11 text-title" onClick={() => setPieces(shown.pieces + 1)}>+</Button>
            </div>
          </Row>
          <Row label={t('memory.viewingTime')} labelId="memory-time">
            <fieldset aria-labelledby="memory-time">
              {TIMES.map((s) => (
                <label key={s} className={OPTION}>
                  <input type="radio" name="seconds" className={RADIO} checked={shown.seconds === s} onChange={() => setSetting({ ...shown, seconds: s })} />
                  {s ? t('memory.secondsShort', { count: s }) : t('memory.unlimited')}
                </label>
              ))}
            </fieldset>
          </Row>
          <Row label={t('memory.positions')} labelId="memory-source">
            <fieldset aria-labelledby="memory-source">
              {SOURCES.map((v) => (
                <label key={v} className={OPTION}>
                  <input type="radio" name="source" className={RADIO} checked={shown.source === v} onChange={() => setSetting({ ...shown, source: v })} />
                  {t(`memory.source.${v}`)}
                </label>
              ))}
            </fieldset>
          </Row>
          <Row check label={t('memory.adaptive')} htmlFor="memory-adaptive">
            <input id="memory-adaptive" type="checkbox" className={CHECK} checked={adaptive} onChange={(e) => { setAdaptive(e.target.checked); saveAdaptive(e.target.checked).catch((err) => setError(t('memory.adaptiveFailed', { error: errorLine(err) }))); }} />
          </Row>
        </div>
        <div className="mt-5 space-y-4">
        {/* same height either way, so the Start button doesn't jump when the best loads */}
        <p className={`flex min-h-9 items-center ${best === undefined ? 'text-ink-soft' : ''}`}>{best === undefined ? t('memory.noBest') : t('memory.best', { best })}</p>
        {/* shortcut: real.json has no positions below 4 pieces (ruling 2); read the file if that changes */}
        {shown.source === 'real' && shown.pieces < 4 && <p>{t('memory.realMin')}</p>}
        <button ref={startRef} type="submit" disabled={busy} className={buttonClass('primary', 'min-w-32')}>{t('memory.start')}</button>
        {problem?.kind === 'nogames' && (
          <p role="alert"><T k="memory.noGames" components={{ link: (x) => <Link className="link" href="/import">{x}</Link> }} /></p>
        )}
        {problem?.kind === 'load' && (
          <div role="alert" className="space-y-2">
            <p>{problem.text}</p>
            <Button onClick={start}>{t('memory.tryAgain')}</Button>
          </div>
        )}
        </div>
      </form>
      </fieldset>
    );
  } else if (run.phase === 'study') {
    body = (
      <section ref={studyRef} tabIndex={-1} aria-label={t('memory.study')} className={`${SPLIT} outline-none`}>
        {closest && <div className={`${RIGHT} side:row-start-1`}>{closest}</div>}
        <div data-testid="study-board" data-fen={run.fen} className={LEFT}>
          <Board fen={run.fen} interactive={false} announce={false} />
        </div>
        <p className="sr-only">{describePieces(run.fen, t)}</p>
        <div className={`${RIGHT} ${closest ? 'side:row-start-2' : 'side:row-start-1'}`}>
          {run.left !== undefined && <p className="text-headline font-semibold tabular-nums">{t('memory.left', { count: run.left })}</p>}
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" onClick={() => send({ type: 'ready' })}>{t('memory.ready')}</Button>
            <Button onClick={() => send({ type: 'abandon' })}>{t('memory.stop')}</Button>
          </div>
        </div>
      </section>
    );
  } else if (run.phase === 'rebuild') {
    body = (
      <section ref={rebuildRef} aria-labelledby="rebuild-h" className={SPLIT}>
        <h2 id="rebuild-h" className={`${RIGHT} text-title side:row-start-1`}>{t('memory.rebuild')}</h2>
        <EditorBoard key="rebuild" value={answer} onChange={setAnswer} pendingRef={pendingRef} interactive boardClass={LEFT} toolsClass={`${RIGHT} max-w-[26rem] side:row-start-2`}>
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" onClick={submit}>{t('memory.submit')}</Button>
            <Button onClick={() => send({ type: 'abandon' })}>{t('memory.stop')}</Button>
          </div>
        </EditorBoard>
      </section>
    );
  } else {
    const n = outcome?.next;
    body = (
      <section aria-label={t('memory.result')} className={SPLIT}>
        <div className={`${RIGHT} side:row-start-1`}>
          {closest}
          <ResultBlock verdict={t('memory.accuracy', { accuracy: run.diff.accuracy })} verdictTestid="memory-accuracy" actions={<>
            <Button variant="primary" disabled={busy || (!outcome && !error)} onClick={start}>{t('memory.tryAgain')}</Button>
            <Button variant="quiet" disabled={busy} onClick={() => send({ type: 'again' })}>{t('memory.changeSettings')}</Button>
          </>}>
            {outcome?.first && <p>{t('memory.first', { accuracy: run.diff.accuracy })}</p>}
            {outcome?.newBest && <p className="font-bold">{t('memory.newBest')}</p>}
            {n && <p>{t('memory.next', { pieces: t('memory.pieceCount', { count: n.pieces }), time: timeText(n.seconds, t) })}</p>}
            <p>{diffText(run.diff, t)}</p>
            <p className="note text-sm text-ink-soft">{t('memory.legend')}</p>
          </ResultBlock>
        </div>
        <div className={LEFT}>
          <EditorBoard key="result" value={run.answer} onChange={() => {}} shapes={shapes} interactive={false} />
        </div>
      </section>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      {run.phase === 'settings' ? <PageHeader art="memory" title={t('memory.title')} lead={t('memory.intro')} /> : <DrillHeader title={t('memory.title')} />}
      <p role="status" className="sr-only">{message}</p>
      {error && <p role="alert" className="mb-6 font-bold text-danger">{error}</p>}
      <div className={run.phase === 'settings' ? SETUP : ''}>
        <div className="min-w-0">{body}</div>
        <section aria-labelledby="rvr-h" className={`max-w-[40rem] self-start border-y-[1.5px] border-ink pb-4 ${run.phase === 'settings' ? '' : 'mt-12'}`}>
          <h2 id="rvr-h" className="group-head pb-1.5 pt-5">{t('memory.rvr')}</h2>
          <p className="text-ink-soft">{t('memory.note')}</p>
          {stats && count !== undefined && (<>
            <p className="mt-4 font-medium">{t('memory.yourScores', { pieces: t('memory.pieceCount', { count }) })}</p>
            <ul className="mt-1">
              {(['real', 'random'] as const).map((s) => (
                <li key={s} className="flex flex-wrap justify-between gap-x-4 border-t border-rule-soft py-2.5">
                  <span>{t(`memory.source.${s}`)}</span><span className="tabular-nums">{side(stats[s], t)}</span>
                </li>
              ))}
            </ul>
          </>)}
        </section>
      </div>
      <CoachTip area="memory" />
    </main>
  );
}

export default function MemoryPageRoute() {
  return (
    <ResetOnHide>
      <MemoryPage />
    </ResetOnHide>
  );
}
