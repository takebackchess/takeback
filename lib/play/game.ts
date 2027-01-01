// Pure game state for a game against a bot: chess.js decides legality and every ending.
import { Chess, DEFAULT_POSITION } from 'chess.js';
import { tryMove } from '@/lib/puzzles/line';
import type { T } from '@/lib/i18n/t';
import { plain } from '@/lib/i18n/format';
import { validateFen } from '@/lib/engine/uci';

export type Side = 'w' | 'b';
export type GameState = {
  fen: string;
  moves: string[]; // SAN
  status: 'playing' | 'checkmate' | 'stalemate' | 'draw' | 'resigned';
  winner?: Side;
  reason?: string;
  start?: string; // starting FEN when not the standard position
};

export const newGame = (start?: string): GameState => ({ fen: start ?? DEFAULT_POSITION, moves: [], status: 'playing', ...(start ? { start } : {}) });

/** A ?fen= start position: valid and with a move to play, else null (the normal start). */
export function fenParam(raw: string | null | undefined): string | null {
  const fen = raw?.trim();
  if (!fen || !validateFen(fen)) return null;
  try {
    return new Chess(fen).isGameOver() ? null : fen;
  } catch {
    return null;
  }
}

/** The number before the i-th move: "12. " for white, "12... " for black's first move, else "". */
export function moveNumber(s: GameState, i: number): string {
  const f = (s.start ?? DEFAULT_POSITION).split(' ');
  const j = i + (f[1] === 'b' ? 1 : 0);
  const n = (Number(f[5]) || 1) + Math.floor(j / 2);
  return j % 2 === 0 ? `${n}. ` : i === 0 ? `${n}... ` : '';
}

function replay(s: GameState): Chess {
  const c = new Chess(s.start ?? DEFAULT_POSITION);
  for (const m of s.moves) c.move(m);
  return c;
}

/** SAN or UCI (e2e4, e7e8q) → SAN of the legal move, or null (lib/puzzles/line.ts tryMove). */
export function toSan(fen: string, text: string): string | null {
  try { return tryMove(new Chess(fen), text)?.san ?? null; } catch { return null; /* a bad position */ }
}

/** A promotion typed without its piece, with a queen: the example "Which piece?" gives. Null when it is something else. */
export const asQueen = (fen: string, text: string) => toSan(fen, `${text.trim().replace(/[+#]$/, '')}=Q`);

/** The last move's two squares, for the board's yellow. */
export function lastMove(s: GameState): [string, string] | undefined {
  const m = replay(s).history({ verbose: true }).at(-1);
  return m && [m.from, m.to];
}

/** Plays legal SAN moves; a finished game is returned unchanged. Throws on an illegal move. The game so far is replayed
 *  once, however many moves follow (238). */
export function apply(s: GameState, ...sans: string[]): GameState {
  if (s.status !== 'playing') return s;
  const c = replay(s);
  for (const san of sans) if (s.status === 'playing') s = after(s, c, san);
  return s;
}

function after(s: GameState, c: Chess, san: string): GameState {
  const m = c.move(san);
  const next: GameState = { ...s, fen: c.fen(), moves: [...s.moves, m.san] };
  if (c.isCheckmate()) return { ...next, status: 'checkmate', winner: m.color };
  if (c.isStalemate()) return { ...next, status: 'stalemate' };
  const reason = c.isThreefoldRepetition() ? 'threefold repetition'
    : c.isInsufficientMaterial() ? 'insufficient material'
    : c.isDrawByFiftyMoves() ? 'the fifty-move rule' : undefined;
  return reason ? { ...next, status: 'draw', reason } : next;
}

export const resign = (s: GameState, side: Side): GameState =>
  s.status === 'playing' ? { ...s, status: 'resigned', winner: side === 'w' ? 'b' : 'w' } : s;

export const turn = (s: GameState): Side => (s.fen.split(' ')[1] as Side);

const DRAWS = { 'threefold repetition': 'play.result.threefold', 'insufficient material': 'play.result.insufficient', 'the fifty-move rule': 'play.result.fifty' } as const;

export function resultText(s: GameState, you: Side, t: T): string {
  switch (s.status) {
    case 'checkmate': return t(s.winner === you ? 'play.result.mateWon' : 'play.result.mateLost');
    case 'stalemate': return t('play.result.stalemate');
    case 'draw': return t(DRAWS[s.reason as keyof typeof DRAWS]);
    case 'resigned': return t(s.winner === you ? 'play.result.theyResigned' : 'play.result.youResigned');
    default: return '';
  }
}

export function pgn(s: GameState, white: string, black: string, tags: Record<string, string> = {}): string {
  const c = replay(s);
  for (const [k, v] of Object.entries(tags)) c.setHeader(k, v);
  c.setHeader('White', white);
  c.setHeader('Black', black);
  c.setHeader('Result', s.status === 'playing' ? '*' : s.winner ? (s.winner === 'w' ? '1-0' : '0-1') : '1/2-1/2');
  return plain(c.pgn()); // for the clipboard: names as typed, without direction marks
}
