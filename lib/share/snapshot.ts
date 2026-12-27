// A profile snapshot for a coach (T31): figures only. No games, moves, PGNs, opponent names or Lichess username; the
// player's optional display name is the only free text besides homework titles. No database imports: the server
// route checks snapshots with clean() below.
import { TAGS, type Tag } from '@/lib/analysis/tags';
import { isDayKey } from '@/lib/plan/day';
import type { LedgerRow } from '@/lib/mastery';
import { byGame, gameRates, judgement, leaks as rankLeaks, perTen, selection } from '@/lib/rates';
import type { Drill, ThinkingRow } from '@/lib/thinking';
import type { OpportunityRow } from '@/lib/types';

/** Copies of lib/mastery.ts JUDGEMENTS and lib/thinking.ts DRILLS (snapshot.test.ts checks), without their imports;
 *  JUDGES also keeps 'rating', which links made before games alone decided can carry (lib/mastery.ts verdict). */
export const JUDGES = ['fixed', 'holding', 'better', 'worse', 'same', 'measuring', 'nobase', 'rating'] as const;
export const DRILL_NAMES = ['threat', 'positional', 'defence', 'deep', 'clock', 'compare'] as const;
/** Copies of lib/settings.ts LEVELS and SPEEDS (snapshot.test.ts checks). */
export const LEVEL_NAMES = ['new', 'club', 'strong'] as const;
export const SPEED_NAMES = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;

/** Link limits, shared by the server (lib/server/store.ts) and the pages. */
export const LINK_DAYS = 30;
export const MAX_LINKS = 10; // profile snapshots
export const MAX_HOMEWORK_LINKS = 30;
import { LINK_ID } from './id';
export { LINK_ID };
export const MAX_CREATES_PER_DAY = 20;
export const SHARE_MAX_CHARS = 64_000;
export const NAME_MAX = 40;
export const TITLE_MAX = 80;
const MAX_HOMEWORK = 20;

type Rate = { missed: number; available: number };
type Window = { n: number; pct: number };
/** A homework set's results. `id`: its link, which opens the set, so no snapshot keeps it (links made before 2026-12-25 did); `marks` (links made before them have none): a letter per position, f
 *  solved first try, l solved later, s solution shown, x tried and not solved, - not tried. */
export type HomeworkResult = { id?: string; title: string; due?: string /* YYYY-MM-DD */; total: number; firstTry: number; solved: number; marks?: string };
const MARKS = /^[flsx-]*$/;
const countOf = (marks: string, c: string) => marks.split(c).length - 1;
export type Snapshot = {
  name?: string;
  /** What the figures measure (links made before them have none): the player's level, the speeds counted in stats,
   *  and the dates of the first and last counted game (ms; undated games left out). */
  level?: (typeof LEVEL_NAMES)[number];
  speeds?: (typeof SPEED_NAMES)[number][];
  dates?: { from: number; to: number };
  /** other: judgement errors (rates.ts judgement), of `errors`, all errors; a link made before U3 has no `errors`. */
  stats: { games: number; moves: number; other: number; errors?: number };
  leaks: Tag[]; // worst first, as the profile ranks them (lib/rates.ts leaks on the selection half, none provisional)
  /** Per leak, its misses per 10 games of the selection half (lib/rates.ts perTen), one decimal; links made before have none. */
  perTen?: number[];
  rates: (Rate & { tag: Tag })[]; // per game: games with a chance, and those with a miss (a link made before counted moves)
  ledger: { tag: Tag; before: Rate; since: Rate; rating?: number; judgement: (typeof JUDGES)[number] }[];
  thinking: { drill: Drill; total: number; recent: Window; before: Window; change?: 'up' | 'down' | 'same' }[];
  homework: HomeworkResult[];
};

/** The snapshot from what the profile overview already has (`opps`: every counted speed, as its verdicts read); leaks
 *  follow its list (lib/rates.ts leaks on the selection half: a chance in `minChances` games, a miss, never provisional). Verdicts are stored as they are; the shared page reads them as a
 *  frozen page (lib/mastery.ts verdict), where nothing early reads as progress. */
export function buildSnapshot(p: { games: number; opps: OpportunityRow[]; ledger: LedgerRow[]; thinking: ThinkingRow[]; homework: HomeworkResult[]; name?: string; minChances: number;
  level?: Snapshot['level']; speeds?: Snapshot['speeds'] }): Snapshot {
  const per = gameRates(p.opps);
  const rates = TAGS.map((tag) => ({ tag, ...per[tag] })).filter((r) => r.available > 0);
  const sel = selection(p.opps), selRates = gameRates(sel), selGames = byGame(sel).length;
  const leaks = rankLeaks(selRates, p.minChances).slice(0, 3);
  const name = p.name?.trim().slice(0, NAME_MAX);
  const plain = judgement(p.opps).errors;
  const dates = p.opps.reduce<Snapshot['dates']>((d, o) => (o.undated ? d : { from: Math.min(d?.from ?? o.date, o.date), to: Math.max(d?.to ?? o.date, o.date) }), undefined);
  return {
    ...(name ? { name } : {}),
    ...(p.level && { level: p.level }),
    ...(p.speeds && { speeds: p.speeds }),
    ...(dates && { dates }),
    stats: { games: p.games, moves: p.opps.length, other: plain.missed, errors: plain.available },
    leaks,
    perTen: leaks.map((tag) => Math.round(perTen(selRates[tag], selGames) * 10) / 10),
    rates,
    ledger: p.ledger.map((r) => ({ tag: r.tag, before: r.before, since: r.since, ...(r.rating === undefined ? {} : { rating: r.rating }), judgement: r.judgement })),
    thinking: p.thinking.map((r) => ({ drill: r.drill, total: r.total, recent: r.recent, before: r.before, ...(r.change ? { change: r.change } : {}) })),
    homework: p.homework.slice(0, MAX_HOMEWORK).flatMap((h) => homeworkResult(h) ?? []), // as the server will check it
  };
}

// --- checking what a client sent: only the known fields, in range, are kept ---

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const count = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 1e7;
const oneOf = <T extends string>(list: readonly T[], x: unknown): x is T => typeof x === 'string' && (list as readonly string[]).includes(x);
/** Plain text, trimmed, control characters turned into spaces; undefined when empty or too long. */
export const text = (x: unknown, max: number): string | undefined => {
  if (typeof x !== 'string') return undefined;
  const s = x.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s && s.length <= max ? s : undefined;
};
const rate = (x: unknown): Rate | null => (isObj(x) && count(x.missed) && count(x.available) && x.missed <= x.available ? { missed: x.missed, available: x.available } : null);
const win = (x: unknown): Window | null => (isObj(x) && count(x.n) && count(x.pct) && x.pct <= 100 ? { n: x.n, pct: x.pct } : null);
const time = (x: unknown): x is number => Number.isInteger(x) && Math.abs(x as number) <= 1e13; // a game from before 1970 is negative
/** A homework set's results from known fields, or null. Marks, when there, must agree with the counts. */
function homeworkResult(v: unknown): HomeworkResult | null {
  if (!isObj(v)) return null;
  const title = text(v.title, TITLE_MAX);
  const { id, due, total, firstTry, solved, marks } = v;
  if (!title || !count(total) || !count(firstTry) || !count(solved) || firstTry > solved || solved > total) return null;
  if ((id !== undefined && (typeof id !== 'string' || !LINK_ID.test(id))) || (due !== undefined && !isDayKey(due))) return null;
  if (marks !== undefined && (typeof marks !== 'string' || !MARKS.test(marks) || marks.length !== total
    || countOf(marks, 'f') !== firstTry || countOf(marks, 'f') + countOf(marks, 'l') !== solved)) return null;
  return { title, ...(due !== undefined && { due: due as string }), total, firstTry, solved, ...(marks !== undefined && { marks: marks as string }) };
}

/** Every item kept, or null when one is bad. */
function all<T>(x: unknown, max: number, f: (v: unknown) => T | null): T[] | null {
  if (!Array.isArray(x) || x.length > max) return null;
  const out = x.map(f);
  return out.every((v) => v !== null) ? (out as T[]) : null;
}

/** The snapshot rebuilt from known fields only, or null when anything is missing, unknown or out of range. */
export function cleanSnapshot(x: unknown): Snapshot | null {
  if (!isObj(x) || !isObj(x.stats)) return null;
  const { games, moves, other, errors } = x.stats;
  if (!count(games) || !count(moves) || !count(other) || (errors !== undefined && (!count(errors) || errors < other))) return null;
  if (x.name !== undefined && text(x.name, NAME_MAX) === undefined) return null;
  const leaks = all(x.leaks, 3, (v) => (oneOf(TAGS, v) ? v : null));
  const rates = all(x.rates, TAGS.length, (v) => {
    const r = isObj(v) && oneOf(TAGS, v.tag) ? rate(v) : null;
    return r && isObj(v) ? { tag: v.tag as Tag, ...r } : null;
  });
  const ledger = all(x.ledger, TAGS.length, (v) => {
    if (!isObj(v) || !oneOf(TAGS, v.tag) || !oneOf(JUDGES, v.judgement) || (v.rating !== undefined && !count(v.rating))) return null;
    const before = rate(v.before), since = rate(v.since);
    return before && since ? { tag: v.tag, before, since, ...(v.rating === undefined ? {} : { rating: v.rating as number }), judgement: v.judgement } : null;
  });
  const thinking = all(x.thinking, DRILL_NAMES.length, (v) => {
    if (!isObj(v) || !oneOf(DRILL_NAMES, v.drill) || !count(v.total) || (v.change !== undefined && !oneOf(['up', 'down', 'same'] as const, v.change))) return null;
    const recent = win(v.recent), before = win(v.before);
    return recent && before ? { drill: v.drill, total: v.total, recent, before, ...(v.change ? { change: v.change as 'up' | 'down' | 'same' } : {}) } : null;
  });
  const homework = all(x.homework, MAX_HOMEWORK, homeworkResult);
  const speeds = x.speeds === undefined ? undefined : all(x.speeds, SPEED_NAMES.length, (v) => (oneOf(SPEED_NAMES, v) ? v : null));
  const { level, dates } = x;
  const per = x.perTen === undefined ? undefined : all(x.perTen, 3, (v) => (typeof v === 'number' && v >= 0 && v <= 10 ? v : null));
  if (per === null || (per && per.length !== leaks?.length)) return null;
  if (!leaks || !rates || !ledger || !thinking || !homework || speeds === null || (level !== undefined && !oneOf(LEVEL_NAMES, level))) return null;
  if (dates !== undefined && !(isObj(dates) && time(dates.from) && time(dates.to) && dates.from <= dates.to)) return null;
  const name = text(x.name, NAME_MAX);
  return { ...(name ? { name } : {}), ...(level !== undefined && { level }), ...(speeds && { speeds: [...new Set(speeds)] }),
    ...(isObj(dates) && { dates: { from: dates.from as number, to: dates.to as number } }), ...(per && { perTen: per }), stats: { games, moves, other, ...(errors === undefined ? {} : { errors: errors as number }) }, leaks, rates, ledger, thinking, homework };
}
