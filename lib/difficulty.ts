import { CELLS, MIN_MOVES, type ClockCell, type ClockCells } from '@/lib/clock';
import { wilson } from '@/lib/rates';

export type PaceRow = ClockCell & { rate?: number; range?: [number, number] };

/**
 * Did the time go where the positions were hard? The four cells (hard or easy position, played fast or not: gathered
 * per game by lib/clock.ts clockSplit) with an error rate and its 80% range once a cell has MIN_MOVES moves, and the
 * two findings a player can act on: `rushed`, the share of hard positions played fast, and `lingered`, the share of
 * the counted clock that went into easy positions played slowly. Each is undefined until its cell has MIN_MOVES.
 */
export function timeTable(cells: ClockCells): Record<typeof CELLS[number], PaceRow> & { rushed?: number; lingered?: number } {
  // shortcut: the range treats moves as independent, and moves of one game are not, so it is the narrowest honest range; count per game if it misleads
  const row = (c: ClockCell): PaceRow => (c.moves < MIN_MOVES ? c : { ...c, rate: c.errors / c.moves, range: wilson({ missed: c.errors, available: c.moves }) });
  const { hardFast, hardSlow, easySlow } = cells;
  const totalMs = CELLS.reduce((a, k) => a + cells[k].totalMs, 0);
  return {
    ...(Object.fromEntries(CELLS.map((k) => [k, row(cells[k])])) as Record<typeof CELLS[number], PaceRow>),
    ...(hardFast.moves >= MIN_MOVES && { rushed: hardFast.moves / (hardFast.moves + hardSlow.moves) }),
    ...(easySlow.moves >= MIN_MOVES && totalMs > 0 && { lingered: easySlow.totalMs / totalMs }),
  };
}
