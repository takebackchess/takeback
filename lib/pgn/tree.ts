import { Chess } from 'chess.js';
import { plainMoves } from '@/lib/pgn/signs';

// One PGN game as a move tree, variations (RAV) included: chess.js reads only the main line.
// Read: tag pairs, {comments} (with [%…] commands dropped), ; comments, %-escaped lines, NAGs ($n, and the !, ?, !!, ??,
// !?, ?! glyphs as $1–$6, kept per move), move numbers, results, 0-0 castling, and a [FEN] start. Not read: several
// games at once (split them with splitPgns), null moves ("--"), and chess variants. A comment before a game's or a variation's first move goes to that move.
export type PgnMove = { san: string; uci: string; fen: string /* before the move */; after: string; comment?: string;
  nags?: number[] /* as written, glyphs as their NAG: ! 1, ? 2, !! 3, ?? 4, !? 5, ?! 6 */; kids: PgnMove[] };
export type PgnTree = { headers: Record<string, string>; fen: string /* the start */; kids: PgnMove[] };

/** Thrown at the first move that can't be played, with the move as written. */
export class PgnMoveError extends Error {
  constructor(public san: string) { super(`illegal move ${san}`); }
}

const TOKEN = /\{([^}]*)\}|;[^\n]*|\$\d+|[()]|\d+\.(?:\.\.)?|\.\.\.|1-0|0-1|1\/2-1\/2|\*|[^\s(){};$]+/g;
const GLYPH = new Map(['!', '?', '!!', '??', '!?', '?!'].map((g, i) => [g, i + 1]));
const clean = (c: string) => c.replace(/\[%[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

export function parsePgnTree(pgn: string): PgnTree {
  const headers: Record<string, string> = {};
  const body = pgn.replace(/^%.*$/gm, '').replace(/^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm, (_, k: string, v: string) => {
    headers[k] = v.replace(/\\(.)/g, '$1');
    return '';
  }).replace(/\{[^}]*\}|;[^\n]*|[^{;]+/g, (s) => (/^[{;]/.test(s) ? s : plainMoves(s)));
  const fen = headers.FEN ?? new Chess().fen();
  const root: PgnTree = { headers, fen, kids: [] };
  type At = { kids: PgnMove[]; after: string };
  const start: At = { kids: root.kids, after: fen };
  let at: At = start; // the position the next move is played from
  let prev: At | undefined; // the position before `at`'s move: where a variation starts
  let pending = ''; // a comment waiting for the next move
  let fresh = true; // no move yet in this game or variation
  const stack: { at: At; prev?: At }[] = [];
  const note = (n: PgnMove, c: string) => { if (c) n.comment = n.comment ? `${n.comment} ${c}` : c; };
  const mark = (n: PgnMove, x: number | undefined) => { if (x && !n.nags?.includes(x)) (n.nags ??= []).push(x); };

  for (const [tok, comment] of body.matchAll(TOKEN)) {
    if (comment !== undefined) {
      const c = clean(comment);
      if (!fresh) note(at as PgnMove, c);
      else pending = `${pending} ${c}`.trim();
    } else if (tok === '(') {
      if (!prev) throw new PgnMoveError('(');
      stack.push({ at, prev });
      at = prev;
      prev = undefined;
      fresh = true;
    } else if (tok === ')') {
      const s = stack.pop();
      if (!s) throw new PgnMoveError(')');
      ({ at, prev } = s);
      fresh = false;
    } else if (tok[0] === '$' || GLYPH.has(tok)) {
      if (!fresh) mark(at as PgnMove, GLYPH.get(tok) ?? Number(tok.slice(1)));
    } else if (!/^[a-hKQRBNO0]/.test(tok) || /^\d+\.|^(?:1-0|0-1|1\/2-1\/2)$/.test(tok)) {
      continue; // move numbers, results, ; comments and evaluation signs (±, =)
    } else {
      const glyph = /[!?]+$/.exec(tok)?.[0];
      const san = tok.replace(/[!?]+$/, '').replace(/^0-0-0/, 'O-O-O').replace(/^0-0/, 'O-O');
      let m;
      try { m = new Chess(at.after).move(san); } catch { throw new PgnMoveError(tok); }
      let n = at.kids.find((k) => k.san === m.san); // the same move twice (a repeated trunk) is one node
      if (!n) at.kids.push(n = { san: m.san, uci: m.from + m.to + (m.promotion ?? ''), fen: m.before, after: m.after, kids: [] });
      if (pending) { note(n, pending); pending = ''; }
      if (glyph) mark(n, GLYPH.get(glyph));
      prev = at;
      at = n;
      fresh = false;
    }
  }
  if (stack.length) throw new PgnMoveError('(');
  return root;
}
