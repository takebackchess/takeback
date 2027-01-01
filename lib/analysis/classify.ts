export type MoveClass = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' | 'missedWin';
export type Score = { cp?: number; mate?: number }; // white POV

/** A missed win that costs this many points of win chance counts, and is signed, as a blunder. */
export const WIN_GONE = 30;

// mate: 0 is unsupported; callers map terminal positions explicitly.
export function winPct(s: Score): number {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * (s.cp ?? 0))) - 1);
}

export function moverWinPct(s: Score, mover: 'w' | 'b'): number {
  const w = winPct(s);
  return mover === 'w' ? w : 100 - w;
}

export function classify(before: number, after: number, played: string, best?: string): MoveClass {
  if (played === best) return 'best';
  if (before >= 90 && after < 70) return 'missedWin';
  const drop = before - after;
  if (drop >= 30) return 'blunder';
  if (drop >= 20) return 'mistake';
  if (drop >= 10) return 'inaccuracy';
  return 'good';
}

export function moveAccuracy(before: number, after: number): number {
  const drop = Math.max(0, before - after);
  // the point back for a move that lost something: at a shallow depth part of a small drop is noise
  return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669 + (drop > 0 ? 1 : 0)));
}

/** How a game's accuracy was counted; raised when the way changes, and freshAccuracy (lib/games.ts) counts older ones again. */
export const ACCURACY_V = 2;

/**
 * Each side's accuracy, as Lichess describes it: the middle of two averages of its moves. One weighs a move by how much
 * the winning chances swing around it, so the easy moves of a lost position count for little; the other (harmonic) is
 * pulled down by the worst moves. `moves` is the whole game in order; chances are the mover's.
 */
export function gameAccuracy(
  moves: { mover: 'w' | 'b'; before: number; after: number }[],
): { white: number; black: number; v: number } {
  const white = (m: { mover: 'w' | 'b' }, p: number) => (m.mover === 'w' ? p : 100 - p);
  const chances = moves.length ? [white(moves[0], moves[0].before), ...moves.map((m) => white(m, m.after))] : [];
  const size = Math.max(2, Math.min(8, Math.floor(moves.length / 10)));
  const swing = (i: number) => {
    const from = Math.max(0, i - size + 2);
    const near = chances.slice(from, from + size);
    const mean = near.reduce((a, b) => a + b, 0) / near.length;
    return Math.min(12, Math.max(0.5, Math.sqrt(near.reduce((a, b) => a + (b - mean) ** 2, 0) / near.length)));
  };
  const side = (c: 'w' | 'b') => {
    let n = 0, sum = 0, weights = 0, inverse = 0;
    moves.forEach((m, i) => {
      if (m.mover !== c) return;
      const a = moveAccuracy(m.before, m.after), w = swing(i);
      n++; sum += a * w; weights += w; inverse += 1 / Math.max(1, a);
    });
    return n ? (sum / weights + n / inverse) / 2 : 100;
  };
  return { white: side('w'), black: side('b'), v: ACCURACY_V };
}
