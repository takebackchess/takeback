import { Chess, type Color, type Move, type Square } from 'chess.js';
import type { MoveClass, Score } from './classify';
import en from '@/messages/en/games.json';
import { VALUE, afterMove, attackedBy, discovered, endsInMate, forks, lineAttacks, materialGain, phaseOf } from './motifs';

export const TAGS = [
  'hung_piece', 'missed_fork', 'missed_pin', 'missed_skewer', 'missed_discovered', 'missed_mate',
  'allowed_tactic', 'back_rank', 'missed_capture', 'opening_error', 'endgame_technique',
  'conversion', 'defence', 'time_trouble', 'quiet_move_missed',
  'wrong_trade', 'pawn_break', 'allowed_counterplay', 'passive_piece',
] as const;
export type Tag = (typeof TAGS)[number];
/** The tag set's version, stored per game (GameRow.tagsVersion): retag.ts re-tags games tagged with an older set.
 *  Bump it whenever detectTags changes what it tags. 2: positional tags. 3: one positional miss per error, a one-pawn
 *  tactic gate, a real counterplay check. 4: no endgame with heavy pieces and queens on (motifs.ts phaseOf).
 *  5: pins and skewers between pieces only, back-rank mates only along the rank. 6: a fork hits two pieces worth taking, no pawns.
 *  7: so does a discovered attack; a loose piece taken with another man is not one left untaken. */
export const TAGS_VERSION = 7;

// English labels and explanations, for code outside the UI (tests, exports). Pages use t(`tag.${t}`) and t(`tag.${t}.text`).
export const TAG_LABEL = Object.fromEntries(TAGS.map((t) => [t, en[`tag.${t}`]])) as Record<Tag, string>;
export const TAG_TEXT = Object.fromEntries(TAGS.map((t) => [t, en[`tag.${t}.text`]])) as Record<Tag, string>;

// One drill source per pattern: Lichess puzzle themes here, or a drill of its own in TAG_DRILL, never both, and no
// theme on two patterns, so one puzzle moves one ledger row. 
export const TAG_THEMES: Record<Tag, string[]> = {
  hung_piece: [],
  missed_fork: ['fork'],
  missed_pin: ['pin'],
  missed_skewer: ['skewer'],
  missed_discovered: ['discoveredAttack'],
  missed_mate: ['mateIn1', 'mateIn2', 'mateIn3'],
  allowed_tactic: ['defensiveMove'], // find the move that parries the opponent's tactic
  back_rank: ['backRankMate'],
  missed_capture: ['hangingPiece', 'capturingDefender'], // win the loose piece, or take its defender first
  opening_error: [],
  endgame_technique: [],
  conversion: [],
  defence: [],
  time_trouble: [],
  quiet_move_missed: ['quietMove'],
  wrong_trade: [],
  pawn_break: [],
  allowed_counterplay: [],
  passive_piece: [],
};

/** The patterns a drill of their own trains: its page is /puzzles/<drill>, its title puzzles.<drill>, and its attempts
 *  (mode <drill>, where it keeps them) or its cards count as training the pattern. 'advantage'/'crushing' puzzles and
 *  ending-tactics puzzles are eval labels, not technique: conversion plays out your own won positions, endgame
 *  technique the syllabus. hung_piece: the threat drill, seeing what the opponent can take.
 *  opening_error: your repertoire's lines; time_trouble: your own positions against a clock. The positional tags: the
 *  positional exercises, quiet best moves from your own games graded by what your move loses (docs/design/positional-tags.md);
 *  an attempt there counts only for the tag its position's error carried (AttemptRow.tag). */
/** The pattern a mistake is headed with: a mate you missed outranks whatever else was there. */
export const mainTag = (tags: readonly Tag[]): Tag | undefined => (tags.includes('missed_mate') ? 'missed_mate' : tags[0]);

export type Drill = 'playout' | 'endgames' | 'defence' | 'threat' | 'positional' | 'repertoire' | 'clock';
export const TAG_DRILL: Partial<Record<Tag, Drill>> = {
  hung_piece: 'threat',
  endgame_technique: 'endgames',
  conversion: 'playout',
  defence: 'defence',
  opening_error: 'repertoire',
  time_trouble: 'clock',
  wrong_trade: 'positional',
  pawn_break: 'positional',
  allowed_counterplay: 'positional',
  passive_piece: 'positional',
};

const SITUATIONAL: ReadonlySet<Tag> = new Set<Tag>(['opening_error', 'endgame_technique', 'conversion', 'defence', 'time_trouble']);
/** An error explained by no tactical or positional tag, only by its situation: a judgement error (the profile counts them). */
export const noPattern = (missed: readonly Tag[]) => missed.every((t) => SITUATIONAL.has(t));

export const TAGGED: ReadonlySet<MoveClass> = new Set<MoveClass>(['mistake', 'blunder', 'missedWin']);
/** At the strong level inaccuracies (10%+ win lost) are errors too: tagged, counted as misses and made into cards.
 *  Decided when a game is analysed and stored on it (GameRow.errorsFrom): a later level change applies to games
 *  analysed after it, and one game never mixes the two definitions. */
export const TAGGED_STRONG: ReadonlySet<MoveClass> = new Set<MoveClass>([...TAGGED, 'inaccuracy']);
export const taggedFor = (level: string): ReadonlySet<MoveClass> => (level === 'strong' ? TAGGED_STRONG : TAGGED);

export type TimePeriod = { moves?: number /* undefined: the rest of the game */; ms: number; incMs: number };
/** A game's time control in the PGN standard's seconds. Hand-made files write "90+30" or "3+2" in minutes: nobody plays
 *  90 seconds with 30 a move, and an increment of a quarter of so short a base gives it away ("60+1" and "30+1" stay
 *  seconds). Only a pasted or uploaded PGN is guessed at: Lichess's own "60+15" is a real one-minute game. */
export function timeControlOf(g: { source?: string; timeControl?: string }): string | undefined {
  const m = g.source === 'pgn' ? /^(\d+)\+(\d+)$/.exec(g.timeControl?.trim() ?? '') : null;
  return m && +m[1] > 0 && +m[1] <= 120 && +m[2] * 4 >= +m[1] ? `${+m[1] * 60}+${m[2]}` : g.timeControl;
}
/** A PGN TimeControl's periods: "180+2" is one; FIDE's "40/5400+30:1800+30" is 40 moves in 5400 s, then 1800 s for
 *  the rest, 30 s a move throughout. Undefined for none, "-", "?", malformed, and daily games ("1/259200"). */
export function timePeriods(timeControl?: string): TimePeriod[] | undefined {
  const parts = timeControl?.split(':').map((p) => /^(?:(\d+)\/)?(\d+)(?:\+(\d+))?$/.exec(p.trim()));
  if (!parts?.length || parts.some((m, i) => !m || (!m[1] && i < parts.length - 1))) return undefined;
  const out = parts.map((m) => ({ ...(m![1] && { moves: Number(m![1]) }), ms: Number(m![2]) * 1000, incMs: Number(m![3] ?? 0) * 1000 }));
  return out[0].moves === 1 ? undefined : out; // one move per n seconds: a daily game, whose clock resets each move
}

/** The starting clock: the first period's time. */
export const parseInitialMs = (timeControl?: string): number | undefined => timePeriods(timeControl)?.[0].ms;

export interface TagCtx {
  fen: string; // before the move
  played: string; // uci
  best?: string; // engine best uci from fen
  bestPv: string[]; // engine line from fen (starts with best)
  replyPv: string[]; // engine line from the position after `played`, [] when none
  scoreBefore?: Score; // white POV
  scoreAfter?: Score; // white POV
  winBefore: number;
  winAfter: number; // mover POV
  cls: MoveClass;
  clockBeforeMs?: number;
  initialMs?: number;
  incrementMs?: number;
  errors?: ReadonlySet<MoveClass>; // the classes tagged as errors (taggedFor); TAGGED when absent
}

const isMateFor = (s: Score | undefined, color: Color) =>
  s?.mate !== undefined && (color === 'w' ? s.mate > 0 : s.mate < 0);

// True when the line ends in mate against `mated`, its king on its own first rank, by a rook or queen along that rank.
function backRankMate(fen: string, pv: string[], mated: Color): boolean {
  if (!endsInMate(fen, pv)) return false;
  const c = new Chess(fen);
  for (const u of pv) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  const k = c.findPiece({ type: 'k', color: mated })[0];
  return k?.[1] === (mated === 'w' ? '1' : '8') && c.attackers(k, mated === 'w' ? 'b' : 'w').some((s) => s[1] === k[1] && 'rq'.includes(c.get(s)!.type));
}

export function detectTags(ctx: TagCtx): { available: Tag[]; missed: Tag[] } {
  const { fen, played, best, bestPv, replyPv, cls, errors = TAGGED } = ctx;
  const mover = new Chess(fen).turn();
  const avail = new Set<Tag>();
  const motif = new Set<Tag>(); // only missed when played !== best

  const b = best ? afterMove(fen, best) : null;
  const wins = materialGain(fen, bestPv) >= 2 || endsInMate(fen, bestPv);
  const after = afterMove(fen, played);

  if (b && best) {
    const to = best.slice(2, 4) as Square;
    const mv = b.history({ verbose: true }).at(-1)!;
    const hit = attackedBy(b, to);
    if (wins) {
      if (forks(b, to).length) motif.add('missed_fork');
      const kinds = lineAttacks(b, to).map((l) => l.kind);
      if (kinds.includes('pin')) motif.add('missed_pin');
      if (kinds.includes('skewer')) motif.add('missed_skewer');
      if (discovered(new Chess(fen), b, { from: best.slice(0, 2) as Square, to }).length)
        motif.add('missed_discovered');
      if (!mv.captured && !mv.san.includes('+') && !mv.san.includes('#') && !hit.length)
        motif.add('quiet_move_missed');
    }
    if (mv.captured && VALUE[mv.captured] >= 3 && !b.attackers(to, b.turn()).length) motif.add('missed_capture');
  }

  const missMate = isMateFor(ctx.scoreBefore, mover);
  if (missMate) avail.add('missed_mate');
  const backBest = !!b && backRankMate(fen, bestPv, mover === 'w' ? 'b' : 'w');
  const backReply = !!after && backRankMate(after.fen(), replyPv, mover);
  if (backBest || backReply) avail.add('back_rank');
  avail.add('hung_piece');
  avail.add('allowed_tactic');

  const phase = phaseOf(fen);
  if (phase === 'opening') avail.add('opening_error');
  if (phase === 'endgame') avail.add('endgame_technique');
  if (ctx.winBefore >= 85) avail.add('conversion');
  if (ctx.winBefore >= 5 && ctx.winBefore <= 35) avail.add('defence'); // worse but not lost; equal positions aren't defence
  if (
    ctx.clockBeforeMs !== undefined &&
    ctx.initialMs !== undefined &&
    // each move refunds the increment, so a low clock with a big increment is not trouble yet
    ctx.clockBeforeMs < Math.min(0.1 * ctx.initialMs, 30_000) + 2 * (ctx.incrementMs ?? 0)
  )
    avail.add('time_trouble');

  const missed = new Set<Tag>();
  if (errors.has(cls)) {
    for (const t of avail)
      if (t !== 'hung_piece' && t !== 'allowed_tactic' && t !== 'missed_mate' && t !== 'back_rank' && t !== 'opening_error' && t !== 'conversion') missed.add(t);
    // failing to convert means leaving "winning": a safe simplification from +8 to +4 is still a win
    if (avail.has('conversion') && (cls === 'missedWin' || ctx.winAfter < CONVERTED)) missed.add('conversion');
    if (backReply || (backBest && played !== best)) missed.add('back_rank');
    if (missMate && !isMateFor(ctx.scoreAfter, mover)) missed.add('missed_mate');
    if (played !== best) for (const t of motif) missed.add(t);
    if (played.slice(2, 4) === best?.slice(2, 4)) missed.delete('missed_capture'); // taken, with another man than the best one (257)
    if (after && replyPv.length) {
      const a = after.fen();
      // Net from the mover's side over played + reply, so a recaptured trade nets to zero.
      const net = materialGain(fen, [played, ...replyPv], 7);
      const cap = after.get(replyPv[0].slice(2, 4) as Square);
      if (cap && cap.type !== 'p' && net <= -2) missed.add('hung_piece');
      if (net <= -2 || endsInMate(a, replyPv)) missed.add('allowed_tactic');
    }
  }
  // positional tags: middlegame only, never where the best line wins a pawn or the played one loses one
  if (b && best && !tactic(materialGain(fen, bestPv), fen, bestPv) && phase === 'middlegame') {
    const pos = positional(fen, played, best, bestPv, replyPv);
    for (const t of pos.available) avail.add(t);
    const lost = !!after && tactic(-materialGain(fen, [played, ...replyPv], 7), after.fen(), replyPv);
    const one = POSITIONAL.find((t) => pos.missed.includes(t));
    if (one && errors.has(cls) && played !== best && !lost && noPattern([...missed])) missed.add(one);
  }
  // an opening error is what is left when no tactic explains the miss: judged by what was missed, not by the move number
  if (errors.has(cls) && avail.has('opening_error') && ![...missed].some((t) => !SITUATIONAL.has(t)) && !(played !== best && concrete(fen, bestPv)))
    missed.add('opening_error');
  for (const t of motif) avail.add(t);
  return { available: TAGS.filter((t) => avail.has(t)), missed: TAGS.filter((t) => missed.has(t)) };
}

/**
 * The positional tags, most specific first: an error misses at most one of them, the first whose signal fires, so one
 * quiet slip is one leak, not up to four. Chances (`available`) stay per tag: each is judged on its own signal, and a
 * lower tag that was available on an error a higher one took is counted as a chance not missed, which can only lower
 * its rate, never inflate it.
 *
 * PROVISIONAL: these are heuristics. They stay labelled provisional, out of targets, seasons and snapshot leaks, until
 * a hand-checked sample (about 20 tagged positions per tag, each read on the board) shows about 70% precision.
 */
export const POSITIONAL = ['wrong_trade', 'pawn_break', 'passive_piece', 'allowed_counterplay'] as const satisfies readonly Tag[];

// A line is a tactic when it nets material worth TACTIC_CP or mates. Material counts in whole pawns, so 80 cp means
// "any pawn": a won pawn is a tactic, not a positional idea, while 80 stays clear of depth-to-depth eval noise (20–50 cp)
// should a fractional value ever enter VALUE. The old gate was two pawns, which let a pawn-winning shot count as quiet.
export const TACTIC_CP = 80;
const tactic = (gain: number, fen: string, pv: string[]) => 100 * gain >= TACTIC_CP || endsInMate(fen, pv);

const CONVERTED = 75; // win % still "winning" after the move: conversion is missed only below it (or a missed win)

/** The move `uci` from `fen`, played: the position after it and the move; null when illegal. */
function step(fen: string, uci: string | undefined): { c: Chess; m: Move } | null {
  const c = uci ? afterMove(fen, uci) : null;
  return c && { c, m: c.history({ verbose: true }).at(-1)! };
}

/** Legal moves of the piece on `sq`, with its side to move (en passant dropped); 0 when the position won't load. */
function mobility(c: Chess, sq: Square): number {
  const p = c.get(sq);
  if (!p) return 0;
  const f = c.fen().split(' ');
  try { return new Chess([f[0], p.color, f[2], '-', f[4], f[5]].join(' ')).moves({ square: sq }).length; } catch { return 0; }
}

const PIECES = 'nbrq';
// a sharp gain: at least 4 more legal moves and at least double, so a queen going from 12 to 16 squares is no rerouting
const sharp = (before: number, after: number) => after - before >= 4 && after >= 2 * before;
/** A quiet move (no capture, check or promotion) of a knight, bishop, rook or queen that sharply raises its legal moves. */
function activates(fen: string, s: { c: Chess; m: Move }): boolean {
  const { c, m } = s;
  return PIECES.includes(m.piece) && !m.captured && !/[+#]/.test(m.san) && sharp(mobility(new Chess(fen), m.from), mobility(c, m.to));
}
/** A pawn push (no capture, no promotion) after which the pawn attacks an enemy pawn. */
const isBreak = ({ c, m }: { c: Chess; m: Move }) =>
  m.piece === 'p' && !m.captured && !m.promotion && attackedBy(c, m.to).some((q) => c.get(q)?.type === 'p');
/** Whether `uci` from `fen` is a pawn break. */
export const isPawnBreak = (fen: string, uci: string | undefined) => { const s = step(fen, uci); return !!s && isBreak(s); };
/** line[0] takes a knight, bishop, rook or queen and line[1] takes back on that square, for about equal value. */
function isTrade(fen: string, line: string[]): boolean {
  const a = step(fen, line[0]);
  if (!a?.m.captured || !PIECES.includes(a.m.captured)) return false;
  const b = step(a.c.fen(), line[1]);
  return !!b && b.m.to === a.m.to && Math.abs(VALUE[a.m.captured] - VALUE[a.m.piece]) <= 1;
}
const fileOpen = (c: Chess, file: string) => ![1, 2, 3, 4, 5, 6, 7].some((r) => c.get(`${file}${r}` as Square)?.type === 'p');
/** A knight in the enemy half, guarded by its own pawn, that no enemy pawn can ever chase away. */
function outpost(c: Chess, sq: Square, color: Color): boolean {
  const r = Number(sq[1]), ahead = color === 'w' ? (x: number) => x > r : (x: number) => x < r;
  if (color === 'w' ? r < 5 || r > 6 : r < 3 || r > 4) return false;
  if (!c.attackers(sq, color).some((q) => c.get(q)?.type === 'p')) return false;
  const f = sq.charCodeAt(0);
  for (const df of [-1, 1]) for (let x = 1; x <= 8; x++) {
    const p = c.get(`${String.fromCharCode(f + df)}${x}` as Square);
    if (ahead(x) && p?.type === 'p' && p.color !== color) return false;
  }
  return true;
}

/** The opponent's `uci` from `fen` is counterplay: a quiet pawn break, a knight jump to an outpost, or a rook or queen
 *  onto an open file from a closed one. A piece's mobility alone is not: it caught routine development. */
function counterplay(fen: string, uci: string | undefined): boolean {
  const r = step(fen, uci);
  return !!r && !r.m.captured && (isBreak(r) || (r.m.piece === 'n' && outpost(r.c, r.m.to, r.m.color)) ||
    ('rq'.includes(r.m.piece) && r.m.from[0] !== r.m.to[0] && fileOpen(r.c, r.m.to[0]) && !fileOpen(r.c, r.m.from[0])));
}

/**
 * The positional tags (docs/design/positional-tags.md): `available` where the best move or the played one shows the
 * idea, `missed` where the signal is clear. The caller keeps one miss (POSITIONAL order) on errors with no tactic.
 */
function positional(fen: string, played: string, best: string, bestPv: string[], replyPv: string[]): { available: Tag[]; missed: Tag[] } {
  const avail = new Set<Tag>(), missed = new Set<Tag>();
  const b = step(fen, best), p = step(fen, played);
  if (!b || !p) return { available: [...avail], missed: [] };
  const a = p.c.fen();
  // an allowed trade: a different answer to the best move, so the played move is what let the opponent do it. Without
  // that answer (a line rebuilt from the best move alone, retag.ts) there is nothing to compare.
  const fresh = replyPv[0] !== undefined && bestPv[1] !== undefined && replyPv[0] !== bestPv[1];

  const playedTrade = isTrade(fen, [played, replyPv[0]]), allowsTrade = fresh && isTrade(a, replyPv.slice(0, 2)), bestTrade = isTrade(fen, bestPv.slice(0, 2));
  if (playedTrade || allowsTrade || bestTrade) avail.add('wrong_trade');
  if (((playedTrade || allowsTrade) && !b.m.captured) || (bestTrade && !p.m.captured)) missed.add('wrong_trade');

  const bestBreak = isBreak(b), playedBreak = isBreak(p);
  if (bestBreak || playedBreak) avail.add('pawn_break');
  if (bestBreak !== playedBreak) missed.add('pawn_break');

  // a chance where either line gives the opponent counterplay; missed when the reply to the played move is counterplay
  // and the same reply played after the best move is not (illegal, or no longer a break, outpost or open file): the
  // best move is what stopped it. Both from the stored lines, so the re-tag needs no engine.
  const cpPlayed = counterplay(a, replyPv[0]), afterBest = b.c.fen();
  if (cpPlayed || counterplay(afterBest, bestPv[1])) avail.add('allowed_counterplay');
  if (cpPlayed && replyPv[0] !== bestPv[1] && !counterplay(afterBest, replyPv[0])) missed.add('allowed_counterplay');

  if (activates(fen, b)) {
    avail.add('passive_piece');
    if (p.m.from !== b.m.from && !p.m.captured && !/[+#]/.test(p.m.san) && !activates(fen, p)) missed.add('passive_piece');
  }
  return { available: [...avail], missed: [...missed] };
}

/** Whether the engine's line from `fen` is a concrete tactic: it starts with a capture or a check, or wins material or mates. */
export function concrete(fen: string, pv: string[]): boolean {
  const mv = pv[0] ? afterMove(fen, pv[0])?.history({ verbose: true }).at(-1) : undefined;
  return !!mv && (!!mv.captured || /[+#]/.test(mv.san) || materialGain(fen, pv, pv.length) >= 2 || endsInMate(fen, pv));
}

/**
 * concrete() on a line stored as SAN (MoveRow.bestLine), for rows tagged before the rule; a bad FEN or an unplayable
 * line is not concrete. shortcut: bestLine keeps 5 plies (queue.ts pvToSan), so a gain that lands later is missed here;
 * the first ply's capture or check, which decides most cases, is always seen. Re-analysis gives the full answer.
 */
export function concreteSan(fen: string, sans: string[]): boolean {
  const pv: string[] = [];
  try { const c = new Chess(fen); for (const s of sans) { const m = c.move(s); pv.push(m.from + m.to + (m.promotion ?? '')); } } catch { /* keep the moves that played */ }
  return concrete(fen, pv);
}
