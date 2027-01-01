'use client';

import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import Link from '@/components/LocaleLink';
import { Chess } from 'chess.js';
import Board from '@/components/Board';
import { describePosition } from '@/lib/puzzles/describe';
import MoveInput from '@/components/play/MoveInput';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import SoloBar from '@/components/puzzle/SoloBar';
import { markOn, type Sign } from '@/components/review/MoveSign';
import ResetOnHide from '@/components/ResetOnHide';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { Button, LoadFailed, PageHeader } from '@/components/ui';
import { Engine, pickEngineFile } from '@/lib/engine/uci';
import { toSan } from '@/lib/play/game';
import { bestGuess, engineCp, guessSide, loadClassics, points, recordGuess, type Classic } from '@/lib/masters/guess';
import type { MasterGuessRow } from '@/lib/types';
import { formatResult } from '@/lib/games/filter';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { figurines } from '@/components/chess/San';
import { loadWords, type LessonWords } from '@/lib/masters/lessons';
import type { T as Translate } from '@/lib/i18n/t';
import { errorLine } from '@/lib/saving';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const LOW = 3; // points: this or less is a wrong move
const HOLD_MS = 1200; // your move stays on the board in its colour this long, then the game goes on
const FIRST_GUESS = 10; // plies before move 6 are played for you (ruling 6)

const surname = (name: string) => name.split(' ').at(-1)!;
const title = (g: Classic) => `${g.white} – ${g.black}`;
const moveNo = (ply: number) => `${Math.floor(ply / 2) + 1}${ply % 2 ? '...' : '.'}`;
const youPlay = (t: Translate, side: 'w' | 'b', name: string) => t(side === 'w' ? 'masters.guess.youPlayWhite' : 'masters.guess.youPlayBlack', { name });
const bdi = (s: string) => <bdi>{s}</bdi>;
const place = (t: Translate, g: Classic) => (g.kind ? `${g.event}, ${t(`masters.guess.kind.${g.kind}`)}` : g.event);

// One Stockfish per page, started on the first scored guess; a dispose (unmount) and remount starts a fresh one.
function scorer() {
  let engine: Engine | null = null;
  return {
    /** Centipawns after a move from `side`'s point of view, mates clamped to ±1000. */
    async evalFor(fen: string, side: 'w' | 'b'): Promise<number> {
      const c = new Chess(fen);
      if (c.isCheckmate()) return c.turn() === side ? -1000 : 1000;
      if (c.isDraw()) return 0;
      try {
        const e = (engine ??= new Engine(new Worker(pickEngineFile(crossOriginIsolated))));
        const cp = await engineCp(() => e.analyse(fen, 12));
        return side === 'w' ? cp : -cp;
      } catch (e) {
        // A failed Engine stays failed, so "Try again" starts a fresh worker.
        if ((e as Error).message !== 'superseded') { engine?.terminate(); engine = null; }
        throw e;
      }
    },
    dispose() { engine?.terminate(); engine = null; },
  };
}

type Feedback = { ply: number; guess: string; pts: number; master: string; reply?: string };
type Shown = { fen: string; last: [string, string]; sign?: Sign }; // your move on the board: being scored, then in its colour
type Run = { game: Classic; side: 'w' | 'b'; ply: number; score: number; max: number; last?: Feedback; over: boolean };

/** Plays the moves that are not yours: the opening, and the opponent's replies. */
function advance(r: Run): Run {
  let ply = r.ply;
  const n = r.game.moves.length;
  while (ply < n && (ply < FIRST_GUESS || (ply % 2 ? 'b' : 'w') !== r.side)) ply++;
  return { ...r, ply, over: ply >= n };
}

function fenAt(g: Classic, ply: number) {
  const c = new Chess();
  let last: [string, string] | undefined;
  for (const san of g.moves.slice(0, ply)) { const m = c.move(san); last = [m.from, m.to]; }
  return { fen: c.fen(), last };
}

function Picker({ games, onPick }: { games: Classic[]; onPick: (g: Classic) => void }) {
  const t = useT();
  const [bests, setBests] = useState<Record<string, MasterGuessRow | undefined>>({});
  useEffect(() => {
    let alive = true;
    Promise.all(games.map(async (g) => [g.id, await bestGuess(g.id)] as const))
      .then((rows) => alive && setBests(Object.fromEntries(rows)), () => {});
    return () => { alive = false; };
  }, [games]);
  return (
    <ul className="box divide-y divide-rule-soft px-4 sm:px-6" aria-label={t('masters.guess.list')}>
      {games.map((g) => {
        const best = bests[g.id];
        return (
          // the row is the button (its title stretched over it); "Play this game" at the end is its look, not a second target
          <li key={g.id} className="relative grid gap-x-8 gap-y-1 py-4 transition-colors duration-150 hover:bg-surface-2 focus-within:bg-surface-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-ink-soft">{place(t, g)}, {g.year} <span className="tabular-nums">({formatResult(g.result)})</span></p>
              <h2 className="text-title font-semibold leading-snug">
                <button type="button" onClick={() => onPick(g)} aria-label={t('masters.guess.playAria', { game: title(g) })}
                  className="text-start after:absolute after:inset-0 after:content-['']">{title(g)}</button>
              </h2>
              <p className="text-ink-soft">{youPlay(t, guessSide(g), surname(guessSide(g) === 'w' ? g.white : g.black))}{best ? <>{' '}<T k="masters.guess.yourBest" vars={{ score: best.score, max: best.max }} components={{ b: (s) => <span className="font-num font-bold text-ink">{s}</span> }} /></> : null}</p>
            </div>
            <span aria-hidden="true" className="link">{t('masters.guess.play')}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Guess() {
  const t = useT();
  const locale = useLocale();
  const [games, setGames] = useState<Classic[]>();
  const [notes, setNotes] = useState<{ id: string; at: LessonWords['notes'] }>();
  const [loadError, setLoadError] = useState('');
  const [run, setRun] = useState<Run>();
  const [thinking, setThinking] = useState(false);
  const [failed, setFailed] = useState<string>(); // the guess to score again
  const [shown, setShown] = useState<Shown>();
  const [saveError, setSaveError] = useState('');
  const [round, setRound] = useState(0);
  const [engine] = useState(scorer);
  const gen = useRef(0); // bumped on finish, new game and unmount: late scores are dropped
  const heading = useRef<HTMLSpanElement>(null);
  const stage = useRef<HTMLElement>(null);

  useEffect(() => () => { gen.current++; engine.dispose(); }, [engine]);
  // "Guess the whole game" in a lesson names the game in the address
  const named = useEffectEvent((all: Classic[]) => {
    const g = all.find((x) => x.id === new URLSearchParams(location.search).get('game'));
    if (g && run?.game.id !== g.id) start(g);
  });
  useEffect(() => {
    let alive = true;
    loadClassics().then((g) => { if (alive) { setGames(g); named(g); } }, (e) => alive && setLoadError((e as Error).message));
    return () => { alive = false; };
  }, []);
  // a new game focuses its title (the board's section while the page is cleared); a finished one, its ResultBlock
  useEffect(() => {
    if (run?.over) return;
    heading.current?.focus({ preventScroll: true });
    if (document.activeElement !== heading.current) stage.current?.focus({ preventScroll: true });
  }, [run?.over, run?.game.id]);
  useEffect(() => {
    if (!shown?.sign) return;
    const timer = setTimeout(() => setShown(undefined), HOLD_MS);
    return () => clearTimeout(timer);
  }, [shown]);

  const pos = useMemo(() => (run ? fenAt(run.game, run.ply) : undefined), [run]);

  function finish(r: Run) {
    gen.current++;
    setThinking(false);
    setShown(undefined);
    setFailed(undefined);
    setRun({ ...r, over: true });
    if (r.max > 0) save(r);
  }
  function save(r: Run) {
    setSaveError('');
    const mine = gen.current;
    recordGuess(r.game.id, r.score, r.max).catch((e) => { if (mine === gen.current) setSaveError(t('masters.guess.saveFailed', { error: errorLine(e) })); });
  }

  async function guess(san: string) {
    if (!run || run.over || thinking || !pos) return;
    const r = run;
    const master = r.game.moves[r.ply];
    const mine = ++gen.current;
    setFailed(undefined);
    const c = new Chess(pos.fen), m = c.move(san);
    const move = { fen: c.fen(), last: [m.from, m.to] as [string, string] };
    let pts = 10;
    if (san !== master) {
      setThinking(true);
      setShown(move);
      try {
        const after = (m: string) => { const c = new Chess(pos.fen); c.move(m); return c.fen(); };
        const yours = await engine.evalFor(move.fen, r.side);
        const theirs = await engine.evalFor(after(master), r.side);
        pts = points(yours, theirs);
      } catch {
        if (mine !== gen.current) return;
        setThinking(false);
        setShown(undefined);
        return setFailed(san);
      }
      if (mine !== gen.current) return;
      setThinking(false);
    }
    const last: Feedback = { ply: r.ply, guess: san, pts, master, reply: r.game.moves[r.ply + 1] };
    const next = advance({ ...r, ply: r.ply + 1, score: r.score + pts, max: r.max + 10, last });
    if (next.over) finish(next);
    else setRun(next);
    setShown({ ...move, sign: pts === 10 ? 'right' : pts > LOW ? '?!' : 'wrong' });
  }

  function start(g: Classic) {
    gen.current++;
    setFailed(undefined);
    setSaveError('');
    setThinking(false);
    setShown(undefined);
    void loadWords(g.id, locale).then((w) => setNotes({ id: g.id, at: w.notes }), () => {}); // without them the game still goes on
    setRound((n) => n + 1);
    setRun(advance({ game: g, side: guessSide(g), ply: 0, score: 0, max: 0, over: false }));
  }

  if (loadError) return <main className={MAIN} role="alert">{t('masters.guess.loadFailed', { error: loadError })}</main>;

  if (!run)
    return (
      <main className={MAIN}>
        <PageHeader title={t('masters.guess.title')} lead={<>
          {t('masters.guess.lead')}
          <span className="mt-2 block"><Link className="link" href="/masters">{t('masters.guess.back')}</Link></span>
        </>} />
        {games ? <Picker games={games} onPick={start} /> : <p className="text-ink-soft">{t('masters.guess.loading')}</p>}
      </main>
    );

  const { game, side } = run;
  const guesses = run.max / 10;
  const scoreText = t('masters.guess.score', { score: run.score, max: run.max, count: guesses });
  const last = run.last;
  const note = last && notes?.id === game.id ? notes.at[last.ply + 1] : undefined;
  const masterName = surname(side === 'w' ? game.white : game.black);
  const yourTurn = !run.over && !thinking;
  const leave = () => { gen.current++; setShown(undefined); setRun(undefined); };

  return (
    <main className={MAIN}>
      {/* focus lands on the title when a game starts; PageHeader's h1 takes no ref, so its text does */}
      <PageHeader title={<span ref={heading} tabIndex={-1} className="outline-none">{title(game)}</span>} lead={<>{place(t, game)}, {game.year}. {youPlay(t, side, masterName)}</>} />
      {/* Stop keeps what is scored so far, as Finish does; a finished game brings the page back */}
      {!run.over && <SoloBar onStop={() => (run.max ? finish(run) : leave())} />}
      <section ref={stage} tabIndex={-1} aria-label={t('masters.guess.game')} className={`${BOARD_COLS} outline-none`}>
        <div>
          <Board
            key={round}
            fen={(shown ?? pos!).fen}
            orientation={side === 'w' ? 'white' : 'black'}
            interactive={yourTurn && !shown}
            lastMove={(shown ?? pos!).last}
            mark={markOn(shown?.last, shown?.sign)}
            announce={false}
            onMove={(from, to, promotion) => { const san = toSan(pos!.fen, from + to + (promotion ?? '')); if (san) void guess(san); }}
          />
          <p className="sr-only" data-testid="guess-position">{describePosition(pos!.fen, t)}</p>
        </div>
        <div className="min-w-0 space-y-5">
          {!run.over && <p className="solo-off text-title font-semibold tabular-nums" data-testid="guess-score">{scoreText}</p>}
          <div aria-live="polite" className="space-y-3">
            {last && (
              <div className="space-y-2">
                <p className="tabular-nums">
                  <T k="masters.guess.feedback" vars={{ no: moveNo(last.ply), guess: last.guess, name: masterName, master: last.master }} components={{ n: bdi, b: (s) => <strong><bdi>{s}</bdi></strong> }} />{' '}
                  <strong className={`font-num ${last.pts <= LOW ? 'text-danger' : ''}`}><bdi>{last.pts} / 10</bdi></strong>
                </p>
                {note && <p className="text-ink-soft">{figurines(note)}</p>}
                {last.reply && !run.over && <p className="text-ink-soft tabular-nums"><T k="masters.guess.reply" vars={{ no: moveNo(last.ply + 1), move: last.reply }} components={{ m: bdi }} /></p>}
              </div>
            )}
            {thinking && <p className="text-ink-soft">{t('masters.guess.scoring')}</p>}
          </div>
          {failed && (
            <div role="alert" className="space-y-2">
              <p className="font-bold text-danger">{t('masters.guess.engineFailed')}</p>
              <Button onClick={() => void guess(failed)}>{t('masters.guess.tryAgain')}</Button>
            </div>
          )}
          {run.over && saveError && <LoadFailed message={saveError} retryLabel={t('masters.guess.tryAgain')} retry={() => save(run)} />}
          {run.over ? (
            <ResultBlock verdict={scoreText} verdictTestid="guess-result" actions={<>
              <Button variant="primary" onClick={() => start(game)}>{t('masters.guess.playAgain')}</Button>
              <Button variant="quiet" onClick={leave}>{t('masters.guess.another')}</Button>
            </>} />
          ) : (
            <>
              <p className="font-bold"><T k="masters.guess.question" vars={{ no: moveNo(run.ply), name: masterName }} components={{ n: bdi }} /></p>
              <MoveInput fen={pos!.fen} onMove={(san) => void guess(san)} disabled={!yourTurn} />
              <Button className="solo-off" onClick={() => finish(run)}>{t('masters.guess.finish')}</Button>
            </>
          )}
        </div>
      </section>
    </main>
  );
}

export default function GuessPage() {
  return <ResetOnHide><Guess /></ResetOnHide>;
}
