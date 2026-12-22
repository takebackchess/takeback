import type { Score } from './classify';

const MINUS = '−';

/** An engine score, White's view, as a player reads it: +1.3, −0.4, 0.0, #3, #−2. */
export function formatScore(s: Score): string {
  if (s.mate !== undefined) return `#${s.mate < 0 ? MINUS : ''}${Math.abs(s.mate)}`;
  const v = Math.round((s.cp ?? 0) / 10) / 10;
  return v === 0 ? '0.0' : `${v > 0 ? '+' : MINUS}${Math.abs(v).toFixed(1)}`;
}
