import type { T } from '@/lib/i18n/t';
import type { Score } from './classify';

const MINUS = '−';

/** An engine score, White's view, as a player reads it: +1.3, −0.4, 0.0, #3, #−2. */
export function formatScore(s: Score): string {
  if (s.mate !== undefined) return `#${s.mate < 0 ? MINUS : ''}${Math.abs(s.mate)}`;
  const v = Math.round((s.cp ?? 0) / 10) / 10;
  return v === 0 ? '0.0' : `${v > 0 ? '+' : MINUS}${Math.abs(v).toFixed(1)}`;
}

/** The same score from one player's own side, and saying so: with the black pieces "+5.5" for White is "−5.5 for you". */
export const yourScore = ({ cp, mate }: Score, side: 'w' | 'b' | 'white' | 'black', t: T) => {
  const sign = side[0] === 'w' ? 1 : -1;
  return t('puzzles.scoreForYou', { score: formatScore({ cp: cp && cp * sign, mate: mate && mate * sign }) });
};
