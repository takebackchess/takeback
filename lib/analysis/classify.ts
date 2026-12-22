export type MoveClass = 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder' | 'missedWin';
export type Score = { cp?: number; mate?: number }; // white POV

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
  return Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * drop) - 3.1669));
}

export function gameAccuracy(
  moves: { mover: 'w' | 'b'; before: number; after: number }[],
): { white: number; black: number } {
  const mean = (c: 'w' | 'b') => {
    const a = moves.filter((m) => m.mover === c).map((m) => moveAccuracy(m.before, m.after));
    return a.length ? a.reduce((x, y) => x + y, 0) / a.length : 100;
  };
  return { white: mean('w'), black: mean('b') };
}
