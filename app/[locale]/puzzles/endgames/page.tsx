'use client';

import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import ResetOnHide from '@/components/ResetOnHide';
import Board from '@/components/Board';
import { describePosition } from '@/lib/puzzles/describe';
import MoveInput from '@/components/play/MoveInput';
import { Button, ButtonLink, SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { askedFrom, isDue } from '@/lib/srs';
import { apply, lastMove, newGame, resultText, toSan, turn, type GameState, type Side } from '@/lib/play/game';
import { lineTokens } from '@/lib/puzzles/line';
import { moveWords } from '@/lib/speech/moves';
import { endgameType, type EndgameType } from '@/lib/analysis/motifs';
import { SYLLABUS, type EndgameKind, type Position } from '@/lib/endgames/syllabus';
import { attackMove, bestMove, deadDraw, judge, judgeReply, keeps, type Tb } from '@/lib/endgames/rules';
import { probe } from '@/lib/endgames/tablebase';
import {
  loadCards, loadKnown, markKnown, unmarkKnown, NEW_PER_DAY, nextPosition, queue, recordEndgame, stateOf, testOutcome, testPositions, yourEndings, yoursFirst,
  type Cards, type Yours,
} from '@/lib/endgames/progress';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { newPaused } from '@/lib/plan/tournament';
import { saveResult, sayAgain } from '@/lib/saving';
import { figurines, San } from '@/components/chess/San';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { T } from '@/components/i18n/T';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import SoloBar from '@/components/puzzle/SoloBar';
import { markOn, type Sign } from '@/components/review/MoveSign';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const KINDS: EndgameType[] = ['pawn', 'rook', 'minor', 'queen'];
const HOLD_MS = 1000; // your move stays on the board in its colour at least this long before the reply
const LOOK_MS = 4000; // the attacker's lookahead budget a move: past it, the plain ranking

type Drill = { p: Position; state: GameState; made: number; tb: Tb | null /* the position on the board, once it is your move */;
  sign?: Sign /* your move, while it is the last one */ };
type Why = 'mate' | 'convert' | 'drawn' | 'held' | 'dead' | 'rules' | 'limit' | 'slipWin' | 'slipDraw' | 'resigned';
const BETTER_MAX = 3; // moves named after a slip; with more, how many there were
type End = { pass: boolean; why: Why; better: string[] };
/** "I know this: test me": the chapter's test positions and each one's result so far. */
type Test = { type: EndgameKind; list: Position[]; results: boolean[] };

const sideOf = (p: Position) => p.fen.split(' ')[1] as Side;
/** "1. Ke3 Kd5", "2. Kd3 …": the moves numbered from the start, one full move per item. */
const movePairs = (fen: string, moves: string[]) => lineTokens(fen, moves.map((san) => ({ san })))
  .reduce<string[]>((out, m) => (/^\d/.test(m) || !out.length ? [...out, m] : [...out.slice(0, -1), `${out.at(-1)} ${m}`]), []);

function uciOf(fen: string, san: string): string | undefined {
  try { const m = new Chess(fen).move(san); return m.from + m.to + (m.promotion ?? ''); } catch { return undefined; }
}

const loadAll = () => Promise.all([loadCards(), yourEndings(), newPaused(Date.now()), loadKnown()]);

function EndgamesPage() {
  const t = useT();
  const fmt = useFormat();
  const [cards, setCards] = useState<Cards | null>(null);
  const [yours, setYours] = useState<Yours>({});
  const [known, setKnown] = useState<ReadonlySet<EndgameKind>>(new Set());
  const [test, setTest] = useState<Test | null>(null);
  const { level, loaded } = usePrefs();
  // strong level: the endings your games reach and score worst in come first
  const list = level === 'strong' ? yoursFirst(SYLLABUS, yours) : SYLLABUS;
  const [now, setNow] = useState(0);
  const [perDay, setPerDay] = useState(NEW_PER_DAY); // new positions a day; none just before and during a tournament
  const [loadError, setLoadError] = useState('');
  const [drill, setDrill] = useState<Drill | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [end, setEnd] = useState<End | null>(null);
  const [message, setMessage] = useState('');
  // the last move said, so the verdict that follows it in the same update is read together with it
  const said = useRef('');
  const say = (m: string) => { said.current = m; setMessage(m); };
  const gen = useRef(0); // bumped on start, back and unmount: late tablebase answers are dropped
  const retry = useRef<(() => void) | null>(null);
  const look = useRef<AbortController | null>(null); // the attacker's lookahead in flight: aborted on leaving
  const lookahead = useRef(true); // off for the rest of a drill after one failure (timeout, 429), so the main probe isn't starved
  /** Start, give up, back, unmount: late answers are dropped and the lookahead's request is cancelled. */
  const leave = () => { gen.current++; look.current?.abort(); };
  const heading = useRef<HTMLHeadingElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const focusOn = useRef<'drill' | 'list' | null>(null);
  const [fromDue, setFromDue] = useState(false); // opened from the review queue (/due): its result links back there

  const inDrill = drill !== null;
  useEffect(() => {
    if (focusOn.current === 'drill') heading.current?.focus({ preventScroll: true });
    if (focusOn.current === 'list') listRef.current?.focus({ preventScroll: true });
    focusOn.current = null;
  }, [inDrill]);

  /** Runs a tablebase step; on failure says why and keeps it for "Try again". Nothing is recorded then. */
  async function step(run: () => Promise<void>) {
    const mine = gen.current;
    setBusy(true);
    setError('');
    try {
      await run();
      if (mine === gen.current) retry.current = null;
    } catch {
      if (mine !== gen.current) return;
      retry.current = () => void step(run);
      setError(t(navigator.onLine ? 'puzzles.endgames.noAnswer' : 'puzzles.endgames.offline'));
    } finally {
      if (mine === gen.current) setBusy(false);
    }
  }

  const ask = (d: Drill) => step(async () => {
    const mine = gen.current;
    const tb = await probe(d.state.fen);
    if (mine === gen.current) setDrill({ ...d, tb });
  });

  /** Why it ended; a draw says which one, stalemate or a repetition (293). */
  const whyText = (d: Drill, e: End) => {
    const drew = d.state.status === 'stalemate' || d.state.status === 'draw' ? resultText(d.state, sideOf(d.p), t) : '';
    return drew && (e.why === 'drawn' || e.why === 'rules') ? drew : `${drew} ${t(`puzzles.endgames.why.${e.why}`, { limit: d.p.limit })}`.trim();
  };

  function finish(d: Drill, e: End) {
    setEnd(e);
    const ended = t('puzzles.endgames.ended', { verdict: t(e.pass ? 'puzzles.endgames.passed' : 'puzzles.endgames.failed'), why: whyText(d, e) });
    setMessage(`${said.current ? `${said.current} ` : ''}${ended}`);
    said.current = '';
    // a test isn't practice: no card; passing the whole test marks the chapter known
    if (test) {
      const results = [...test.results, e.pass];
      setTest({ ...test, results });
      if (testOutcome(results, test.list.length) === 'passed')
        saveResult(markKnown(test.type)).then(() => setKnown((k) => new Set(k).add(test.type)), () => {});
      return;
    }
    // the card's review time is "now" for the list, so no clock is read here
    // <SaveFailed> says it when one of these is not stored
    saveResult(recordEndgame(d.p.id, e.pass)).then((card) => { setCards((c) => ({ ...c, [d.p.id]: card })); setNow(card.last_review ?? card.due); },
      () => {});
  }

  const reply = (d: Drill) => step(async () => {
    const mine = gen.current;
    const held = new Promise((r) => setTimeout(r, d.sign ? HOLD_MS : 0));
    const tb = await probe(d.state.fen);
    // it looks one move further for the most testing reply, attacking a draw or defending a win (a few cached requests)
    let best = bestMove(tb, d.p.goal);
    if (lookahead.current) {
      const ctl = (look.current = new AbortController());
      const budget = setTimeout(() => ctl.abort(), LOOK_MS);
      try {
        best = await attackMove(tb, d.state.fen, (f, signal) => probe(f, signal).catch((e) => {
          if (mine === gen.current) lookahead.current = false; // a timeout or refusal, not a leave
          throw e;
        }), ctl.signal, d.p.goal);
      } finally {
        clearTimeout(budget);
      }
    }
    const san = best && toSan(d.state.fen, best.uci);
    if (!best || !san) throw new Error('no tablebase move');
    await held;
    if (mine !== gen.current) return;
    const next: Drill = { ...d, state: apply(d.state, san), tb: null, sign: undefined };
    setDrill(next);
    say(t('puzzles.endgames.theyPlayed', { move: moveWords(san, t) }));
    const v = judgeReply(d.p.goal, next.state.status);
    if (v !== 'play') return finish(next, { pass: v === 'held', why: v === 'held' ? 'drawn' : 'rules', better: [] });
    // a trade into rook against rook and the like: nothing left to hold, so no more tablebase questions
    if (d.p.goal === 'draw' && deadDraw(next.state.fen, sideOf(d.p), best.category)) return finish(next, { pass: true, why: 'dead', better: [] });
    const mineTb = await probe(next.state.fen);
    if (mine === gen.current) setDrill({ ...next, tb: mineTb });
  });

  function play(d: Drill, san: string) {
    const uci = d.tb && uciOf(d.state.fen, san);
    const m = uci && d.tb!.moves.find((x) => x.uci === uci);
    if (!m) return;
    const state = apply(d.state, san);
    const made = d.made + 1;
    const v = judge(d.p.goal, d.p.limit, sideOf(d.p), state.fen, state.status, m.category, made);
    const slip = !keeps(d.p.goal, m.category);
    // a good move that only came too late (the move limit, the fifty moves) stays yellow
    const next: Drill = { ...d, state, made, tb: null, sign: slip ? 'wrong' : v === 'failed' ? undefined : 'right' };
    setDrill(next);
    say(t('puzzles.endgames.youPlayed', { move: moveWords(san, t) }));
    if (v === 'play') return void reply(next);
    const over = state.status !== 'playing';
    const why: Why = v === 'won' ? (state.status === 'checkmate' ? 'mate' : 'convert')
      : v === 'held' ? (over ? 'drawn' : deadDraw(state.fen, sideOf(d.p), m.category) ? 'dead' : 'held')
      : slip ? (d.p.goal === 'win' ? 'slipWin' : 'slipDraw') : over ? 'rules' : 'limit';
    finish(next, { pass: v !== 'failed', why, better: slip ? d.tb!.moves.filter((x) => keeps(d.p.goal, x.category)).map((x) => x.san) : [] });
  }

  function start(p: Position) {
    leave();
    lookahead.current = true;
    retry.current = null;
    const d: Drill = { p, state: newGame(p.fen), made: 0, tb: null };
    if (!drill) focusOn.current = 'drill';
    else heading.current?.focus({ preventScroll: true });
    setEnd(null);
    setError('');
    setDrill(d);
    setMessage(taskText(p));
    void ask(d);
  }

  function startTest(type: EndgameKind) {
    const l = testPositions(SYLLABUS.filter((p) => p.type === type));
    setTest({ type, list: l, results: [] });
    start(l[0]);
  }

  function giveUp() {
    if (!drill || end) return;
    leave();
    setBusy(false);
    setError('');
    finish(drill, { pass: false, why: 'resigned', better: [] });
  }

  function back() {
    leave();
    retry.current = null;
    focusOn.current = 'list';
    setTest(null);
    setDrill(null);
    setEnd(null);
    // the drill's last words ("Your move: ... Passed ...") stay with the drill, not read again over the list
    said.current = '';
    setMessage('');
    setBusy(false);
    setError('');
  }

  const taskText = (p: Position) => t(`puzzles.endgames.task.${sideOf(p)}.${p.goal}`);
  /** After a position: the next one due, else the next in the syllabus. */
  // just before and during a tournament (perDay 0) only a position already played, or none: no new card then
  const nextAfter = (p: Position) => (cards ? nextPosition(cards, now, p, perDay, list, known) : undefined);
  const typeName = (p: Position) => t(`puzzles.endgames.type.${p.type}`);

  // below start(), which it calls once the cards are in
  useEffect(() => {
    let alive = true;
    const q = new URLSearchParams(window.location.search);
    loadAll().then(([c, y, quiet, k]) => {
      if (!alive) return;
      setCards(c);
      setYours(y);
      setKnown(k);
      setPerDay(quiet ? 0 : NEW_PER_DAY);
      setNow(Date.now());
      // ?id= from the review queue (/due) opens that position
      const p = SYLLABUS.find((x) => x.id === q.get('id'));
      if (p) { setFromDue(q.get('from') === 'due'); start(p); }
    }, (e) => alive && setLoadError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => {
      alive = false;
      leave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- start() reads the latest state when called
  }, [t]);

  let body;
  if (loadError) body = <p role="alert">{loadError}</p>;
  else if (!cards || !loaded) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (!drill) {
    const next = queue(cards, now, list, perDay, known);
    const due = next.filter((p) => cards[p.id]);
    const fresh = next.find((p) => !cards[p.id]);
    // a chapter marked known (tested out) counts as learned, every position of it
    const count = (list: Position[], s: 'due' | 'learned') =>
      list.filter((p) => stateOf(cards[p.id], now) === s || (s === 'learned' && known.has(p.type) && stateOf(cards[p.id], now) !== 'due')).length;
    const learned = count(SYLLABUS, 'learned');
    /** A position's row: its number in its chapter, the idea once played, its state, and Start. */
    // the top rows name the position and lead with what to play now: one primary Start, on the next position
    const row = (p: Position, testId: string, named = false) => {
      const c = cards[p.id], s = stateOf(c, now);
      const title = t('puzzles.endgames.numbered', { n: SYLLABUS.filter((x) => x.type === p.type).indexOf(p) + 1, task: taskText(p) });
      return (
        // the row is the action (its title a button stretched over it); only the next position keeps a filled Start
        <li key={p.id} data-testid={testId} className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-3 transition-colors duration-150 hover:bg-surface-2 focus-within:bg-surface-2">
          <div className="min-w-0">
            {named && <p className="font-semibold">{typeName(p)}</p>}
            <button type="button" className="text-start font-medium after:absolute after:inset-0 after:content-['']" onClick={() => start(p)}>
              <span className="sr-only">{t('puzzles.start')} {typeName(p)}, </span>{title}
            </button>
            {/* many ideas give the solution away: shown once the position has been played */}
            {c && <p className="mt-0.5 text-ink-soft">{t(`puzzles.endgames.idea.${p.idea}`)}</p>}
            <p className={`mt-1 text-sm ${s === 'due' ? 'font-semibold text-accent' : 'text-ink-soft'}`}>
              {c && !isDue(c, now) ? t(`puzzles.endgames.state.${s}`, { when: fmt.fromNow(askedFrom(c, now), now) }) : t(`puzzles.endgames.state.${s}`)}
            </p>
          </div>
          {named && p === next[0] && (
            <Button variant="primary" className="relative z-10" tabIndex={-1} aria-hidden="true" onClick={() => start(p)}>{t('puzzles.start')}</Button>
          )}
        </li>
      );
    };
    const LIST = 'divide-y divide-rule-soft border-y-[1.5px] border-ink';
    body = (
      <div ref={listRef} tabIndex={-1} className="space-y-10 outline-none">
        <div className="space-y-6">
          {/* "Today" is the queue the puzzle hub counts as ready (lib/puzzles/ready.ts), so the two pages agree */}
          <div>
            <p data-testid="endgames-summary">
              <T k="puzzles.endgames.line" vars={{ today: next.length, due: count(SYLLABUS, 'due'), learned, total: SYLLABUS.length }}
                components={{ n: (x) => <span className="font-num text-[1.375rem] font-bold">{x}</span> }} />
            </p>
            {next.length === 0 && <p className="mt-3 text-ink-soft">{t('puzzles.endgames.nothingDue')}</p>}
          </div>
          {/* what to play now first: everything due, then the next new position */}
          {due.length > 0 && (
            <section aria-labelledby="eg-due">
              <SectionHead id="eg-due">{t('puzzles.endgames.state.due')}</SectionHead>
              <ul role="list" className={`mt-2 ${LIST}`}>{due.map((p) => row(p, `endgame-due-${p.id}`, true))}</ul>
            </section>
          )}
          {fresh && (
            <section aria-labelledby="eg-new">
              <SectionHead id="eg-new">{t('puzzles.endgames.nextPosition')}</SectionHead>
              <ul role="list" className={`mt-2 ${LIST}`}>{row(fresh, `endgame-next-${fresh.id}`, true)}</ul>
            </section>
          )}
        </div>
        {(level === 'strong' ? [...new Set(list.map((p) => endgameType(p.fen)))] : KINDS).map((k) => {
          const ofKind = list.filter((p) => endgameType(p.fen) === k);
          const mine = yours[k];
          const types = [...new Set(ofKind.map((p) => p.type))];
          return (
            <section key={k} aria-labelledby={`eg-${k}`}>
              <SectionHead id={`eg-${k}`}>{t(`puzzles.endgames.kind.${k}`)}</SectionHead>
              {mine && mine.games > 0 && (
                <p className="mt-1 text-ink-soft" data-testid={`endgames-yours-${k}`}>
                  {t('puzzles.endgames.yours', { n: mine.games, score: fmt.percent(mine.points / mine.games) })}
                </p>
              )}
              <div className="mt-3">
                {types.map((ty) => {
                  const rows = ofKind.filter((p) => p.type === ty);
                  const name = t(`puzzles.endgames.type.${ty}`);
                  // test out, or once known bring its new positions back: on the chapter's line, folded or not
                  const action = known.has(ty)
                    ? { label: t('puzzles.endgames.unknown'), run: () => { sayAgain(); void saveResult(unmarkKnown(ty)).then(() => setKnown((k) => { const n = new Set(k); n.delete(ty); return n; }), () => {}); } }
                    : { label: t('puzzles.endgames.testMe'), run: () => startTest(ty) };
                  // chapters fold; the one holding the next position (due, else new) starts open
                  return (
                    <div key={ty} className="relative border-b border-rule">
                      {/* first in the DOM, so Tab reaches it before the chapter's rows; drawn on the chapter's line */}
                      <Button variant="quiet" className="absolute end-0 top-0 z-10 text-sm max-[20rem]:static" data-testid={`endgame-test-${ty}`} onClick={action.run}>
                        {action.label}<span className="sr-only"> {name}</span>
                      </Button>
                      <details open={next[0]?.type === ty} data-testid={`endgame-chapter-${ty}`}>
                        <summary className="min-h-11 cursor-pointer content-center py-2">
                          {/* the room the action takes over this line (it sits outside the summary, so it doesn't fold it) */}
                          <span aria-hidden="true" className="invisible float-end ms-5 text-sm font-medium">{action.label}</span>
                          <span className="font-semibold">{name}</span>
                          <span className="ms-3 inline-block text-sm text-ink-soft">
                            {t('puzzles.endgames.chapterLearned', { learned: count(rows, 'learned'), total: rows.length })}
                            {count(rows, 'due') > 0 && <> · {t('puzzles.due', { count: count(rows, 'due') })}</>}
                            {known.has(ty) && <> · <span data-testid={`endgame-known-${ty}`}>{t('puzzles.endgames.known')}</span></>}
                          </span>
                        </summary>
                        <ul role="list" className="mb-3 divide-y divide-rule border-t border-rule">{rows.map((p) => row(p, `endgame-${p.id}`))}</ul>
                      </details>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    );
  } else {
    const { p, state: s } = drill;
    const after = end && !test ? nextAfter(p) : undefined;
    const outcome = test && testOutcome(test.results, test.list.length);
    const testNext = end && outcome === 'going' ? test!.list[test!.results.length] : undefined;
    const you = sideOf(p);
    const mine = !end && !busy && !!drill.tb && turn(s) === you;
    const last = lastMove(s);
    body = (
      <><SoloBar onStop={fromDue ? undefined : back} />
      <section aria-labelledby="eg-drill" className={BOARD_COLS}>
        <div className="min-w-0">
          <Board fen={s.fen} orientation={you === 'w' ? 'white' : 'black'} interactive={mine} announce={false}
            lastMove={last} mark={markOn(last, drill.sign)}
            onMove={(from, to, promotion) => { const san = toSan(s.fen, from + to + (promotion ?? '')); if (san && mine) play(drill, san); }} />
          <p className="sr-only" data-testid="endgame-position">{describePosition(s.fen, t)}</p>
        </div>
        <div className="min-w-0 space-y-5">
          {/* phones: the task, where it stands and its actions in one band under the board, then the move box, so a
              move needs no scroll (the rated-puzzle layout) */}
          <div data-testid="endgame-band" className="space-y-3">
            <div>
              <h2 id="eg-drill" ref={heading} tabIndex={-1} className="text-title font-semibold outline-none">{typeName(p)}</h2>
              <p className="font-medium" data-testid="endgame-task">{taskText(p)}</p>
              {test && <p className="text-ink-soft tabular-nums" data-testid="endgame-test">{t('puzzles.endgames.testOf', { n: test.list.indexOf(p) + 1, total: test.list.length })}</p>}
            </div>
            {end ? (
              <ResultBlock verdict={t(end.pass ? 'puzzles.endgames.passed' : 'puzzles.endgames.failed')} verdictTestid="endgame-result" tone={end.pass ? 'text-accent' : ''} actions={<>
                {testNext ? <Button variant="primary" onClick={() => start(testNext)}>{t('puzzles.endgames.testNext')}</Button>
                  : test ? <Button variant="primary" onClick={back}>{t('puzzles.endgames.toSyllabus')}</Button>
                  : fromDue ? <ButtonLink variant="primary" href="/due">{t('due.back')}</ButtonLink>
                  : after ? <Button variant="primary" onClick={() => start(after)}>{t('puzzles.endgames.nextPosition')}</Button>
                  : null}
                {!test && <Button onClick={() => start(p)}>{t('puzzles.endgames.again')}</Button>}
                {(!test || testNext) && <Button variant="quiet" onClick={back}>{t('puzzles.endgames.back')}</Button>}
              </>}>
                <p className="text-ink-soft">{whyText(drill, end)}</p>
                {end.better.length > 0 && <p className="text-ink-soft">{figurines(t(end.better.length > BETTER_MAX ? 'puzzles.endgames.betterMore' : 'puzzles.endgames.better', { count: end.better.length, moves: end.better.slice(0, BETTER_MAX).join(', ') }))}</p>}
                {outcome && outcome !== 'going' && <p data-testid="endgame-test-result" className={`font-semibold ${outcome === 'passed' ? '' : 'text-danger'}`}>{t(outcome === 'passed' ? 'puzzles.endgames.testPassed' : 'puzzles.endgames.testFailed')}</p>}
                {!test && !fromDue && !after && <p className="text-ink-soft">{t('puzzles.endgames.nothingDue')}</p>}
              </ResultBlock>
            ) : (
              // one line, never wrapped: a second line while the tablebase thinks would push the move box down
              <p className="flex gap-x-3 whitespace-nowrap tabular-nums text-ink-soft">
                <span data-testid="endgame-progress">{t('puzzles.endgames.progress', { made: drill.made, limit: p.limit })}</span>
                {busy && <span className="min-w-0 truncate">{t('puzzles.endgames.asking')}</span>}
              </p>
            )}
            {error && (
              <div role="alert" className="space-y-2">
                <p className="font-bold text-danger">{error}</p>
                <Button onClick={() => retry.current?.()}>{t('puzzles.tryAgain')}</Button>
              </div>
            )}
            {!end && (
              <div className="flex flex-wrap gap-3">
                <Button onClick={giveUp}>{t('puzzles.endgames.giveUp')}</Button>
                {!test && <Button onClick={() => start(p)}>{t('puzzles.endgames.again')}</Button>}
              </div>
            )}
          </div>
          {/* once it ends the move box goes: nothing left to play */}
          {!end && <MoveInput key={p.id} fen={s.fen} onMove={(san) => mine && play(drill, san)} disabled={!mine} />}
          <p className="solo-off text-ink-soft">{t(`puzzles.endgames.rules.${p.goal}`, { limit: p.limit })}</p>
          <ol aria-label={t('play.movesLabel')} className="solo-off flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
            {movePairs(p.fen, s.moves).map((m, i) => <li key={i}><San>{m}</San></li>)}
          </ol>
          <details className="solo-off border-y border-rule py-2">
            <summary className="min-h-11 cursor-pointer content-center font-medium">{t('puzzles.endgames.ideaLabel')}</summary>
            <p className="mt-2">{t(`puzzles.endgames.idea.${p.idea}`)}</p>
          </details>
          {/* out of the band while playing: two actions fit one row on a phone, three don't; after the end it is the result's way back */}
          {!end && <Button className="solo-off" onClick={back}>{t('puzzles.endgames.back')}</Button>}
          {/* the tablebase defends your wins and attacks your draws */}
          <p className="solo-off note text-sm text-ink-soft">{t(p.goal === 'draw' ? 'puzzles.endgames.creditDraw' : 'puzzles.endgames.credit')}</p>
        </div>
      </section></>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      {/* in a drill, the rated puzzles' small headline on phones, so the move box stays on the first screen */}
      <DrillHeader title={t('puzzles.endgames.title')} lead={drill ? undefined : t('puzzles.endgames.intro')} />
      <p role="status" className="sr-only" data-testid="endgame-say">{message}</p>
      {body}
    </main>
  );
}

export default function EndgamesRoute() {
  return <ResetOnHide><EndgamesPage /></ResetOnHide>;
}
