'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import Board from '@/components/Board';
import { describePosition } from '@/lib/puzzles/describe';
import { createSession } from '@/lib/puzzles/session';
import { refuteLine, soundMove, topMoves } from '@/lib/puzzles/refute';
import { asQueen } from '@/lib/play/game';
import { lineMoves, offLine, sameMove, tryMove } from '@/lib/puzzles/line';
import { themeAbout, themeLabel } from '@/lib/puzzles/themes';
import { whyWrong } from '@/lib/puzzles/why';
import { buttonClass } from '@/components/ui';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { localSan, sanFromLocal } from '@/lib/play/notation';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { getCalc, getCands, setCalc, setCands as saveCands } from '@/lib/settings';
import { judgeCandidates, MAX_CANDS, MIN_CANDS, uciOf, type Judged } from '@/lib/puzzles/candidates';
import { keyIs } from '@/lib/keys';
import { sendMove } from '@/lib/moveEvent';
import { LiveBoard, setSolo, soloOn, useSolo } from '@/lib/solo';
import { figurines, San } from '@/components/chess/San';
import { splitPieces } from '@/lib/figurine';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { saveFailure } from '@/lib/saving';
import { PanelArt } from '@/components/comic/Panel';
import { badEnding, newEnding, type Panel } from '@/lib/comic/story';

type Props = {
  id: string;
  start: { before?: string; fen: string; opening?: string; solution: string[] };
  themes?: string[];
  game?: string;
  /** `partial`: failed after finding at least the first move of a longer line. `depth` of `of`: your moves found before
   * the first error, of your moves in the line (not in fast runs). */
  onDone: (result: { solved: boolean; timeMs: number; partial?: boolean; calc?: boolean; depth?: number; of?: number;
    /** the move that ended it, solved: what its panel shows */
    art?: { fen: string; uci: string };
    cands?: number; bestListed?: boolean; missedKinds?: string[] /* candidates listed first; reported once the engine has looked */ }) => void;
  onNext?: () => void;
  /** The next button's words where the next thing is not a puzzle (a lesson step). */
  nextText?: string;
  /** Called once, when the answer is on the screen (asked for, or a miss that shows it) or the tries have run out. `passed`: the next
   * position comes without the answer (the moveOn setting). Homework records a shown one as shown, never solved. */
  onShown?: (passed?: boolean) => void;
  /** Run modes: no refutation, no result panel; a miss shows the expected move as an arrow. */
  fast?: boolean;
  /** With `fast`: focus the move box when the puzzle becomes playable. */
  autoFocus?: boolean;
  children?: ReactNode; // shown under the options, beside the board on wide screens
  /** Shown in the result band once the puzzle is solved, or its solution shown (mistake cards: the engine line and the game move). */
  review?: ReactNode;
  /** Any of your moves: whether a move other than the solution's (`best`, in `fen`) is as good (the puzzle then ends
   * solved); undefined (engine down) counts as no. */
  alternative?: (uci: string, fen: string, best: string) => Promise<boolean | 'stronger' | undefined>;
  /** Candidates first: the engine's verdict on the list, which can come after onDone (the attempt is saved by then). */
  onJudged?: (puzzleId: string, j: { bestListed: boolean; missedKinds: string[] }) => void;
  /** A repertoire drill: asks for your move, shows it at once on a miss, no calculation options, "Next line". Whose move
   * it is: your file's, your own from your games, or (`fix`) a better one than yours. */
  kind?: 'file' | 'own' | 'fix';
  /** What is asked, right above the status and the move box on every screen (a repertoire line: the moves so far). */
  ask?: ReactNode;
  /** Once the puzzle is over, shown in place of its actions and keys (critical moments: the shared DrillResult, which
   * has its own Next and keys); `resultView` is the position it is stepping through, shown on the board meanwhile. */
  result?: (solved: boolean) => ReactNode;
  resultView?: { fen: string; last?: [string, string] };
  /** The status when `alternative` accepted another move (default: the engine preferred `best`). */
  alsoText?: (best: string) => string;
  /** A coach's move tree (homework), in place of `alternative`. `branch`: where your move off the line leads after
   * `played` (UCI from `start.fen`): another line to follow from here, your move first (`alsoText` says so), or a refuted
   * try, with the coach's refutation and what to say. `note`: the coach's comments on the last `n` moves of `played`. */
  tree?: {
    branch: (uci: string, played: string[]) => { line: string[] } | { refuted: string[]; say: string } | undefined;
    note: (played: string[], n: number) => ReactNode;
  };
  /** The solve clock starts at the first press or key on the puzzle, not at mount (a board shown on a page you may only read). */
  clockOnTouch?: boolean;
  /** D12, the home session: shown beside the board above the status (above the board on phones). */
  lead?: ReactNode;
  /** Under the board's caption, as wide as the board. */
  under?: ReactNode;
  /** The options (calculation, candidates, the key list) fold under one line, so the board and the question stand alone. */
  plain?: boolean;
  /** One more option for the next puzzle, folded with the others. */
  option?: ReactNode;
  /** Missed, it is kept and asked again (lib/puzzles/missed.ts): said under the verdict. */
  comesBack?: boolean;
  /** The status when a retry ("Try again", "Take it back") is solved, in place of "Solved.": the home session says what it is worth. */
  retryText?: string;
  /** A lesson's first guided position (components/learn/Lesson.tsx): this square is ringed while the puzzle is played. */
  mark?: string;
};

const STEP_MS = 600;
// Lichess puzzle tags that describe length, evaluation, phase or source, not the idea: kept off the motif line
const NOT_MOTIF = new Set(['short', 'long', 'veryLong', 'oneMove', 'crushing', 'advantage', 'equality', 'opening', 'middlegame', 'endgame', 'master', 'masterVsMaster', 'superGM', 'mix']);
const TRIES = 3; // wrong tries on one puzzle before the solution shows (or, with the moveOn setting, the next puzzle)
const MOVE_ON_MS = 2500; // long enough to read the refutation
const squares = (uci: string): [string, string] => [uci.slice(0, 2), uci.slice(2, 4)];
const parseUci = (u: string) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

// A key press for the page, not for a text field (n and f are letters you may be typing).
const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && e.target.matches('input, textarea, select, [contenteditable]');

type Played = { san: string; reply: string; replySan: string; mid: string /* the position before the reply */ };
type Solution = { steps: { fen: string; san: string; last: [string, string] }[]; at: number };

/** `retry`: a second try at the same puzzle, which reports nothing: the first try is the result. `misses`: wrong tries so far. */
function Inner({ id, start, themes, game, onDone, onJudged, onNext, nextText, onShown, fast, autoFocus, children, review, alternative, kind, ask, result, resultView, alsoText, tree, clockOnTouch, lead, under, plain: asked, option, comesBack, retryText, mark, retry, onRetry, calc, onCalc, listFirst, onListFirst, misses, onMiss }:
  Props & { retry: boolean; onRetry: () => void; calc: boolean; onCalc: (on: boolean) => void; listFirst: boolean; onListFirst: (on: boolean) => void;
    misses: number; onMiss: () => void }) {
  const t = useT();
  const locale = useLocale();
  const { moveOn, level, animation } = usePrefs();
  const novice = level === 'new' && !fast; // just starting: how to move, in words, and the options folded away
  const plain = asked || novice;
  const solo = useSolo();
  const color = start.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const played = (san: string) => t(color === 'white' ? 'puzzles.board.playedBlack' : 'puzzles.board.playedWhite', { san });
  // what a screen reader hears: the moves in the page language's piece letters, as the board text says them (Фd4);
  // the printed line keeps its figurines, which paint over the English letter
  const letters = t('puzzles.describe.letters').split(' ');
  const spoken = (text: string) => splitPieces(text).map((x, i) => (i % 3 === 1 ? letters['KQRBN'.indexOf(x)] ?? x : x)).join('');
  const voiced = (text: string) => locale === 'en' ? figurines(text) : <><span aria-hidden="true">{figurines(text)}</span><span className="sr-only">{spoken(text)}</span></>;
  const rep = !!kind;
  const yourTurn = rep ? t('puzzles.rep.turn') : t(color === 'white' ? 'puzzles.board.turnWhite' : 'puzzles.board.turnBlack');
  const motifs = themes?.filter((x) => !NOT_MOTIF.has(x)) ?? [];
  // the line being played (the solution, or a line of the coach's tree taken off it), `path` the moves so far from
  // start.fen, `total` the line's length from there
  const [drawn, setDrawn] = useState<Panel>(); // the result as a comic panel (shown where the comic look is on)
  const [cur] = useState(() => ({ s: createSession(start.fen, start.solution), path: [] as string[], total: start.solution.length }));
  const [noted, setNoted] = useState<{ played: string[]; n: number }>(); // the moves whose coach's comments show
  const [phase, setPhase] = useState<'intro' | 'play' | 'check' | 'over'>(start.opening ? 'intro' : 'play');
  const [fen, setFen] = useState(start.before ?? start.fen);
  const [outcome, setOutcome] = useState<'solved' | 'failed'>();
  const [lastMove, setLastMove] = useState<[string, string]>();
  const [boardKey, setBoardKey] = useState(0);
  const [status, setStatus] = useState(''); // set after mount: a live region that mounts with text is often not read
  const illegal = useRef(''); // the last "not a legal move": an empty Enter takes it away
  const [sol, setSol] = useState<Solution>(); // the solution, stepped through from the start position
  const [stepSay, setStepSay] = useState(''); // the step just shown: read out, not printed (the line beside ‹ › prints it)
  const [text, setText] = useState('');
  const [arrow, setArrow] = useState<{ from: string; to: string }>();
  const [flipped, setFlipped] = useState(false);
  const [backs, setBacks] = useState(0); // "Take it back"s
  // calculation mode: the board stays on the start position until the puzzle is over; `line` is what was played
  const [line, setLine] = useState<string[]>([]);
  // candidates first: the moves listed before the line, then how they compare with the engine (null: it could not say)
  const [cands, setCands] = useState<{ uci: string; san: string }[]>([]);
  const [listed, setListed] = useState(false);
  const [candText, setCandText] = useState('');
  const [candSay, setCandSay] = useState('');
  const [judged, setJudged] = useState<Judged | null>();
  const judging = useRef<Promise<Judged | undefined>>(undefined);
  const candInput = useRef<HTMLInputElement>(null);

  const t0 = useRef(0);
  const touched = useRef(!clockOnTouch);
  const touch = () => { if (!touched.current) { touched.current = true; t0.current = performance.now(); } };
  const doneRef = useRef(false);
  const toldShown = useRef(false);
  const offCredit = useRef<number>(undefined); // set when a move off the stored line ended it (lib/puzzles/line offLine)
  const alive = useRef(true);
  const attempt = useRef(0); // bumped when the solution is shown or a move taken back: late refutations are ignored
  const openingLast = start.opening ? squares(start.opening) : undefined;
  const safeLast = useRef(openingLast); // the last move before your next one: where "Take it back" returns
  const boardWrap = useRef<HTMLDivElement>(null);
  const [underNote] = useState(() => saveFailure() !== null); // asked below the note that nothing is stored: the answer stays there too
  const fwdBtn = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const onDoneRef = useRef(onDone);
  const onJudgedRef = useRef(onJudged);
  useEffect(() => { onDoneRef.current = onDone; onJudgedRef.current = onJudged; });

  const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };
  const exhausted = !fast && misses >= TRIES;
  const listing = calc && listFirst && !fast && !retry && !listed && phase === 'play';

  const phaseNow = useRef(phase);
  useEffect(() => { phaseNow.current = phase; });
  // runs again when a left page comes back (its state is kept): the opening plays only if it hasn't, a finished puzzle stays finished
  useEffect(() => {
    alive.current = true;
    if (phaseNow.current === 'check') { // the engine's answer came while the page was away, or is late: the move is yours again
      attempt.current++;
      setFen(cur.s.fen());
      setLastMove(safeLast.current);
      setStatus(yourTurn);
      setPhase('play');
    } else if (phaseNow.current === 'intro') {
      later(() => {
        let san = '';
        try { san = new Chess(start.before ?? start.fen).move(parseUci(start.opening!)).san; } catch { /* no SAN */ }
        setFen(start.fen);
        setLastMove(squares(start.opening!));
        setStatus(`${san ? `${played(san)} ` : ''}${yourTurn}`);
        t0.current = performance.now();
        setPhase('play');
      }, STEP_MS);
    } else if (phaseNow.current === 'play') {
      t0.current = performance.now();
      later(() => setStatus((s) => s || yourTurn), 0);
    }
    const pending = timers.current;
    return () => {
      alive.current = false;
      pending.forEach(clearTimeout);
      pending.length = 0;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per mounted puzzle
  }, []);

  useEffect(() => {
    // a retry starts where "Try again" was; calculating, the move box is the only way to play, and after "Take it back"
    // you go on from it (not on touch screens, where focus would open the keyboard over the board you're studying)
    const keyboard = (calc || backs > 0) && typeof matchMedia === 'function' && matchMedia('(pointer: fine)').matches;
    if (((fast && autoFocus) || retry || keyboard) && phase === 'play') (listing ? candInput : input).current?.focus({ preventScroll: true }); // the page stays put: no jump to the box below the board
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the puzzle becomes playable
  }, [phase, calc, backs, listing]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || typing(e)) return;
      if (keyIs(e, 'f')) setFlipped((x) => !x);
      else if (!fast && keyIs(e, 'z')) setSolo(!soloOn());
      // the solution steps like a game review: left back, right on
      else if (sol && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) step(sol.at + (e.key === 'ArrowRight' ? 1 : -1));
      // Enter on a button or link is that control's own
      else if (!fast && !result && phase === 'over' && onNext && (keyIs(e, 'n') || (e.key === 'Enter' &&!(e.target as HTMLElement).closest?.('a, button')))) onNext();
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- step reads only sol and props fixed for this puzzle
  }, [fast, phase, onNext, sol]);

  const solving = sol !== undefined;
  useEffect(() => {
    // the result block takes focus as it comes up; the solution's step buttons take it from there (Show solution goes)
    if (!fast && phase === 'over' && solving) fwdBtn.current?.focus({ preventScroll: true });
  }, [fast, phase, solving]);
  // the home session's move box goes once the puzzle is over: on a phone, scrolled down to it, the board's top would sit under the sticky header
  // only when that top is hidden: with scroll-mt-16, 'nearest' would nudge a board in plain view (a streak's end)
  useEffect(() => {
    const el = boardWrap.current;
    const under = navBottom();
    if (plain && phase === 'over' && el && el.getBoundingClientRect().top < under) el.scrollIntoView({ block: 'nearest' });
  }, [plain, phase]);
  // a phone scrolled down to the last result: the next position starts with the whole board. The solution puts the board
  // at the top, so its words have room under it
  useEffect(() => {
    const under = navBottom();
    // a phone on its side keeps the board on the screen (sticky), wherever the words are: there its row is what has to come back
    const column = boardWrap.current?.closest('.board-side > *');
    const el = column && getComputedStyle(column).position === 'sticky' ? column.parentElement : boardWrap.current;
    if (el && ((solving && innerWidth < 1024) || el.getBoundingClientRect().top < under)) el.scrollIntoView({ block: 'start' });
  }, [solving]);

  function tellShown(passed?: boolean) {
    if (toldShown.current) return;
    toldShown.current = true;
    onShown?.(passed);
  }

  function finish(solved: boolean, art?: { fen: string; uci: string }) {
    if (art && !fast) setDrawn(newEnding(art.fen, art.uci));
    setPhase('over');
    setOutcome(solved ? 'solved' : 'failed');
    if (doneRef.current || retry) return;
    doneRef.current = true;
    const consumed = cur.path.length; // your moves and their replies
    const of = Math.ceil(cur.total / 2);
    const partial = !solved && consumed > 0;
    const r = { solved, timeMs: Math.round(performance.now() - t0.current), ...(solved && art && { art }), ...(partial && { partial }), ...(calc && !fast && { calc }), ...(!fast && { depth: solved ? (offCredit.current === undefined ? of : consumed / 2 + offCredit.current) : consumed / 2, of }) };
    if (!judging.current) return onDoneRef.current(r);
    // the result is saved now; the engine's verdict on the list follows when it's ready (usually already is),
    // reported for this puzzle even if the player has moved on
    onDoneRef.current({ ...r, cands: cands.length });
    const report = onJudgedRef.current;
    void judging.current.then((j) => j && report?.(id, { bestListed: j.bestListed, missedKinds: j.missedKinds }));
  }

  // Candidates: a move per entry; an empty entry with enough listed starts the line.
  function addCand() {
    const v = candText.trim();
    if (!v) {
      if (cands.length >= MIN_CANDS) startLine();
      else setCandSay(t('puzzles.cands.need', { min: MIN_CANDS }));
      return;
    }
    const m = tryMove(new Chess(start.fen), sanFromLocal(v, locale));
    if (!m) {
      const queen = asQueen(start.fen, sanFromLocal(v, locale));
      return setCandSay(queen ? t('play.whichPiece', { move: queen }) : t('puzzles.board.illegal', { move: v }));
    }
    if (cands.some((c) => c.uci === uciOf(m))) return setCandSay(t('puzzles.cands.twice', { san: m.san }));
    if (cands.length >= MAX_CANDS) return setCandSay(t('puzzles.cands.full', { max: MAX_CANDS }));
    setCandText('');
    setCands([...cands, { uci: uciOf(m), san: m.san }]);
    setCandSay(t('puzzles.cands.added', { san: m.san, n: cands.length + 1, max: MAX_CANDS }));
  }
  function removeCand(uci: string) {
    const c = cands.find((x) => x.uci === uci);
    setCands(cands.filter((x) => x.uci !== uci));
    if (c) setCandSay(t('puzzles.cands.removed', { san: c.san }));
    candInput.current?.focus({ preventScroll: true }); // the chip's button is gone
  }
  function startLine() {
    const ucis = cands.map((c) => c.uci);
    judging.current = topMoves(start.fen).then((lines) => (lines ? judgeCandidates(start.fen, ucis, lines) : undefined));
    void judging.current.then((j) => { if (alive.current) setJudged(j ?? null); });
    setListed(true);
    setStatus(`${t('puzzles.cands.started')} ${yourTurn}`);
  }

  /** One of your moves; what it led to when the line goes on. */
  function play(text: string, shown = text): Played | undefined {
    if (phase !== 'play') return;
    const input = text.trim();
    const before = cur.s.fen();
    const probe = new Chess(before);
    const move = tryMove(probe, input);
    if (!move) {
      const queen = asQueen(before, input);
      setStatus(illegal.current = queen ? t('play.whichPiece', { move: queen }) : t('puzzles.board.illegal', { move: shown.trim() })); // as typed: Sf3 on /de, not Nf3
      return;
    }
    sendMove();
    let left = cur.s.solutionLeft();
    let step = cur.s.play(input);
    if (step.kind === 'wrong' && fast) {
      const best = tryMove(new Chess(before), left[0]);
      setArrow(best && { from: best.from, to: best.to });
      setStatus(best ? t('puzzles.board.wrongWas', { san: best.san }) : t('puzzles.board.wrong'));
      finish(false);
      return;
    }
    const uci = move.from + move.to + (move.promotion ?? '');
    let also: string | undefined; // the line's move, when yours took another line of the coach's tree
    const branch = step.kind === 'wrong' ? tree?.branch(uci, cur.path) : undefined;
    if (branch && 'line' in branch) {
      also = tryMove(new Chess(before), left[0])?.san ?? left[0];
      cur.s = createSession(before, branch.line);
      cur.total = cur.path.length + branch.line.length;
      left = branch.line;
      step = cur.s.play(uci);
    } else if (branch) {
      miss(branch);
      return;
    }
    if (step.kind === 'wrong' && (alternative || rep)) {
      setPhase('check'); // no input while the engine weighs the move
      setStatus(t('puzzles.board.checking'));
      setFen(probe.fen());
      setLastMove([move.from, move.to]);
      const preferred = tryMove(new Chess(before), left[0])?.san ?? left[0];
      const token = attempt.current;
      (async () => {
        const ok = alternative ? await alternative(uci, before, left[0]) : false;
        // a repertoire move is one choice among sound ones: another sound move is no mistake, so nothing is recorded
        const sound = rep && kind !== 'fix' && !ok && await soundMove(before, uci, left[0]);
        if (!alive.current || token !== attempt.current) return;
        // good, with a stronger move there ('stronger'): like a sound repertoire move, no miss, and the search goes on
        const more = ok === 'stronger';
        const credit = more ? undefined : offLine(sound === undefined ? undefined : ok, left.length === start.solution.length);
        if (more || sound || credit === undefined) { // the engine could not say (offline, a cold start): that is no miss either
          setFen(before);
          setLastMove(safeLast.current);
          setStatus(t(more ? 'puzzles.board.stronger' : sound ? 'puzzles.rep.goodToo' : 'puzzles.board.cantCheck', { played: move.san }));
          setPhase('play');
          return;
        }
        if (credit === null) return miss();
        setStatus(credit && alsoText ? alsoText(preferred) : rep ? t('puzzles.rep.alsoFile', { best: preferred }) : t(credit ? 'puzzles.board.alsoGood' : 'puzzles.board.unchecked', { best: preferred }));
        offCredit.current = credit; // the line ended off the stored moves: only the moves found count towards depth
        finish(true, { fen: before, uci });
      })();
      return;
    }
    if (step.kind === 'wrong') {
      miss();
      return;
    }
    function miss(coach?: { refuted: string[]; say: string }) {
      if (rep) { // the file's move at once, as an arrow on the position: no refutation, no solution to step through
        const best = tryMove(new Chess(before), left[0]);
        setFen(before);
        setLastMove(safeLast.current);
        setArrow(best && { from: best.from, to: best.to });
        // W20: a move the file marks as refuted says so, with the file's refutation
        setStatus(coach ? coach.say : best ? t(kind === 'own' ? 'puzzles.rep.missOwn' : kind === 'fix' ? 'puzzles.rep.missFix' : 'puzzles.rep.miss', { played: move!.san, san: best.san }) : t('puzzles.board.wrong'));
        finish(false);
        onMiss();
        tellShown();
        return;
      }
      const last = misses + 1 >= TRIES;
      const goOn = last && moveOn && !!onNext;
      const tail = goOn ? ` ${t('puzzles.board.movingOn')}` : '';
      setFen(probe.fen());
      setLastMove([move!.from, move!.to]);
      setStatus(t('puzzles.board.wrong') + tail);
      finish(false);
      onMiss();
      if (last || result) tellShown(goOn); // a result of the caller's own names the move at once
      if (coach) { // the coach's refutation, played out on the board, and the comments on it, in place of the engine's reply
        const m = coach.refuted.map((u) => tryMove(probe, u)).filter((x) => !!x).at(-1);
        setFen(probe.fen());
        if (m) setLastMove([m.from, m.to]);
        setStatus(coach.say + tail);
        setNoted({ played: [...cur.path, uci, ...coach.refuted], n: coach.refuted.length + 1 });
      } else {
        const token = attempt.current;
        refuteLine(before, uci).then((replies) => {
          if (!alive.current || token !== attempt.current) return;
          const m = replies[0] ? tryMove(probe, replies[0]) : undefined;
          const why = m && whyWrong(before, uci, replies);
          // just starting: what their answer did, in words; the board shows it done
          const plainly = why?.k === 'takes' ? t(`puzzles.new.takes.${why.piece}`, { who: t(`puzzles.new.who.${m!.piece}`) }) : why?.k === 'mate' ? t('puzzles.new.mate') : why?.k === 'threat' ? t('puzzles.new.threat')
            : why && 'piece' in why ? t(`puzzles.why.loses.${why.piece}`) : why ? t('puzzles.why.mateNext') : t('puzzles.new.better');
          setDrawn(badEnding(before, uci, replies));
          if (m) {
            setFen(probe.fen());
            setLastMove([m.from, m.to]);
          }
          setStatus(novice ? `${t('puzzles.board.failed')} ${plainly}${tail}` : (m ? t('puzzles.board.failedAfter', { move: move!.san, reply: m.san }) : t('puzzles.board.failed'))
            + (why ? ` ${'piece' in why ? t(`puzzles.why.${why.k}.${why.piece}`) : t(`puzzles.why.${why.k}`)}` : '') + tail);
        });
      }
      // S7: after the last try, the solution (or, with the setting, the next puzzle) comes by itself
      if (goOn) later(() => onNext!(), MOVE_ON_MS);
      else if (last) later(() => showSolution(true), STEP_MS * 2);
    }
    setLine((l) => [...l, move.san]);
    setFen(cur.s.fen());
    const mid = probe.fen();
    const replyUci = step.kind === 'correct' ? step.reply : left.length === 2 ? left[1] : undefined;
    const reply = replyUci ? probe.move(parseUci(replyUci)) : undefined; // probe now holds the user's move
    const last: [string, string] = reply ? [reply.from, reply.to] : [move.from, move.to];
    setLastMove(last);
    safeLast.current = last;
    if (reply) setLine((l) => [...l, reply.san]);
    cur.path.push(uci, ...(replyUci ? [replyUci] : []));
    setNoted({ played: [...cur.path], n: replyUci ? 2 : 1 });
    const said = reply ? ` ${played(reply.san)}` : '';
    const right = also !== undefined && alsoText ? alsoText(also) : t('puzzles.board.correct');
    if (step.kind === 'correct') {
      setStatus(`${right}${said}`);
      return reply && { san: move.san, reply: replyUci!, replySan: reply.san, mid };
    }
    const alt = left.length === 1 && uci !== left[0];
    setStatus(`${(retry || backs > 0) && retryText ? retryText : also !== undefined && alsoText ? alsoText(also) : t(alt ? 'puzzles.board.solvedAlt' : 'puzzles.board.solved')}${said}`);
    finish(true, { fen: before, uci });
  }

  // A typed line, "Nf3 e5 Qa4": your moves in turn; a typed reply that isn't the real one stops the line there.
  function playLine(text: string, raw = text) {
    const moves = lineMoves(text), shown = lineMoves(raw); // the letters only change, so the two split alike
    for (let i = 0; i < moves.length; i += 2) {
      const r = play(moves[i], shown[i]);
      const typed = shown[i + 1];
      if (!r || typed === undefined) return;
      if (!sameMove(r.mid, moves[i + 1], r.reply)) return setStatus(t('puzzles.board.notReply', { move: r.san, reply: r.replySan, typed }));
    }
  }

  function onDrag(from: string, to: string, promotion?: string) {
    play(from + to + (promotion ?? ''));
  }

  // Back to the position before the wrong move (the reply before it stays); the result was already reported.
  function oneBack() {
    attempt.current++;
    setDrawn(undefined);
    setOutcome(undefined);
    setFen(cur.s.fen()); // a wrong move never entered the session
    setNoted(undefined);
    setLastMove(safeLast.current);
    setStatus(`${t('puzzles.board.backDone')} ${yourTurn}`);
    setPhase('play');
    setBacks((n) => n + 1);
  }

  const ply0 = Number(start.fen.split(' ')[5]) * 2 - (color === 'white' ? 1 : 0); // ply number of the first move to play
  // "1. e4", "1... e5", or just "e5" inside a line
  const numbered = (i: number, s: string, lead: boolean) => { const p = ply0 + i; return p % 2 ? `${(p + 1) / 2}. ${s}` : lead ? `${p / 2}... ${s}` : s; };

  function showSolution(auto = false) {
    attempt.current++;
    tellShown();
    setDrawn(newEnding(start.fen, start.solution[0]));
    const c = new Chess(start.fen);
    const steps = start.solution.map((u) => ({ san: c.move(parseUci(u)).san, fen: c.fen(), last: squares(u) }));
    setSol({ steps, at: 1 }); // its first move at once, not an empty line; ‹ goes back to the position
    setNoted({ played: start.solution.slice(0, 1), n: 1 });
    setBoardKey((k) => k + 1);
    setStatus(t(auto ? 'puzzles.board.solutionAuto' : 'puzzles.board.solutionStart'));
    setStepSay(t('puzzles.board.solution', { san: numbered(0, steps[0].san, true) }));
  }

  // stuck: the answer without a guess first. It counts like a miss.
  function giveUp() {
    finish(false);
    showSolution();
  }

  function step(to: number) {
    if (!sol) return;
    const at = Math.max(0, Math.min(sol.steps.length, to));
    if (at === sol.at) return;
    setSol({ ...sol, at });
    setNoted(at ? { played: start.solution.slice(0, at), n: 1 } : undefined);
    if (!at) return setStepSay(t('puzzles.board.solutionStart'));
    const end = at === sol.steps.length && motifs.length ? ` ${t('puzzles.board.motif', { themes: motifs.map((x) => themeLabel(x, t)).join(', ') })}` : '';
    setStepSay(t('puzzles.board.solution', { san: numbered(at - 1, sol.steps[at - 1].san, true) }) + end);
  }

  const calculating = calc && !fast && (phase === 'play' || phase === 'check');
  const overResult = !fast && phase === 'over' && result ? result(outcome === 'solved') : null;
  const view = sol ? (sol.at ? sol.steps[sol.at - 1] : { fen: start.fen, last: openingLast }) : overResult ? resultView : undefined;
  const shown = view ? view.fen : calculating ? start.fen : fen;
  const shownLast = view ? view.last : calculating ? openingLast : lastMove;
  const lineText = line.map((s, i) => numbered(i, s, i === 0)).join(' ');
  const solEnd = !sol || sol.at === sol.steps.length;
  const stepBtn = buttonClass('secondary', 'min-w-11 !px-0 text-title');
  // the frame around the board says the same as the words: your move, found, missed (app/comic.css)
  const state = phase === 'play' ? 'turn' : phase !== 'over' || sol ? undefined : outcome === 'solved' ? 'found' : 'missed';
  const toMove = shown.split(' ')[1] === 'b' ? 'black' : 'white';
  const keys = !fast && !overResult && <p className="note text-sm text-ink-soft pointer-coarse:hidden">{t(sol ? 'puzzles.board.keysSolution' : onNext ? (rep ? 'puzzles.rep.keys' : 'puzzles.board.keys') : 'puzzles.board.keysFlip')}</p>;
  return (
    // One column on phones: the board, then the result band (status and its actions, in thumb reach), then the move
    // box and the options. Wide screens: the board on the start side, the same column beside it.
    <div data-puzzle-id={id} onPointerDownCapture={touch} onKeyDownCapture={touch} className={`${BOARD_COLS} ${underNote ? 'board-first' : ''} ${lead ? 'side:grid-rows-[auto_1fr]' : ''}`}>
      <LiveBoard />
      <p className="sr-only" data-testid="puzzle-position">{describePosition(shown, t)}</p>
      {/* on phones the board comes first: the sentence and the clock follow it, then the move box */}
      {lead && <div className="solo-off min-w-0 stack:order-2 side:col-start-2 side:row-start-1">{lead}</div>}
      <div ref={boardWrap} data-state={state} className={`relative scroll-mt-16 ${lead ? 'side:col-start-1 side:row-span-2 side:row-start-1' : ''}`}>
        <Board key={boardKey} fen={shown} orientation={flipped === (color === 'white') ? 'black' : 'white'} interactive={phase === 'play' && !calculating} lastMove={shownLast} arrows={arrow ? [arrow] : mark && phase !== 'over' && line.length === 0 ? [{ from: mark, to: mark }] : undefined} onMove={onDrag} announce={false} />
        {/* the diagram's printed caption, for the shown position; the status line already says it to a screen reader */}
        {/* a phone's result needs the row's height, so its words and its buttons fit under the board without moving it */}
        <div className={`${phase === 'over' && !sol && !solo && !fast ? 'stack:hidden' : ''} mt-1 grid max-w-[var(--board-max,480px)] grid-cols-[auto_1fr_auto] items-start gap-x-2 sm:grid-cols-[1fr_auto_1fr] text-sm text-ink-soft xl:max-w-[var(--board-max,600px)]`}>
          {phase === 'play' && !fast && !rep && !result && <button type="button" data-testid="give-up" onClick={giveUp}
            className="-mb-5 flex min-h-11 min-w-11 items-start justify-self-start text-start underline underline-offset-4 hover:text-ink">{t('puzzles.board.showSolution')}</button>}
          <p aria-hidden="true" className={`board-caption col-start-2 text-center ${phase === 'over' && !sol ? 'invisible' : ''}`}>{t(`puzzles.board.caption.${toMove}`)}</p>
          {/* 44px to press, hanging into the gap under the caption, so the row stays one line high */}
          {!fast && <button type="button" data-testid="focus-toggle" title={t('puzzles.board.focusHint')} onClick={() => setSolo(!solo)}
            className="col-start-3 -mb-5 flex min-h-11 min-w-11 items-start justify-end justify-self-end underline underline-offset-4 hover:text-ink">{t(solo ? 'puzzles.board.focusOff' : 'puzzles.board.focus')}</button>}
        </div>
        {under && <div className="solo-off mt-4 max-w-[var(--board-max,480px)] xl:max-w-[var(--board-max,600px)]">{under}</div>}
      </div>
      <div className={`min-w-0 space-y-5 ${lead ? 'stack:order-3 side:col-start-2 side:row-start-2' : ''}`}>
      {ask}
      <div data-testid="puzzle-band" className="space-y-3">
        {sol && (
          // first in the band, so the status under it, which changes length with each step, can't move these buttons;
          // aria-disabled, not disabled: a focused button that disabled itself would drop keyboard focus to the page
          <div data-testid="puzzle-solution" className="solution-steps flex items-start gap-3">
            <div className="flex shrink-0 gap-1">
              <button type="button" className={stepBtn} aria-label={t('review.prev')} title={t('review.prev')} aria-disabled={sol.at === 0} onClick={() => step(sol.at - 1)}>
                <span aria-hidden="true" className="inline-block rtl:-scale-x-100">‹</span>
              </button>
              <button ref={fwdBtn} type="button" className={stepBtn} aria-label={t('review.nextMove')} title={t('review.nextMove')} aria-disabled={solEnd} onClick={() => step(sol.at + 1)}>
                <span aria-hidden="true" className="inline-block rtl:-scale-x-100">›</span>
              </button>
            </div>
            <p className="min-w-0 self-center tabular-nums"><span className="font-medium">{t('puzzles.board.solutionLine')}</span> <San>{sol.steps.slice(0, sol.at).map((s, i) => numbered(i, s.san, i === 0)).join(' ')}</San></p>
          </div>
        )}
        {/* not while "Try again" is still offered: the review gives the answer away (a repertoire miss shows it anyway) */}
        {(() => {
          const shownReview = !fast && phase === 'over' && (outcome === 'solved' || sol || exhausted || rep) && review;
          const verdict = (
            <>
              {voiced(status)}
              {sol && stepSay && <span className="sr-only"> {voiced(stepSay)}</span>}
              {outcome === 'solved' && (
                <svg aria-hidden="true" viewBox="0 0 24 24" className="ms-2 inline-block size-[1.1em] align-[-0.15em] text-accent">
                  <path d="M4.5 12.5l5 5L19.5 7" pathLength={1} strokeDasharray={1} strokeDashoffset={1} fill="none" stroke="currentColor"
                    strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" className="animate-draw [animation-delay:100ms]" />
                </svg>
              )}
            </>
          );
          const note = tree && noted && tree.note(noted.played, noted.n);
          // a result of the caller's own (critical moments, the clock) carries the only verdict
          const panel = drawn && !rep && <div className={`c-panel ${animation ? 'c-new' : ''} c-result solo-off`}><PanelArt key={drawn.fen} p={drawn} /></div>;
          if (overResult) return <div className="c-over"><div>{overResult}{shownReview}{panel}</div></div>;
          if (fast || phase !== 'over') return (
            <>
              {/* two lines reserved: "Black played … Your turn: …" wraps on phones and would push the move box down */}
              <p role="status" data-testid="puzzle-status" className={`min-h-[1.4em] text-title font-medium sm:min-h-[2.8em] ${asked ? '' : 'c-question'}`}>{/* phones: one line held, so the actions stay on the first screen; a longer status follows the move that caused it */}
                {verdict}
              </p>
              {note}
            </>
          );
          // over: one result (D13). After a miss the way on is taking the move back, with the solution and the next position
          // beside it, until the solution or the last try is in. "Try again" (the whole line) only where it differs. The status stays a live region: a refutation, the
          // solution's steps come later. It stays put (scroll false): the band sits under the board, which must not move.
          const miss = outcome === 'failed' && !sol && !exhausted;
          const small = 'min-h-11 underline underline-offset-4 hover:text-ink';
          const nextWords = nextText ?? t(rep ? 'puzzles.rep.next' : 'puzzles.board.next');
          return (
            <div className="c-over"><div><ResultBlock verdictTestid="puzzle-status" tone={outcome === 'failed' && !sol ? 'text-danger' : ''} scroll={false} stick
              verdict={<span role="status">{verdict}</span>}
              actions={<>
                {miss && !rep ? (
                  <>
                    <button type="button" onClick={oneBack} className={buttonClass('primary')}>{t('comic.takeback')}</button>
                    <div className="flex flex-wrap gap-x-5">
                      <button type="button" onClick={() => showSolution()} className={buttonClass('quiet')}>{t('puzzles.board.showSolution')}</button>
                      {/* a phone's bar holds two: the third stands in the small print under it */}
                      <button type="button" onClick={onNext} className={buttonClass('quiet', 'stack:hidden')}>{nextWords}</button>
                    </div>
                  </>
                ) : <button type="button" onClick={onNext} className={buttonClass('primary')}>{nextWords}</button>}
                {miss && rep && <button type="button" onClick={onRetry} className={buttonClass('quiet')}>{t('puzzles.board.retry')}</button>}
              </>}
              after={miss && !rep && (
                <div className={`flex flex-wrap gap-x-5 text-sm text-ink-soft side:!mt-3 ${line.length ? '' : 'side:hidden'}`}>
                  <button type="button" onClick={onNext} className={`${small} side:hidden`}>{nextWords}</button>
                  {line.length > 0 && <button type="button" onClick={onRetry} className={small}>{t('puzzles.board.retry')}</button>}
                </div>
              )}>
              {comesBack && outcome === 'failed' && <p data-testid="comes-back">{t('puzzles.board.comesBack')}</p>}
              {panel}
              {/* after a miss too: the pattern's name is a hint for the next try, not the move */}
              {motifs.length > 0 && (
                <ul data-testid="puzzle-motifs" className="solo-off">
                  {motifs.map((x) => <li key={x}><strong className="font-semibold">{themeLabel(x, t)}.</strong> <span className="text-ink-soft">{themeAbout(x, t)}</span></li>)}
                </ul>
              )}
              {note}
              {shownReview}
            </ResultBlock></div></div>
          );
        })()}
      </div>
      {listing ? (
        <form onSubmit={(e) => { e.preventDefault(); addCand(); }} className="w-full max-w-md" data-testid="cand-form">
          <label htmlFor={`cand-${id}`} className="block font-medium">{t('puzzles.cands.label')}</label>
          <div className="mt-1.5 flex gap-2">
            <input ref={candInput} id={`cand-${id}`} value={candText} onChange={(e) => setCandText(e.target.value)} autoComplete="off" autoCapitalize="off"
              spellCheck={false} placeholder={t('puzzles.board.placeholder')} aria-describedby={`cand-${id}-hint`}
              className="block min-h-11 w-full min-w-0 flex-1 rounded-sm border border-ink-soft bg-surface px-3 py-2 text-ink placeholder:text-ink-soft" />
            <button type="submit" className={buttonClass('secondary', 'shrink-0')}>{t('puzzles.cands.add')}</button>
          </div>
          <p id={`cand-${id}-hint`} className="mt-1 note text-sm text-ink-soft">{t('puzzles.cands.hint', { min: MIN_CANDS, max: MAX_CANDS })}</p>
          {cands.length > 0 && (
            <ul aria-label={t('puzzles.cands.list')} className="mt-3 flex flex-wrap gap-2" data-testid="cand-list">
              {cands.map((c) => (
                <li key={c.uci} className="inline-flex items-center rounded-md border border-rule bg-surface ps-3 font-medium">
                  <San>{c.san}</San>
                  <button type="button" onClick={() => removeCand(c.uci)} aria-label={t('puzzles.cands.remove', { san: localSan(c.san, locale) })}
                    className="min-h-11 min-w-11 rounded-md text-ink-soft hover:text-ink"><span aria-hidden="true">×</span></button>
                </li>
              ))}
            </ul>
          )}
          <p role="status" data-testid="cand-status" className="mt-2 min-h-[1.5em] text-sm">{figurines(candSay)}</p>
          <button type="button" onClick={startLine} disabled={cands.length < MIN_CANDS} className={buttonClass('primary', 'mt-2')}>{t('puzzles.cands.start')}</button>
        </form>
      ) : !(plain && phase === 'over') && ( // the home session's result needs no dead move box under it
      /* Field's look: the label above, the box and its button in one row, full width on phones */
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const v = sanFromLocal(text, locale); // the page language's piece letters, as English SAN
          setText('');
          if (!v.trim()) return setStatus((s) => (s && s === illegal.current ? yourTurn : s));
          if (fast) play(v, text);
          else playLine(v, text);
        }}
        className="w-full max-w-md"
      >
        <label htmlFor={`move-${id}`} className="block font-medium">{t(novice ? 'puzzles.board.howToMove' : 'puzzles.board.yourMove')}</label>
        <div className="mt-1.5 flex gap-2">
          <input
            ref={input}
            id={`move-${id}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={phase !== 'play' && phase !== 'check'}
            readOnly={phase === 'check'} // not `disabled`: that drops focus while the engine weighs the move
            aria-disabled={phase === 'check'}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder={novice ? 'e2e4' : t('puzzles.board.placeholder')}
            aria-describedby={fast || novice ? undefined : `move-${id}-hint`}
            className="block min-h-11 w-full min-w-0 flex-1 rounded-sm border border-ink-soft bg-surface px-3 py-2 text-ink placeholder:text-ink-soft disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          />
          <button type="submit" disabled={phase !== 'play' && phase !== 'check'} aria-disabled={phase === 'check'} className={buttonClass('secondary', 'shrink-0')}>{t('puzzles.board.play')}</button>
        </div>
        {!fast && !novice && <p id={`move-${id}-hint`} className="solo-off mt-1 note text-sm text-ink-soft">{t('puzzles.board.lineHint')}</p>}
      </form>
      )}
      {calculating && listed && <p data-testid="cand-yours"><span className="font-medium">{t('puzzles.cands.yours')}</span> <San>{cands.map((c) => c.san).join(', ')}</San></p>}
      {calculating && line.length > 0 && <p data-testid="calc-line" className="tabular-nums"><span className="font-medium">{t('puzzles.calc.line')}</span> <San>{lineText}</San></p>}
      {/* .solo-off: gone in focus mode (globals.css) */}
      <div className="solo-off space-y-5 empty:hidden">
      <Fold on={!!plain && !fast} label={t('puzzles.board.options')}>
      {!fast && !rep && (
        <label className="flex min-h-11 items-center gap-3 font-medium">
          <input type="checkbox" checked={calc} disabled={phase === 'play' && line.length > 0} className="size-5 shrink-0 accent-[var(--accent)]"
            onChange={(e) => onCalc(e.target.checked)} data-testid="calc-toggle" />
          {t('puzzles.calc.toggle')}
        </label>
      )}
      {!fast && calc && (
        <label className="flex min-h-11 items-center gap-3 font-medium">
          <input type="checkbox" checked={listFirst} disabled={phase === 'play' && (line.length > 0 || listed)} className="size-5 shrink-0 accent-[var(--accent)]"
            onChange={(e) => onListFirst(e.target.checked)} data-testid="cands-toggle" />
          {t('puzzles.cands.toggle')}
        </label>
      )}
      {option}
      {plain && keys}
      </Fold>
      </div>
      {!fast && phase === 'over' && (listed || game) && (
        <div data-testid="puzzle-why" role="group" aria-label={t('puzzles.board.about')} className="space-y-3">
          {listed && (
            <div data-testid="cand-review" aria-live="polite" className="space-y-1">
              <p><span className="font-medium">{t('puzzles.cands.yours')}</span> <San>{cands.map((c) => c.san).join(', ')}</San></p>
              {judged === undefined ? <p className="text-ink-soft">{t('puzzles.cands.checking')}</p>
                : judged === null ? <p className="text-ink-soft">{t('puzzles.cands.noEngine')}</p> : (
                  <>
                    <p className="font-medium">{figurines(t(judged.bestListed ? 'puzzles.cands.bestIn' : 'puzzles.cands.bestOut', { san: judged.best }))}</p>
                    {judged.missed.length === 0 ? <p>{t('puzzles.cands.allIn')}</p> : (
                      <>
                        <p>{t('puzzles.cands.missed')}</p>
                        <ul className="list-disc ps-6">
                          {judged.missed.map((m) => <li key={m.uci}><San className="font-medium">{m.san}</San>: {m.kinds.map((k) => t(`puzzles.cands.kind.${k}`)).join(', ')}</li>)}
                        </ul>
                      </>
                    )}
                  </>
                )}
            </div>
          )}
          {game && (
            <p className="solo-off">
              <a className="link" href={`https://lichess.org/${game}`} target="_blank" rel="noreferrer">
                {t('puzzles.board.source')}<span className="sr-only"> {t('puzzles.board.newTab')}</span>
              </a>
            </p>
          )}
        </div>
      )}
      <div className="solo-off space-y-5 empty:hidden">
      {!plain && keys}
      {children}
      </div>
      </div>
    </div>
  );
}

// D12: the session's options, folded under one line; elsewhere they stand open as before.
function Fold({ on, label, children }: { on: boolean; label: string; children: ReactNode }) {
  if (!on) return <>{children}</>;
  return (
    <details className="text-sm">
      <summary className="inline-flex min-h-11 cursor-pointer items-center text-ink-soft underline underline-offset-4 hover:text-ink">{label}</summary>
      <div className="mt-1 space-y-1">{children}</div>
    </details>
  );
}

/** The board beside its text column (.board-roomy in globals.css sets the board's size). Every screen that shows a board in
 *  this flow uses it, the loading placeholder too, so the board keeps one size from screen to screen. */
/** Where the page starts to be seen: under the bar, or at the window's top where the bar scrolls away. */
const navBottom = () => Math.max(0, document.querySelector('.site-nav')?.getBoundingClientRect().bottom ?? 0);
export const BOARD_COLS = 'board-roomy board-side grid gap-4 lg:grid-cols-[minmax(0,var(--board-max,480px))_minmax(24rem,1fr)] xl:grid-cols-[minmax(0,var(--board-max,600px))_minmax(24rem,1fr)] lg:gap-x-10';

export default function PuzzleBoard(p: Props) {
  // "Try again" remounts the same puzzle; the count, and the wrong tries, start over with each new puzzle.
  const [again, setAgain] = useState({ id: '', n: 0, misses: 0 });
  const cur = again.id === p.id ? again : { id: p.id, n: 0, misses: 0 };
  // Calculation mode lives here, so the next puzzle and a retry (both remounts) don't start over from a stale read.
  const [calc, setCalcState] = useState(false);
  const [listFirst, setListFirst] = useState(false);
  const touched = useRef({ calc: false, cands: false });
  useEffect(() => {
    let live = true;
    if (!p.fast && !p.kind) {
      getCalc().then((on) => { if (live && !touched.current.calc) setCalcState(on); }, () => {});
      getCands().then((on) => { if (live && !touched.current.cands) setListFirst(on); }, () => {});
    }
    return () => { live = false; };
  }, [p.fast, p.kind]);
  const onCalc = (on: boolean) => {
    touched.current.calc = true;
    setCalcState(on);
    setCalc(on).catch(() => setCalcState(!on)); // not saved (storage blocked): show what is kept
  };
  const onListFirst = (on: boolean) => {
    touched.current.cands = true;
    setListFirst(on);
    saveCands(on).catch(() => setListFirst(!on));
  };
  const onMiss = () => setAgain((a) => { const c = a.id === p.id ? a : { id: p.id, n: 0, misses: 0 }; return { ...c, misses: c.misses + 1 }; });
  return <Inner key={`${p.id}:${cur.n}`} {...p} retry={cur.n > 0} onRetry={() => setAgain({ ...cur, n: cur.n + 1 })} calc={calc && !p.kind} onCalc={onCalc} listFirst={listFirst} onListFirst={onListFirst} misses={cur.misses} onMiss={onMiss} />;
}
