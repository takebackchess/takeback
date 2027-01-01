'use client';

import Blank from '@/components/comic/Blank';
import { displayName } from '@/lib/names';
import { askedFrom, isDue } from '@/lib/srs';
import { useEffect, useRef, useState } from 'react';
import ResetOnHide from '@/components/ResetOnHide';
import Link from '@/components/LocaleLink';
import Board from '@/components/Board';
import MoveInput from '@/components/play/MoveInput';
import { Engine, pickEngineFile } from '@/lib/engine/uci';
import { apply, fenParam, lastMove, newGame, resign, resultText, toSan, turn, type GameState, type Side } from '@/lib/play/game';
import { moveWords } from '@/lib/speech/moves';
import {
  ENGINE_MOVETIME_MS, FINAL_DEPTH, MATE_CP, MAX_MOVES, OPENING_MOVES, drillOver, finalCp, holdFrom, listPlayouts, passed, recordResult, type Goal, type Listed,
} from '@/lib/puzzles/playout';
import { markPlayedOut } from '@/lib/openings/repair';
import { Button, ButtonLink } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import type { T } from '@/lib/i18n/t';
import { figurines, San } from '@/components/chess/San';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import SoloBar from '@/components/puzzle/SoloBar';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { describePosition } from '@/lib/puzzles/describe';
import { saveResult } from '@/lib/saving';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

// shown through figurines, which sets the signed number apart: in Hebrew the sign would otherwise follow it ("1.0−")
const pawns = (cp: number, t: T) => Math.abs(cp) >= MATE_CP ? t(cp > 0 ? 'puzzles.playout.mateFor' : 'puzzles.playout.mateAgainst') : `${cp > 0 ? '+' : cp < 0 ? '−' : ''}${(Math.abs(cp) / 100).toFixed(1)}`;
const goalText = (g: Goal, t: T) => g.cp === holdFrom(MATE_CP).cp ? t('puzzles.playout.goal.mate') : t(`puzzles.playout.goal.${g.kind}`, { score: pawns(g.cp, t) });

// free: a ?fen= start (from the repertoire gaps): no card, and the goal is set at the end from the engine's view of the start
// repair: a free start that is an opening repair's one play-out (lib/openings/repair.ts), by the line's id
type Drill = { p: Listed & { repair?: string }; state: GameState; free?: true };
type End = { cp: number; pass: boolean; from?: number; goal?: Goal };
const maxOf = (d: Drill) => (d.free ? OPENING_MOVES : MAX_MOVES);
const freePlayout = (fen: string, side: Side, repair?: string | null): Drill['p'] => ({ id: 'fen', fen, side, goal: holdFrom(0), gameId: '', ply: 0, winDrop: 0, ...(repair && { repair }) });

function PlayoutPage() {
  const t = useT();
  const fmt = useFormat();
  const [list, setList] = useState<Listed[] | null>(null);
  const [error, setError] = useState('');
  const [drill, setDrill] = useState<Drill | null>(null);
  const [thinking, setThinking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [end, setEnd] = useState<End | null>(null);
  const [message, setMessage] = useState('');
  const engine = useRef<Engine | null>(null);
  const gen = useRef(0); // bumped on start, back and unmount: late engine replies are dropped
  const goalRef = useRef<HTMLDivElement>(null);
  const [starts, setStarts] = useState(0);
  const [fromDue, setFromDue] = useState(false); // opened from the review queue (/due): its result links back there

  const refresh = (open?: string | null, due = false) => listPlayouts().then((l) => {
    setList(l);
    // ?id= from the review opens that drill; an id that isn't in the list leaves the list
    const p = open && l.find((x) => x.id === open);
    setFromDue(!!p && due);
    if (p) start(p);
  }, (e) => setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const fen = fenParam(q.get('fen'));
    void refresh(fen ? null : q.get('id'), q.get('from') === 'due');
    if (fen) start(freePlayout(fen, q.get('side') === 'b' ? 'b' : 'w', q.get('repair')), true);
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter: late engine replies must see the unmount
      gen.current++;
      engine.current?.terminate();
      engine.current = null; // a remount (dev Strict Mode) whose engine moves first needs a live worker
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the Start (or the gaps page's link, or Play again) that was focused is gone: focus the goal, so Tab goes on to the move box
  // (a ?fen= start comes before the list, which the drill waits for)
  const listed = list !== null;
  useEffect(() => { if (starts && listed) goalRef.current?.focus({ preventScroll: true }); }, [starts, listed]);

  // A failed Engine stays failed, so each retry after a failure gets a fresh worker.
  const getEngine = () => (engine.current ??= new Engine(new Worker(pickEngineFile(crossOriginIsolated))));
  const dropEngine = () => { engine.current?.terminate(); engine.current = null; };

  async function finish(d: Drill) {
    const mine = gen.current;
    const judge = async (fen: string) => finalCp(newGame(fen), d.p.side, (await getEngine().analyse(fen, FINAL_DEPTH)).score);
    let cp = finalCp(d.state, d.p.side);
    let from: number | null = null;
    if (cp === null || d.free) {
      setThinking(true);
      try {
        if (d.free) from = await judge(d.p.fen);
        if (cp === null) cp = await judge(d.state.fen);
      } catch {
        if (mine !== gen.current) return;
        dropEngine();
        setThinking(false);
        setFailed(true);
        return;
      }
      if (mine !== gen.current) return;
      setThinking(false);
    }
    if (cp === null || (d.free && from === null)) { setFailed(true); return; }
    const goal = d.free ? holdFrom(from!) : d.p.goal;
    const pass = passed(goal, cp);
    setEnd({ cp, pass, ...(d.free && { from: from!, goal }) });
    setMessage(t(pass ? 'puzzles.playout.passed' : 'puzzles.playout.failed'));
    try {
      if (!d.free) await saveResult(recordResult(d.p.id, pass));
      else if (d.p.repair) await saveResult(markPlayedOut(d.p.repair));
    } catch { /* <SaveFailed> says it */ }
  }

  async function reply(d: Drill) {
    const mine = gen.current;
    setThinking(true);
    setFailed(false);
    try {
      const uci = await getEngine().play(d.state.fen, ENGINE_MOVETIME_MS);
      if (mine !== gen.current) return;
      const san = uci && toSan(d.state.fen, uci);
      if (!san) throw new Error(`bad engine move: ${uci}`);
      setThinking(false);
      step(d, san);
    } catch {
      if (mine !== gen.current) return;
      dropEngine();
      setThinking(false);
      setFailed(true);
    }
  }

  function step(d: Drill, san: string) {
    const mover = turn(d.state) === d.p.side ? 'puzzles.playout.youPlayed' : 'puzzles.playout.theyPlayed';
    const next = { ...d, state: apply(d.state, san) };
    setDrill(next);
    setMessage(t(mover, { move: moveWords(san, t) }));
    if (drillOver(next.state, maxOf(next))) void finish(next);
    else if (turn(next.state) !== d.p.side) void reply(next);
  }

  function start(p: Drill['p'], free?: true) {
    gen.current++;
    engine.current?.newGame();
    setEnd(null);
    setFailed(false);
    setThinking(false);
    const d: Drill = { p, state: newGame(p.fen), ...(free && { free }) };
    setDrill(d);
    setMessage(free ? t('puzzles.playout.freeGoal') : goalText(p.goal, t));
    setStarts((n) => n + 1);
    if (turn(d.state) !== p.side) void reply(d); // from the end of your prep the opponent moves first
  }

  function back() {
    gen.current++;
    engine.current?.halt();
    setDrill(null);
    setEnd(null);
    setThinking(false);
    setFailed(false);
    void refresh();
  }

  function resignClick() {
    if (!drill || !window.confirm(t('play.resignAsk'))) return;
    gen.current++;
    engine.current?.halt();
    setThinking(false);
    const next = { ...drill, state: resign(drill.state, drill.p.side) };
    setDrill(next);
    void finish(next);
  }

  const source = (p: Listed, free?: true) => {
    if (free) return <Link className="link" href="/puzzles/repertoire/gaps">{t('puzzles.playout.toGaps')}</Link>;
    const g = p.game;
    const vs = g ? t('puzzles.playout.source', { opponent: displayName(g.userColor === 'white' ? g.black : g.white, t), date: fmt.day(g.date) }) : t('puzzles.fromGame');
    return <>{vs} <ButtonLink variant="quiet" href={`/games/${encodeURIComponent(p.gameId)}?ply=${p.ply}`}>{t('puzzles.openGame')}</ButtonLink></>;
  };

  let body;
  if (error) body = <p role="alert">{error}</p>;
  else if (!list) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!drill) {
    const now = Date.now();
    body = list.length === 0 ? (
      <Blank>{t('puzzles.playout.empty')}</Blank>
    ) : (
      <ul role="list" className="divide-y divide-rule-soft border-b-[1.5px] border-ink">
        {list.map((p) => (
          <li key={p.id} className="grid gap-x-8 gap-y-3 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0">
              <h2 className="font-semibold">{figurines(goalText(p.goal, t))}</h2>
              <p className="mt-0.5 text-ink-soft">{source(p)}</p>
              <p className="mt-1 text-sm tabular-nums text-ink-soft">
                {!p.card ? t('puzzles.playout.new') : isDue(p.card, now) ? t('puzzles.playout.due') : t('puzzles.playout.next', { when: fmt.fromNow(askedFrom(p.card, now), now) })}
              </p>
            </div>
            <Button variant={p === list[0] ? 'primary' : 'secondary'} onClick={() => start(p)}>
              {t('puzzles.start')}<span className="sr-only"> {goalText(p.goal, t)}</span>
            </Button>
          </li>
        ))}
      </ul>
    );
  } else {
    const s = drill.state;
    const over = drillOver(s, maxOf(drill));
    const yours = !over && !thinking && turn(s) === drill.p.side;
    const made = Math.ceil(s.moves.length / 2);
    const decisive = s.status === 'checkmate' || s.status === 'resigned';
    body = (
      <><SoloBar onStop={fromDue || drill.p.repair ? undefined : back} />
      <section aria-label={t('puzzles.playout.title')} className={BOARD_COLS}>
        <div className="min-w-0">
          <Board
            fen={s.fen}
            lastMove={lastMove(s)}
            orientation={drill.p.side === 'w' ? 'white' : 'black'}
            interactive={yours}
            announce={false}
            onMove={(from, to, promotion) => {
              const san = toSan(s.fen, from + to + (promotion ?? ''));
              if (san && yours) step(drill, san);
            }}
          />
          <p className="sr-only" data-testid="playout-position">{describePosition(s.fen, t)}</p>
        </div>
        <div className="min-w-0 space-y-5">
          {/* once it ends the result comes first, and the move box, the move count and Resign go */}
          {end ? (
            <ResultBlock verdict={t(end.pass ? 'puzzles.playout.passed' : 'puzzles.playout.failed')} verdictTestid="playout-result" tone={end.pass ? 'text-accent' : ''} actions={<>
              {fromDue ? <ButtonLink variant="primary" href="/due">{t('due.back')}</ButtonLink>
                : drill.p.repair ? <ButtonLink variant="primary" href="/puzzles/repertoire?tab=lines">{t('puzzles.playout.toRepairs')}</ButtonLink>
                : <Button variant="primary" onClick={back}>{t('puzzles.playout.back')}</Button>}
              <Button onClick={() => start(drill.p, drill.free)}>{t('puzzles.playout.again')}</Button>
              {(fromDue || drill.p.repair) && <Button variant="quiet" onClick={back}>{t('puzzles.playout.back')}</Button>}
            </>}>
              {!drill.free && <p className="text-ink-soft">{figurines(goalText(drill.p.goal, t))}</p>}
              <p className="text-ink-soft">
                {s.status !== 'playing' && `${resultText(s, drill.p.side, t)} `}
                {/* a mate or a resignation is the whole story: its end score is a stand-in, not Stockfish's */}
                {figurines(decisive ? (end.from === undefined ? '' : t('puzzles.playout.started', { from: pawns(end.from, t) }))
                  : end.from === undefined ? t('puzzles.playout.final', { score: pawns(end.cp, t) }) : t('puzzles.playout.verdict', { from: pawns(end.from, t), score: pawns(end.cp, t) }))}
              </p>
              {/* from a mate against you there was nothing to hold */}
              {end.goal && end.goal.cp > -MATE_CP && <p className="text-ink-soft">{figurines(goalText(end.goal, t))}</p>}
            </ResultBlock>
          ) : (
            <div ref={goalRef} tabIndex={-1} className="border-y-[1.5px] border-ink py-4 outline-none">
              <p className="text-title font-semibold">{drill.free ? t('puzzles.playout.fromHere') : figurines(goalText(drill.p.goal, t))}</p>
              {drill.free && <p className="mt-1">{t('puzzles.playout.freeGoal')}</p>}
              <p className="solo-off mt-1 text-ink-soft">{t('puzzles.playout.rules', { moves: maxOf(drill) })}</p>
              {!over && <p className="mt-1 text-sm tabular-nums text-ink-soft">{t('puzzles.playout.progress', { made, total: maxOf(drill) })}</p>}
            </div>
          )}
          {!over && <MoveInput fen={s.fen} onMove={(san) => yours && step(drill, san)} disabled={!yours} voice={false} />}
          {thinking && <p className="text-ink-soft">{t('puzzles.playout.thinking')}</p>}
          {failed && (
            <div role="alert" className="space-y-2">
              <p className="font-bold text-danger">{t('puzzles.playout.engineFailed')}</p>
              <Button onClick={() => (over ? finish(drill) : reply(drill))}>{t('puzzles.tryAgain')}</Button>
            </div>
          )}
          <ol aria-label={t('play.movesLabel')} className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
            {s.moves.map((m, i) => <li key={i}><San>{m}</San></li>)}
          </ol>
          {!end && (
            <div className="flex flex-wrap gap-3">
              {!over && <Button onClick={resignClick}>{t('play.resign')}</Button>}
              <Button onClick={() => start(drill.p, drill.free)}>{t('puzzles.playout.again')}</Button>
              <Button className="solo-off" onClick={back}>{t('puzzles.playout.back')}</Button>
            </div>
          )}
          {!drill.p.repair && <p className="solo-off text-ink-soft">{source(drill.p, drill.free)}</p>}
        </div>
      </section></>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.playout.title')} lead={drill ? undefined : t('puzzles.playout.intro')} />
      <p role="status" className="sr-only">{message}</p>
      {body}
    </main>
  );
}

export default function PlayoutRoute() {
  return <ResetOnHide><PlayoutPage /></ResetOnHide>;
}
