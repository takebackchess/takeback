'use client';

import ResetOnHide from '@/components/ResetOnHide';
import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { notFound, useSearchParams } from 'next/navigation';
import Board from '@/components/Board';
import BlindBoard, { usePeek } from '@/components/blindfold/BlindBoard';
import Lesson from '@/components/blindfold/Lesson';
import MoveInput from '@/components/play/MoveInput';
import OpponentPicker from '@/components/play/OpponentPicker';
import { Engine, pickEngineFile } from '@/lib/engine/uci';
import { LEVELS, mulberry32 } from '@/lib/bot/levels';
import { makeEndgame } from '@/lib/blindfold/endgames';
import { levelStats } from '@/lib/blindfold/runs';
import { createOpponent, type Opponent, type OpponentSpec } from '@/lib/play/opponents';
import { apply, newGame, resign, resultText, toSan, turn, type GameState, type Side } from '@/lib/play/game';
import { moveWords } from '@/lib/speech/moves';
import { describePosition } from '@/lib/puzzles/describe';
import { End, fromTo, LEFT, MAIN, ModePicker, Reply, RIGHT, save, SPLIT, StageHeader, useSpeech, type Mode } from '../shared';
import { Button } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';
import ResultBlock from '@/components/puzzle/ResultBlock';

type Speech = ReturnType<typeof useSpeech>;
// how much is shown: kept by the page, so the next endgame or game opens as you left the last one
type View = { mode: Mode; setMode: (m: Mode) => void; showMoves: boolean; setShowMoves: (on: boolean) => void };
type Outcome = { text: string; won: boolean; draw: boolean };
type Props = {
  start?: string; you: Side; opponent: Opponent; name: string; limit?: number; sp: Speech; view: View; onEnd: (o: Outcome, peeks: number) => void;
  title?: string;
  leave?: ReactNode; // a way out beside "Resign"
  study?: boolean; // show the start position until the player hides it
  opening?: Promise<string | null>; // the opponent's first move, requested by the caller
  result?: (moves: ReactNode) => ReactNode; // the caller's ResultBlock once the game is over, given the "Show moves" control
};

const KINDS = [['KQ', 30], ['KR', 40]] as const;

// Full-strength Stockfish at depth 12, with its own worker.
// The worker starts on the first move, so a dispose (unmount) followed by a remount starts a fresh one.
function stockfishDefender(): Opponent {
  let engine: Engine | null = null;
  return {
    label: 'Stockfish',
    async move(fen) {
      try {
        return (await (engine ??= new Engine(new Worker(pickEngineFile(crossOriginIsolated)))).analyse(fen, 12)).bestUci;
      } catch (e) {
        // A failed Engine stays failed, so "Try again" starts a fresh worker.
        if ((e as Error).message !== 'superseded') {
          engine?.terminate();
          engine = null;
        }
        throw e;
      }
    },
    dispose() {
      engine?.terminate();
      engine = null;
    },
  };
}

/** One blindfold game: the user moves by typing, voice or the grid; `opponent` answers. */
function BlindGame({ start, you, opponent, name, limit, sp, view, onEnd, title, leave, study = false, opening, result }: Props) {
  const t = useT();
  const [state, setState] = useState<GameState>(() => newGame(start));
  const [lastMove, setLastMove] = useState<[string, string]>();
  const { mode, setMode, showMoves, setShowMoves } = view;
  const [note, setNote] = useState(''); // a move refused on the board
  const [thinking, setThinking] = useState(false);
  const [failed, setFailed] = useState(false);
  const [over, setOver] = useState<string>();
  const [studying, setStudying] = useState(study);
  const area = useRef<HTMLElement>(null);
  const boardBox = useRef<HTMLDivElement>(null);
  const peeks = useRef(0);
  const peek = usePeek(state.fen, () => { peeks.current++; });
  const gen = useRef(0); // bumped on end and unmount: late replies are dropped
  const latest = useRef({ sp, onEnd });
  useEffect(() => {
    latest.current = { sp, onEnd };
  });

  function end(text: string, won: boolean, draw = false) {
    gen.current++;
    setOver(text);
    latest.current.onEnd({ text, won, draw }, peeks.current);
  }

  function play(s: GameState, san: string) {
    const mine = turn(s) === you;
    const move = moveWords(san, t);
    const played = mine ? t('play.youPlayed', { move }) : t('play.theyPlayed', { name, move });
    const next = apply(s, san);
    setState(next);
    setNote('');
    setLastMove(fromTo(s.fen, san));
    const result = resultText(next, you, t);
    const yours = Math.ceil(next.moves.length / 2); // only level 4 has a limit, and there you are white and move first
    const out = result || (limit && mine && yours >= limit ? t('blindfold.limitReached', { limit }) : '');
    latest.current.sp.announce(`${played}${out ? ` ${out}` : ''}`);
    if (out) return end(out, next.status === 'checkmate' && next.winner === you, next.status === 'stalemate' || next.status === 'draw');
    if (turn(next) !== you) ask(next);
  }

  async function ask(s: GameState, pending?: Promise<string | null>) {
    const mine = gen.current;
    setThinking(true);
    setFailed(false);
    try {
      const uci = await (pending ?? opponent.move(s.fen));
      if (mine !== gen.current) return;
      const san = uci && toSan(s.fen, uci);
      if (!san) throw new Error(`bad move: ${uci}`);
      setThinking(false);
      play(s, san);
    } catch {
      if (mine !== gen.current) return;
      setThinking(false);
      setFailed(true);
    }
  }

  useEffect(() => {
    // the request itself was made once by the caller; a StrictMode re-run only re-attaches to it
    if (opening) ask(state, opening);
    if (study) latest.current.sp.announce(`${t('blindfold.study')} ${t('play.youPlay.w')} ${describePosition(state.fen, t)}`);
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, not a DOM ref
      gen.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per game
  }, []);

  function hide() {
    setStudying(false);
    if (innerWidth < 1024) boardBox.current?.parentElement?.scrollIntoView({ block: 'start' }); // one column: board, reply and move box share the screen
    sp.announce(`${t('blindfold.hiddenYourMove')}${limit ? ` ${t('blindfold.mateWithin', { count: limit })}` : ''}`); // replaces the description
  }

  const yourTurn = !over && !thinking && !studying && turn(state) === you;
  useEffect(() => {
    // a disabled input drops focus to the body; give it back when it is your move again
    if (yourTurn && document.activeElement === document.body) area.current?.querySelector<HTMLInputElement>('input[placeholder]')?.focus({ preventScroll: true });
  }, [yourTurn]);
  // after the result block's own scroll (a child's effect runs first): the final position's top under the nav, the
  // result beside it (wide) or under it (phone); no smooth scrolling, so reduced motion holds
  useEffect(() => { if (over) boardBox.current?.scrollIntoView({ block: 'start' }); }, [over]);
  const userMove = (input: string) => {
    const san = toSan(state.fen, input);
    if (!yourTurn) return;
    if (!san) { // typed moves are checked in the move box, so this one came from the board
      setNote(t('play.notLegal', { move: input }));
      return sp.read(t('play.notLegal', { move: input }));
    }
    play(state, san);
  };

  const moves = (
    <>
      <label className="flex min-h-11 items-center gap-3 font-bold">
        <input type="checkbox" className="size-5 accent-[var(--accent)]" checked={showMoves} onChange={(e) => setShowMoves(e.target.checked)} />
        {t('blindfold.showMoves')}
      </label>
      {showMoves && (
        <ol aria-label={t('play.movesLabel')} className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
          {state.moves.map((m, i) => <li key={i}>{m}</li>)}
        </ol>
      )}
    </>
  );

  const side = you === 'w' ? 'white' : 'black';
  const last = state.moves.length - (turn(state) === you ? 1 : 0); // where the opponent's latest move stands, or would
  return (
    <section ref={area} aria-label={t('play.gameLabel')} className={`${SPLIT} scroll-mt-16`}>
      <div className={`${RIGHT} !space-y-1 side:row-start-1`}>
        {title && <h2 className="font-semibold">{title}</h2>}
        <p className={title ? 'text-ink-soft' : 'font-semibold'}>{!title && `${name}. `}{t(`play.youPlay.${you}`)}{limit ? ` ${t('blindfold.mateWithinPlayed', { count: limit, played: Math.ceil(state.moves.length / 2) })}` : ''}</p>
        {studying && <p>{t('blindfold.study')}</p>}
      </div>
      <div ref={boardBox} className={`${LEFT} scroll-mt-16`}>
        {studying || over
          ? <Board fen={state.fen} orientation={side} lastMove={lastMove} interactive={false} announce={false} />
          : <BlindBoard fen={state.fen} orientation={side} mode={mode} lastMove={lastMove} onMove={userMove} disabled={!yourTurn} peeking={peek.on} />}
      </div>
      <div className={`${RIGHT} side:row-start-2`}>
        {studying && <Button variant="primary" onClick={hide}>{t('blindfold.hide')}</Button>}
        {!over && !studying && (
          <>
            <Reply name={name} mine={state.moves[last - 1]} reply={state.moves[last]} wait={thinking ? t('play.thinking', { name }) : undefined} />
            <MoveInput fen={state.fen} onMove={userMove} disabled={!yourTurn} voice={sp.voice} note={note}>{peek.button}</MoveInput>
            {peek.live}
          </>
        )}
        {failed && (
          <div role="alert" className="space-y-2">
            <p className="font-bold text-danger">{t(!navigator.onLine ? 'play.botOffline' : name === 'Stockfish' ? 'blindfold.engineFailed' : 'play.botFailed')}</p>
            <Button onClick={() => ask(state)}>{t('play.tryAgain')}</Button>
          </div>
        )}
        {over ? result?.(moves) : !studying && <>
          <ModePicker mode={mode} onChange={setMode} />
          {moves}
        </>}
        {!over && !limit && (
          <div className="flex flex-wrap gap-3"><Button onClick={() => {
            if (!window.confirm(t('play.resignAsk'))) return;
            const r = resign(state, you);
            setState(r);
            end(resultText(r, you, t), false);
          }}>{t('play.resign')}</Button>{leave}</div>
        )}
      </div>
    </section>
  );
}

function Level4({ sp, view }: { sp: Speech; view: View }) {
  const t = useT();
  const [rand] = useState(() => mulberry32(Math.floor(Math.random() * 2 ** 32)));
  const [step, setStep] = useState(0);
  const [fen, setFen] = useState(() => makeEndgame('KQ', rand));
  const [done, setDone] = useState<{ text: string; pass: boolean }>();
  const [firstWon, setFirstWon] = useState<string>(); // the game's outcome line once endgame 1 is won
  const [session, setSession] = useState(0);
  const [engine] = useState(stockfishDefender);
  const [total, setTotal] = useState(0); // peeks in this session
  useEffect(() => () => engine.dispose(), [engine]);

  function onEnd(o: Outcome, peeks: number) {
    const all = total + peeks;
    setTotal(all);
    if (o.won && step === 0) return setFirstWon(o.text); // its result's "Next endgame" moves on
    const pass = o.won;
    setDone({ text: `${o.text} ${t(pass ? 'blindfold.endgamesPassed' : 'blindfold.endgamesNotYet')} ${t('blindfold.peeks', { peeks: all })}`, pass });
    save({ level: 4, result: pass ? 'pass' : 'fail', score: step + (pass ? 1 : 0), peeks: all });
  }

  const [kind, limit] = KINDS[step];
  return (
      <BlindGame title={t('blindfold.endgameStep', { n: step + 1, label: t(`blindfold.kind.${kind}`) })} view={view} key={`${session}:${step}`} start={fen} you="w" opponent={engine} name="Stockfish" limit={limit} sp={sp} onEnd={onEnd} study result={(moves) => done ? (
        <End text={done.text} after={done.pass ? 'endings' : undefined} again={() => {
          setTotal(0);
          setFen(makeEndgame('KQ', rand));
          setStep(0);
          setFirstWon(undefined);
          setDone(undefined);
          setSession(session + 1);
        }}>{moves}</End>
      ) : firstWon && step === 0 && (
        <ResultBlock verdict={`${firstWon} ${t('blindfold.firstWon')} ${t('blindfold.peeks', { peeks: total })}`} verdictTestid="blindfold-result" actions={
          <Button variant="primary" onClick={() => { setFen(makeEndgame('KR', rand)); setStep(1); }}>{t('blindfold.nextEndgame')}</Button>
        }>{moves}</ResultBlock>
      )} />
  );
}

function Level5({ sp, view }: { sp: Speech; view: View }) {
  const t = useT();
  const [spec, setSpec] = useState<OpponentSpec>({ kind: 'bot', level: 1 });
  const [colour, setColour] = useState<Side>('w');
  const [game, setGame] = useState<{ opponent: Opponent; name: string; you: Side; n: number; opening?: Promise<string | null> }>();
  const [result, setResult] = useState<string>();
  const [first, setFirst] = useState(true); // no game here yet: the lesson says to begin with the weakest bot
  useEffect(() => {
    let alive = true;
    levelStats(5).then((s) => alive && setFirst(s.runs === 0), () => {});
    return () => { alive = false; };
  }, []);
  const current = useRef<Opponent>(null);
  useEffect(() => () => current.current?.dispose(), []);

  function start() {
    current.current?.dispose();
    const opponent = createOpponent(spec, t);
    current.current = opponent;
    setResult(undefined);
    // asked here, not in a mount effect, so StrictMode cannot request it twice
    const opening = colour === 'b' ? opponent.move(newGame().fen) : undefined;
    setGame((g) => ({ opponent, opening, name: spec.kind === 'stockfish' ? `Stockfish ${spec.elo}` : t(`play.bot.${LEVELS.find((l) => l.id === spec.level)!.id}`), you: colour, n: (g?.n ?? 0) + 1 }));
  }

  const another = () => { current.current?.dispose(); current.current = null; setGame(undefined); };

  function onEnd(o: Outcome, peeks: number) {
    const r = o.won ? 'win' : o.draw ? 'draw' : 'loss';
    setResult(`${o.text} ${t(`blindfold.recorded.${r}`)} ${t('blindfold.peeks', { peeks })}`);
    save({ level: 5, result: r, peeks });
  }

  if (game)
    return (
      <BlindGame key={game.n} view={view} you={game.you} opponent={game.opponent} name={game.name} sp={sp} onEnd={onEnd} opening={game.opening}
        leave={<Button onClick={another}>{t('play.newGame')}</Button>}
        result={(moves) => result && <End text={result} again={another} againLabel={t('play.newGame')}>{moves}</End>} />
    );
  return (
    <form className="max-w-[48rem] space-y-6" onSubmit={(e) => { e.preventDefault(); start(); }}>
      <OpponentPicker easiest={first} value={spec} onChange={setSpec} colour={{ value: colour, onChange: (v) => setColour(v as Side), allowRandom: false }} />
      <Button type="submit" variant="primary" className="min-w-32">{t('play.start')}</Button>
    </form>
  );
}

function PlayLevel({ level }: { level: 4 | 5 }) {
  const t = useT();
  const sp = useSpeech();
  const [started, setStarted] = useState(false);
  const [mode, setMode] = useState<Mode>('coords');
  const [showMoves, setShowMoves] = useState(false);
  const view = { mode, setMode, showMoves, setShowMoves };
  const slug = level === 4 ? 'endings' : 'games';
  const begin = () => { setStarted(true); scrollTo({ top: 0 }); };
  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <StageHeader slug={slug} lead={started ? undefined : t(`blindfold.stage.${slug}.about`)} skip={started ? undefined : begin} />
      {sp.live}
      {!started ? <Lesson slug={slug} read={sp.read} onStart={begin} /> : level === 4 ? <Level4 sp={sp} view={view} /> : <Level5 sp={sp} view={view} />}
      <div className="mt-10 border-t border-rule pt-6">{sp.toggles}</div>
    </main>
  );
}

function Param() {
  const level = useSearchParams().get('level');
  if (level !== '4' && level !== '5') notFound();
  return <PlayLevel key={level} level={Number(level) as 4 | 5} />;
}

function BlindfoldPlayPage() {
  const t = useT();
  return <Suspense fallback={<main className={MAIN}>{t('blindfold.loading')}</main>}><Param /></Suspense>;
}

export default function BlindfoldPlayPageRoute() {
  return (
    <ResetOnHide>
      <BlindfoldPlayPage />
    </ResetOnHide>
  );
}
