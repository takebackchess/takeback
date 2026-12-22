import type { GameRow } from '@/lib/types';

const older = (a: GameRow, b: GameRow) => a.date < b.date || (a.date === b.date && a.id < b.id);

/** The next analysed game after `cur` going back in time (by date, then id), or undefined. */
export const nextGame = (games: GameRow[], cur: GameRow): GameRow | undefined =>
  games.reduce<GameRow | undefined>((best, g) => (g.analysis === 'done' && older(g, cur) && (!best || older(best, g)) ? g : best), undefined);
