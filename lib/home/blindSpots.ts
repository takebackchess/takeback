import type { Tag } from '@/lib/analysis/tags';
import { gameRates, leaks } from '@/lib/rates';
import { rankedLeaks, recentGames } from '@/lib/skills';
import type { OpportunityRow } from '@/lib/types';

export type Spot = { tag: Tag; missed: number; games: number /* games it came up in, of all of them, as the profile counts */ };

/** The home page's blind spots: the patterns missed most often over the recentGames, worst first, as the
 *  profile's and the plan's leaks rank them (lib/skills.ts rankedLeaks; provisional tags left out). Before any pattern has the
 *  games to be ranked there (`early`), one chance is enough: it is a count, not a rate, and no blind spot yet. */
export function blindSpots(opps: OpportunityRow[], n = 5): { early: boolean; spots: Spot[] } {
  const rates = gameRates(opps);
  const ranked = rankedLeaks(opps);
  return { early: !ranked.length, spots: (ranked.length ? ranked : leaks(gameRates(recentGames(opps)), 1)).slice(0, n).map((tag) => ({ tag, missed: rates[tag].missed, games: rates[tag].available })) };
}
