import type { Tag } from '@/lib/analysis/tags';
import { wilson, type Rate } from '@/lib/rates';
import { datedGames, MIN_GAMES } from '@/lib/skills';
import type { OpportunityRow } from '@/lib/types';

/** The window: as many games as the ledger wants on each side before it judges a pattern (lib/skills.ts MIN_GAMES). */
export const WINDOW = MIN_GAMES;

export type RollingPoint = {
  game: number /* 1-based, counting only the games with a chance at the pattern */; date: number /* that game's */;
  rate: Rate /* over it and the size - 1 games with a chance before it */; range: [number, number] /* 80% (wilson) */;
};

/**
 * The miss rate over every run of `size` games in a row with a chance at `tag`, oldest first: one point per such game
 * from the size-th on, counted per game as everywhere (lib/rates.ts byGame), with its 80% range. Empty below `size`
 * games: a rate on fewer is noise. Undated games are left out, as they have no place in the order.
 */
export function rolling(opps: OpportunityRow[], tag: Tag, size = WINDOW): RollingPoint[] {
  const games = datedGames(opps).filter((g) => g.available.includes(tag)).reverse();
  const miss = games.map((g) => (g.missed.includes(tag) ? 1 : 0));
  const out: RollingPoint[] = [];
  let missed = 0;
  games.forEach((g, i) => {
    missed += miss[i] - (i >= size ? miss[i - size] : 0);
    if (i < size - 1) return;
    const rate = { missed, available: size };
    out.push({ game: i + 1, date: g.date, rate, range: wilson(rate) });
  });
  return out;
}

/** The points that end a block of `size` games that don't overlap, counted back from the newest, newest first: the
 *  chart's table, where every game counts once. */
export const blocks = (points: RollingPoint[], size = WINDOW) =>
  points.filter((p) => (points[points.length - 1].game - p.game) % size === 0).reverse();
