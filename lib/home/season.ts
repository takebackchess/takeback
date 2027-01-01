import type { Tag } from '@/lib/analysis/tags';
import { byGame } from '@/lib/rates';
import { dayKey, type DayRow } from '@/lib/session';
import type { OpportunityRow } from '@/lib/types';

// The overview's season sheet (components/overview): the week's wall chart and the patterns against the recent games.

/** A day of the week: its rounds on Today, and its minutes as the Plan page counts them. */
export type WeekRow = DayRow & { min: number };
/** Monday to Sunday of the week `now` falls in, each day with its rounds from the stored rows and its minutes from
 *  lib/plan/week.ts loadWeekDays (neither: not played). */
export function weekOf(now: number, rows: DayRow[], work: { day: string; ms: number }[]): WeekRow[] {
  const d = new Date(now), back = (d.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => {
    const day = dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - back + i, 12).getTime());
    return { day, rounds: rows.find((r) => r.day === day)?.rounds ?? [], min: Math.floor((work.find((w) => w.day === day)?.ms ?? 0) / 60_000) };
  });
}

/** 1: the pattern came up in the game and was handled; 0: missed; undefined: it did not come up. */
export type Cell = 1 | 0 | undefined;

/** You against your patterns: the newest `n` games in which one of `tags` came up (oldest first, as a crosstable reads),
 *  and a row a tag with a cell a game. Undated games only fill up the rest, as in lib/skills.ts recentGames. */
export function patternGrid(opps: OpportunityRow[], tags: Tag[], n = 10) {
  const games = byGame(opps).filter((g) => tags.some((t) => g.available.includes(t)))
    .sort((a, b) => Number(!!a.undated) - Number(!!b.undated) || b.date - a.date).slice(0, n).reverse();
  return {
    games: games.map((g) => ({ id: g.gameId, date: g.date, ...(g.undated ? { undated: true } : {}) })),
    rows: tags.map((tag) => ({ tag, cells: games.map((g): Cell => (g.missed.includes(tag) ? 0 : g.available.includes(tag) ? 1 : undefined)) })),
  };
}
