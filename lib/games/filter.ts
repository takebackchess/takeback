import { SPEEDS, statSpeed, type Speed } from '@/lib/settings';
import { againstBot } from '@/lib/names';
import { gameSpeed } from '@/lib/stats';
import type { GameRow } from '@/lib/types';

export const COLORS = ['white', 'black'] as const;
export const RESULTS = ['win', 'draw', 'loss'] as const;
export type GameFilter = { speed?: Speed; color?: GameRow['userColor']; result?: (typeof RESULTS)[number]; opening?: string;
  structure?: string /* `${kind}.${who}` of GameRow.structure, from the profile's structure table */; event?: string };

/** A PGN tag's value to keep or show (Event, Round, TimeControl): '?' (unknown) and '-' (none) are nothing; the row
 *  may come from sync, so anything but text is nothing too. */
export const tagValue = (v: unknown) => { const s = typeof v === 'string' ? v.trim() : ''; return s && s !== '?' && s !== '-' ? s : undefined; };

/** The game from your side; undefined for an unfinished game ('*'). */
export const outcome = (g: GameRow) =>
  g.result === '*' ? undefined : g.result === '1/2-1/2' ? 'draw' : g.result === (g.userColor === 'white' ? '1-0' : '0-1') ? 'win' : 'loss';

/** A PGN result for display, as printed: 1–0, 0–1, ½–½ (en dash); '*' and anything else unchanged. */
export const formatResult = (r: string) => (r === '1/2-1/2' ? '½–½' : r === '1-0' ? '1–0' : r === '0-1' ? '0–1' : r);

const pick = <T extends string>(list: readonly T[], v: string | null) => list.find((x) => x === v);

/** Reads the filter from the URL query, dropping anything unknown. */
export const parseFilter = (p: URLSearchParams): GameFilter => ({
  speed: pick(SPEEDS, p.get('speed')),
  color: pick(COLORS, p.get('color')),
  result: pick(RESULTS, p.get('result')),
  opening: p.get('opening') || undefined,
  structure: p.get('structure') || undefined,
  event: p.get('event') || undefined,
});

export const filterQuery = (f: GameFilter) =>
  new URLSearchParams(Object.entries(f).filter((e): e is [string, string] => !!e[1])).toString();

export function filterGames<T extends { g: GameRow; opening?: string }>(rows: T[], f: GameFilter): T[] {
  return rows.filter(({ g, opening }) =>
    (!f.speed || statSpeed(g.speed) === f.speed) && (!f.color || g.userColor === f.color)
    && (!f.result || outcome(g) === f.result) && (!f.opening || opening === f.opening)
    && (!f.structure || (!!g.structure && `${g.structure.kind}.${g.structure.who}` === f.structure))
    && (!f.event || tagValue(g.event) === f.event));
}

/** Newest first, as the list is read; games of one date (an over-the-board PGN gives the day only) by round, the later
 *  round first ("10" before "9", "3.2" before "3.1"). */
export function newestFirst<T extends { g: GameRow }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => b.g.date - a.g.date || (tagValue(b.g.round) ?? '').localeCompare(tagValue(a.g.round) ?? '', 'en', { numeric: true }));
}

/** The games list's groups, in order: online games by speed, imported PGN files (over the board, or exports), then the
 *  games played here against a bot. */
export const GROUPS = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence', 'other', 'imported', 'bot'] as const;
export type Group = (typeof GROUPS)[number];
export const gameGroup = (g: Pick<GameRow, 'source' | 'speed' | 'timeControl' | 'event'>): Group =>
  againstBot(g) ? 'bot' : g.source === 'pgn' ? 'imported' : gameSpeed(g) ?? 'other';

/** How many rows the list draws at first, and how many more a press adds: a thousand at once froze the page. */
export const PAGE = 100;
/** The list's groups with every row they hold (`all`: the score and the numbers count these) and those drawn: the
 *  newest PAGE of the whole list, then what was asked for in that group. `rows` come newest first. */
export function groupRows<T extends { g: GameRow }>(rows: T[], more: Partial<Record<Group, number>> = {}): { group: Group; all: T[]; drawn: T[] }[] {
  const first = new Set(rows.slice(0, PAGE));
  return GROUPS.map((group) => {
    const all = rows.filter((r) => gameGroup(r.g) === group);
    return { group, all, drawn: all.slice(0, all.filter((r) => first.has(r)).length + (more[group] ?? 0)) };
  }).filter(({ all }) => all.length);
}
