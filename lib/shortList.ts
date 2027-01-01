// The Profile page's short list: what goes wrong most often, out of ten games where it could happen.
import type { Tag } from './analysis/tags';
import { gameRates, share, type Rate } from './rates';
import { rankedLeaks } from './skills';
import type { OpportunityRow } from './types';

const SHORT = 5;

/** Every pattern that can be a blind spot: the provisional ones (lib/rates.ts) never are. */
export type ShortTag = Exclude<Tag, 'wrong_trade' | 'pawn_break' | 'allowed_counterplay' | 'passive_piece'>;
export type ShortRow = { tag: ShortTag; rate: Rate; n: number /* games in ten, rounded: 0 = fewer than one */ };

/** The ranked leaks (lib/skills.ts, by what they cost) in the order of how often they happen, the first five.
 *  The plan, the season and the verdicts keep their own order. */
export function shortList(opps: OpportunityRow[]): ShortRow[] {
  const rates = gameRates(opps);
  return (rankedLeaks(opps) as ShortTag[]).map((tag) => ({ tag, rate: rates[tag], n: Math.round(10 * share(rates[tag])) }))
    .sort((a, b) => share(b.rate) - share(a.rate)).slice(0, SHORT);
}
