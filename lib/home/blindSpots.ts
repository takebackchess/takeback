import type { Tag } from '@/lib/analysis/tags';
import { gameRates, leaks } from '@/lib/rates';
import { rankedLeaks, recentGames } from '@/lib/skills';
import type { OpportunityRow } from '@/lib/types';

export type Spot = { tag: Tag; missed: number; games: number /* games it came up in */ };

/** The home page's blind spots: the patterns missed most often over the recentGames, worst first, as the
 *  profile's and the plan's leaks rank them (lib/skills.ts rankedLeaks; provisional tags left out). Before any pattern has the
 *  games to be ranked there, one chance is enough: it is a count, not a rate. */
export function blindSpots(opps: OpportunityRow[], n = 5): { games: number; spots: Spot[] } {
  const recent = recentGames(opps);
  const rates = gameRates(recent);
  const ranked = rankedLeaks(opps);
  return { games: recent.length, spots: (ranked.length ? ranked : leaks(rates, 1)).slice(0, n).map((tag) => ({ tag, missed: rates[tag].missed, games: rates[tag].available })) };
}
