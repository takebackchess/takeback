import { Chess } from 'chess.js';
import type { ExplorerResult } from '@/lib/types';

export interface GapGame { id: string; userColor: 'w' | 'b'; result: '1-0' | '0-1' | '1/2-1/2'; sans: string[] }
export interface Gap { gameId: string; ply: number /* 1-based */; fen: string; played: string; masters: string[]; yourScore: number }
export interface GapGroup { fen: string; ply: number; count: number; avgScore: number; played: string[]; masters: string[]; gameIds: string[] }

const MAX_PLY = 30;
const theoryMoves = (r: ExplorerResult) => r.moves.filter((m) => m.games >= 3);

function score(result: GapGame['result'], color: 'w' | 'b'): number {
  if (result === '1/2-1/2') return 0.5;
  return (result === '1-0') === (color === 'w') ? 1 : 0;
}

/** Ruling 4: your first move that leaves master theory from an in-theory position. Stores nothing, so a rejected run can simply be repeated. */
export async function findGap(game: GapGame, lookup: (fen: string) => Promise<ExplorerResult>): Promise<Gap | null | 'opponent'> {
  const chess = new Chess();
  for (let i = 0; i < Math.min(MAX_PLY, game.sans.length); i++) {
    const fen = chess.fen();
    const r = await lookup(fen);
    if (r.total < 5) return null; // theory ran out without anyone leaving it
    const san = game.sans[i];
    const theory = theoryMoves(r);
    if (!theory.some((m) => m.san === san)) {
      if (chess.turn() !== game.userColor) return 'opponent';
      const masters = [...theory].sort((a, b) => b.games - a.games).slice(0, 3).map((m) => m.san);
      return { gameId: game.id, ply: i + 1, fen, played: san, masters, yourScore: score(game.result, game.userColor) };
    }
    chess.move(san);
  }
  return null;
}

/** Same position across games: most frequent first, then the worst average score. */
export function groupGaps(gaps: Gap[]): GapGroup[] {
  const by = new Map<string, Gap[]>();
  // same key as the explorer cache: transpositions differ only in the move counters
  const key = (fen: string) => fen.split(' ').slice(0, 4).join(' ');
  for (const g of gaps) by.set(key(g.fen), [...(by.get(key(g.fen)) ?? []), g]);
  return [...by.values()]
    .map((gs) => ({
      fen: gs[0].fen,
      ply: gs[0].ply,
      count: gs.length,
      avgScore: gs.reduce((s, g) => s + g.yourScore, 0) / gs.length,
      played: [...new Set(gs.map((g) => g.played))],
      masters: gs[0].masters,
      gameIds: gs.map((g) => g.gameId),
    }))
    .sort((a, b) => b.count - a.count || a.avgScore - b.avgScore);
}
