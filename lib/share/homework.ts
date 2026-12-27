// Homework links (T31): positions a coach pastes as PGN, each game a [FEN] and its solution mainline, the first move
// the student's. The coach's variations are kept as a move tree: at the student's turns a variation is another way to
// play on (followed to its end), or, its first move marked ?, ?! or ??, a refuted try shown with the coach's refutation.
// The coach's {comments} are shown move by move along the line the student takes. No database imports: the server
// route checks homework with cleanHomework().
import { Chess } from 'chess.js';
import { isDayKey } from '@/lib/plan/day';
import { splitPgns } from '@/lib/pgn/parse';
import { parsePgnTree, type PgnMove } from '@/lib/pgn/tree';
import { text, TITLE_MAX } from './snapshot';

export const HOMEWORK_MAX_CHARS = 200_000;
export const MAX_POSITIONS = 100;
export const MAX_PLIES = 40;
export const MAX_ALTS = 8; // other moves accepted at one turn
export const MAX_SET_ALTS = 300; // alternatives in a whole set: each is checked on every load
export const COMMENT_MAX = 500; // characters of the coach's comment per position (and per move of its tree)
export const MAX_SET_VAR_MOVES = 1000; // moves off the solution in a whole set's trees: each is replayed on every load
const GLYPHS = ['!', '?', '!!', '??', '!?', '?!']; // NAGs $1–$6
const REFUTED = new Set(['?', '??', '?!']);
const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;
const play = (c: Chess, u: string) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

/** A move of the coach's tree: UCI, its mark (!, ?, !!, ??, !? or ?!), the coach's comment, and the moves after it (the
 *  first the line, the others its variations; at the opponent's turns only the line is kept). */
export type HomeworkMove = { m: string; g?: string; c?: string; k?: HomeworkMove[] };
export type HomeworkPosition = { fen: string; solution: string[] /* UCI, from `fen` */;
  alts?: string[][] /* homework from before trees: per solution ply, other UCI moves accepted there */; comment?: string /* the same */;
  tree?: HomeworkMove[] /* the solution as its first line, with the coach's variations, marks and comments */ };

/** A comment as plain text: control and bidi-override characters out, spaces collapsed, cut to COMMENT_MAX characters;
 *  undefined when nothing is left. It is only ever rendered as text. */
export function commentText(x: unknown): string | undefined {
  if (typeof x !== 'string') return undefined;
  const s = x.replace(/[\p{Cc}\p{Bidi_Control}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, COMMENT_MAX).join('').trim() || undefined;
}
/** A due day (YYYY-MM-DD) as local midnight, so it prints as that same calendar day. */
export const dueDay = (due: string) => { const [y, m, d] = due.split('-').map(Number); return new Date(y, m - 1, d); };

export type Homework = { title: string; due?: string /* YYYY-MM-DD */; positions: HomeworkPosition[] };

/** The first line of a tree, as its moves. */
const lineOf = (t: HomeworkMove[] | undefined) => { const out: HomeworkMove[] = []; for (let k = t; k?.length; k = k[0].k) out.push(k[0]); return out; };

/** A tree rebuilt from known fields, if every move is legal where it stands (played on `c`, then taken back), no turn
 *  has a move twice or more than MAX_ALTS others, and no line runs past MAX_PLIES; else null. Comments are cleaned. */
function replayTree(c: Chess, x: unknown, depth = 0): HomeworkMove[] | null {
  if (!Array.isArray(x) || !x.length || x.length > MAX_ALTS + 1 || depth >= MAX_PLIES) return null;
  const out: HomeworkMove[] = [];
  for (const n of x) {
    if (typeof n !== 'object' || n === null) return null;
    const { m, g, c: note, k } = n as Record<string, unknown>;
    if (typeof m !== 'string' || !UCI.test(m) || out.some((o) => o.m === m) || (g !== undefined && !GLYPHS.includes(g as string))) return null;
    try { play(c, m); } catch { return null; }
    const kids = k === undefined ? undefined : replayTree(c, k, depth + 1);
    c.undo();
    if (kids === null) return null;
    const text = commentText(note);
    out.push({ m, ...(g !== undefined && { g: g as string }), ...(text && { c: text }), ...(kids && { k: kids }) });
  }
  return out;
}

/** The position rebuilt from known fields, the start normalised, if every move of the line, every alternative at
 *  its turn, and every move of its tree (whose first line must be the solution) is legal; else null. Comments are
 *  cleaned (commentText). */
function replay(p: unknown): HomeworkPosition | null {
  if (typeof p !== 'object' || p === null) return null;
  const { fen, solution, alts, comment, tree } = p as Record<string, unknown>;
  if (typeof fen !== 'string' || fen.length > 100 || !Array.isArray(solution) || !solution.length || solution.length > MAX_PLIES) return null;
  if (alts !== undefined && (!Array.isArray(alts) || alts.length > solution.length)) return null;
  try {
    const chess = new Chess(fen);
    const start = chess.fen();
    const t = tree === undefined ? undefined : replayTree(new Chess(start), tree);
    if (t === null || (t && lineOf(t).map((n) => n.m).join() !== solution.join())) return null;
    const kept: string[][] = [];
    for (const [i, u] of solution.entries()) {
      if (typeof u !== 'string' || !UCI.test(u)) return null;
      const a: unknown = alts?.[i] ?? [];
      if (!Array.isArray(a) || a.length > MAX_ALTS) return null;
      // the legal moves once per turn, not a board per alternative: a body at the size cap holds thousands
      const legal = a.length ? new Set(chess.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion ?? ''))) : undefined;
      for (const x of a) if (typeof x !== 'string' || !legal!.has(x) || x === u) return null;
      kept.push([...a]);
      play(chess, u);
    }
    const note = commentText(comment);
    return { fen: start, solution: solution as string[], ...(kept.some((a) => a.length) && { alts: kept }), ...(note && { comment: note }), ...(t && { tree: t }) };
  } catch {
    return null;
  }
}

/** Alternatives in raw positions, whatever their shape. */
const altCount = (ps: unknown[]) => ps.reduce<number>((n, p) => {
  const a = (p as { alts?: unknown } | null)?.alts;
  return n + (Array.isArray(a) ? a.reduce<number>((m, x) => m + (Array.isArray(x) ? x.length : 0), 0) : 0);
}, 0);

/** Moves off the first line in raw positions' trees, whatever their shape (counted MAX_PLIES deep; deeper fails the replay). */
const offMain = (x: unknown, main = true, depth = 0): number => (!Array.isArray(x) || depth > MAX_PLIES ? 0
  : x.reduce<number>((s, n, j) => s + Number(!main || j > 0) + offMain((n as { k?: unknown } | null)?.k, main && !j, depth + 1), 0));
const varCount = (ps: unknown[]) => ps.reduce<number>((s, p) => s + offMain((p as { tree?: unknown } | null)?.tree), 0);

/** The coach's tree: the position's own, or (homework from before trees) the solution with its accepted first moves. */
function treeOf(p: HomeworkPosition): HomeworkMove[] {
  if (p.tree) return p.tree;
  const from = (i: number): HomeworkMove[] =>
    [{ m: p.solution[i], ...(i + 1 < p.solution.length && { k: from(i + 1) }) }, ...(p.alts?.[i] ?? []).map((m) => ({ m }))];
  return from(0);
}

/** The tree's moves along `played` (UCI from the position's start); it stops where `played` leaves the tree. */
function walk(p: HomeworkPosition, played: string[]): HomeworkMove[] {
  const out: HomeworkMove[] = [];
  let kids: HomeworkMove[] | undefined = treeOf(p);
  for (const u of played) {
    const n: HomeworkMove | undefined = kids?.find((k) => k.m === u);
    if (!n) break;
    out.push(n);
    kids = n.k;
  }
  return out;
}

export type HomeworkBranch = { line: string[] } | { refuted: string[]; san: string };

/** Your move `uci` after `played` (UCI from the start, along the tree), off the line you are on: one of the coach's
 *  variations there is a line to follow (its moves from here, yours first); one marked ?, ?! or ?? is a refuted try,
 *  with the coach's refutation after it and the whole as marked SAN ("Nf5? Qxg2!"); else undefined. */
export function homeworkBranch(p: HomeworkPosition, played: string[], uci: string): HomeworkBranch | undefined {
  const path = walk(p, played);
  if (path.length < played.length) return undefined;
  const n = (path.length ? path[path.length - 1].k : treeOf(p))?.find((k) => k.m === uci);
  if (!n) return undefined;
  const line = [n, ...lineOf(n.k)];
  if (!REFUTED.has(n.g ?? '')) return { line: line.map((x) => x.m) };
  const c = new Chess(p.fen);
  for (const u of played) play(c, u);
  return { refuted: line.slice(1).map((x) => x.m), san: line.map((x) => play(c, x.m).san + (x.g ?? '')).join(' ') };
}

/** The coach's comments on the last `n` of `played` (UCI from the start, along the tree), in order. */
export const homeworkNotes = (p: HomeworkPosition, played: string[], n: number) =>
  walk(p, played).slice(Math.max(0, played.length - n)).flatMap((x) => x.c ?? []);

/** Homework rebuilt from known fields, every position replayed; null when anything is wrong. */
export function cleanHomework(x: unknown): Homework | null {
  if (typeof x !== 'object' || x === null) return null;
  const { title: t, due, positions } = x as Record<string, unknown>;
  const title = text(t, TITLE_MAX);
  if (!title || (due !== undefined && !isDayKey(due))) return null;
  if (!Array.isArray(positions) || !positions.length || positions.length > MAX_POSITIONS) return null;
  if (altCount(positions) > MAX_SET_ALTS || varCount(positions) > MAX_SET_VAR_MOVES) return null; // before any replay
  const out = positions.map(replay);
  if (out.some((p) => !p)) return null;
  return { title, ...(due ? { due } : {}), positions: out as HomeworkPosition[] };
}

/** The coach's moves as a tree: at your turns up to MAX_ALTS variations, at the opponent's only the line; marks
 *  and comments kept; moves off the first line while `left` allows (past the set's cap, further variations are left out). */
function toTree(kids: PgnMove[], left: { n: number }, yours = true, main = true, depth = 0): HomeworkMove[] {
  const out: HomeworkMove[] = [];
  for (const [j, k] of kids.slice(0, yours ? 1 + MAX_ALTS : 1).entries()) {
    const on = main && !j;
    if (!on && left.n-- <= 0) break;
    const g = GLYPHS[(k.nags ?? []).find((x) => x >= 1 && x <= GLYPHS.length)! - 1];
    const c = commentText(k.comment);
    const rest = depth + 1 < MAX_PLIES ? toTree(k.kids, left, !yours, on, depth + 1) : [];
    out.push({ m: k.uci, ...(g && { g }), ...(c && { c }), ...(rest.length && { k: rest }) });
  }
  return out;
}
/** Whether a tree says no more than its first line. */
const bare = (t: HomeworkMove[]): boolean => t.length === 1 && !t[0].g && !t[0].c && (!t[0].k || bare(t[0].k));

/** The positions in pasted PGN: games are split where a tag line follows a blank line or moves; a game without a [FEN]
 *  tag or moves, or that doesn't parse, is skipped and counted (in `long` when its solution runs past MAX_PLIES). The
 *  mainline is the solution; the variations, marks and comments are its tree (toTree). */
export function parseHomeworkPgn(pgn: string): { positions: HomeworkPosition[]; skipped: number; long: number } {
  const games = pgn.split(/\r?\n[ \t]*\r?\n(?=[ \t]*\[)/).flatMap(splitPgns);
  const positions: HomeworkPosition[] = [];
  let skipped = 0, long = 0;
  for (const g of games) {
    try {
      const pgnTree = parsePgnTree(g);
      const solution: string[] = [];
      for (let kids = pgnTree.kids; kids.length; kids = kids[0].kids) solution.push(kids[0].uci);
      if (pgnTree.headers.FEN && solution.length > MAX_PLIES) { long++; continue; }
      const tree = toTree(pgnTree.kids, { n: MAX_SET_VAR_MOVES - varCount(positions) });
      const p = pgnTree.headers.FEN ? replay({ fen: pgnTree.fen, solution, ...(tree.length && !bare(tree) && { tree }) }) : null;
      if (p) positions.push(p);
      else skipped++;
    } catch {
      skipped++;
    }
  }
  return { positions, skipped, long };
}
