// Miss rates without database imports, so the share snapshot (lib/share/snapshot.ts) counts the same way as the
// profile. lib/profile.ts re-exports these.
import { TAGS, noPattern, type Tag } from '@/lib/analysis/tags';
import type { OpportunityRow } from '@/lib/types';

export type Rate = { missed: number; available: number };

/** Per row as given: one chance per row. Every rate shown counts games instead (gameRates). */
export function computeRates(rows: OpportunityRow[]): Record<Tag, Rate> {
  const out = Object.fromEntries(TAGS.map((t) => [t, { missed: 0, available: 0 }])) as Record<Tag, Rate>;
  for (const r of rows) {
    for (const t of r.available) out[t].available++;
    for (const t of r.missed) out[t].missed++;
  }
  return out;
}

/** One row per game: a pattern is available in it if it came up at least once, and missed if it was missed at least once. */
export function byGame(rows: OpportunityRow[]): OpportunityRow[] {
  const out = new Map<string, { row: OpportunityRow; available: Set<Tag>; missed: Set<Tag> }>();
  for (const r of rows) {
    const g = out.get(r.gameId) ?? out.set(r.gameId, { row: r, available: new Set(), missed: new Set() }).get(r.gameId)!;
    for (const t of r.available) g.available.add(t);
    for (const t of r.missed) g.missed.add(t);
  }
  return [...out.values()].map(({ row, available, missed }) => ({ ...row, available: [...available], missed: [...missed] }));
}

/**
 * Miss rates per game, "missed in 9 of 30 games": the one count every rate, leak, target, season and snapshot uses.
 * Per move, a pattern that is a chance on every move (hung piece, allowed tactic) would sink below the situational ones.
 */
export const gameRates = (rows: OpportunityRow[]) => computeRates(byGame(rows));

export const share = (r: Rate) => r.missed / r.available;

/** Judgement errors, the errors no tactical or positional tag explains (tags.ts noPattern): `errors`, of all errors;
 *  `games`, the games with one, of all games. */
export function judgement(rows: OpportunityRow[]): { errors: Rate; games: Rate } {
  const bad = rows.filter((r) => r.bad), plain = bad.filter((r) => noPattern(r.missed));
  return { errors: { missed: plain.length, available: bad.length },
    games: { missed: new Set(plain.map((r) => r.gameId)).size, available: new Set(rows.map((r) => r.gameId)).size } };
}

/** V2: the positional tags, until a hand-checked sample shows their detection is right about 70% of the time: shown,
 *  labelled provisional, but never a leak, a target or a season. */
export const PROVISIONAL: ReadonlySet<Tag> = new Set<Tag>(['wrong_trade', 'pawn_break', 'allowed_counterplay', 'passive_piece']);

/** W10: a pattern's misses per 10 of the `games` counted (all of them, not only those it came up in): how often it costs
 *  you a game, which is what the leaks rank by. */
export const perTen = (r: Rate, games: number) => (games ? (r.missed / games) * 10 : 0);

/** The leaks: patterns with a chance in `min` games and a miss, worst first, provisional ones left out. Profile,
 *  targets, plan and season rank with it, on the selection half of the games (`selection`). Worst is the most misses
 *  per 10 counted games (perTen: every pattern over the same games, so the most misses), not the highest miss share,
 *  so missed in 25 of 80 games outranks 4 of 10; equal misses go by share. */
export const leaks = (rates: Record<Tag, Rate>, min: number): Tag[] =>
  TAGS.filter((t) => !PROVISIONAL.has(t) && rates[t].available >= min && rates[t].missed > 0)
    .sort((a, b) => rates[b].missed - rates[a].missed || share(rates[b]) - share(rates[a]));

/**
 * V1: every game falls in one of two halves by a stable hash of its id. The selection half picks the leaks (targets,
 * seasons, the profile's top leak); the measurement half alone gives the baseline a pattern is judged against
 * (lib/skills.ts windows). A pattern picked for looking worst was partly unlucky in the games that picked it; games it
 * wasn't picked on carry no such luck, so a drop from them is not regression to the mean. A split by id rather than by
 * date keeps both halves from the same weeks, so neither is from a stronger or weaker period.
 */
export function measured(gameId: string): boolean {
  let h = 0x811c9dc5; // FNV-1a, then murmur3's finaliser, so ids that differ in one character (pgn-1, pgn-2) still mix
  for (let i = 0; i < gameId.length; i++) h = Math.imul(h ^ gameId.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) & 1) === 1;
}
/** The games (their rows) in the selection half: what the leaks are ranked on. */
export const selection = (rows: OpportunityRow[]) => rows.filter((r) => !measured(r.gameId));

const WILSON_80 = 1.2816; // the two-sided 80% interval

/** The 80% Wilson interval of a miss rate: where the true rate most likely lies, given this few games. */
export function wilson({ missed, available: n }: Rate): [number, number] {
  const z2 = WILSON_80 ** 2, p = missed / n, d = 1 + z2 / n;
  const mid = (p + z2 / (2 * n)) / d, half = (WILSON_80 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}
