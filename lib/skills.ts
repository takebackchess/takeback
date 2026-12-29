import { noPattern, TAGS, TAG_DRILL, TAG_THEMES, type Tag } from '@/lib/analysis/tags';
import { eloUpdate } from '@/lib/puzzles/rating';
import { byGame, gameRates, leaks, measured, selection, share, type Rate } from '@/lib/rates';
import type { AttemptRow, OpportunityRow } from '@/lib/types';

export { wilson } from '@/lib/rates';

// the baseline: the last this-many games with a chance at a pattern before its training (or season) began, so games
// from a weaker period long ago can't read as progress; only games of the measurement half (lib/rates.ts measured)
export const RECENT_GAMES = 30;
export const MIN_ATTEMPTS = 10; // a theme rating on fewer attempts is still mostly the overall rating it started from: not shown
export const MIN_CHANCES = 10; // games with a chance before a miss rate counts (ruling 8)
export const SETTLE_DAYS = 7; // only games played this long after training began show what the training did
const DAY = 864e5;

export const tagsOf = (themes: string[]) => TAGS.filter((t) => TAG_THEMES[t].some((th) => themes.includes(th)));
// a drill of a pattern's own (TAG_DRILL) records its attempts under the drill's name
export const drillTags = (mode: AttemptRow['mode']) => TAGS.filter((t) => TAG_DRILL[t] === mode);

/** Replays eloUpdate per tag over the attempts that carry a puzzle rating and themes (database puzzles; older attempts stored neither). */
export function themeRatings(attempts: AttemptRow[]): Partial<Record<Tag, { rating: number; n: number }>> {
  const out: Partial<Record<Tag, { rating: number; n: number }>> = {};
  let was: number | undefined; // the overall rating after the attempt before
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    // no puzzle lifts it by more than 40: your first import did (lib/import/calibrate.ts), and the themes begun from the old guess go with it
    if (was !== undefined && a.ratingBefore !== undefined && a.ratingBefore - was > 40) for (const x of Object.values(out)) x.rating += a.ratingBefore - was;
    was = a.ratingAfter ?? was;
    if (a.puzzleRating === undefined || !a.themes) continue;
    for (const t of tagsOf(a.themes)) {
      // a theme starts from the overall puzzle rating the player had at its first attempt
      const cur = out[t] ?? { rating: a.ratingBefore ?? 1500, n: 0 };
      out[t] = { rating: eloUpdate(cur.rating, a.puzzleRating, a.solved, cur.n), n: cur.n + 1 };
    }
  }
  return out;
}

// The ledger's thresholds (lib/mastery.ts ledger), in games with a chance (lib/profile.ts byGame)
export const MIN_GAMES = 20; // on each side, before "fixed" or "worse": the one look, at the first this-many since
export const CONFIRM_GAMES = MIN_GAMES + 10; // a drop seen at the look must still pass here before it reads as fixed
export const MIN_SINCE = 10; // since training, before "early: lower so far"
export const Z_90 = 1.2816; // a one-sided two-proportion test at 90% confidence

// trained on purpose: puzzles picked for the pattern. A rated puzzle that happens to carry the theme is not training.
const DELIBERATE: ReadonlySet<AttemptRow['mode']> = new Set<AttemptRow['mode']>(['targeted', 'theme']);

/** Per pattern, when its cards in a drill that keeps cards, not attempts, were last played (lib/plan/starts.ts drillWork). */
export type CardWork = Partial<Record<Tag, number[]>>;

/**
 * The patterns trained on purpose, and when that began: the first targeted or theme puzzle on one of its themes, or
 * the day the plan first targeted it (`planned`, lib/plan/starts.ts), whichever came first, but never before the
 * first import. `work`: those puzzles, plus attempts in its own drill (TAG_DRILL) and its `cards` played from its
 * planned start on. A drill of its own never starts training by itself: the plan rotates those drills (and offers the
 * syllabus) every day whatever it targets, so before the plan targets the pattern its drill is general practice.
 */
export function trainingStarts(attempts: AttemptRow[], imported: number, planned: Partial<Record<Tag, number>> = {}, cards: CardWork = {}): Partial<Record<Tag, { start: number; work: number }>> {
  const out: Partial<Record<Tag, { start: number; work: number }>> = {};
  for (const [t, at] of Object.entries(planned) as [Tag, number][]) out[t] = { start: at, work: 0 };
  const targeted = (t: Tag, at: number) => planned[t] !== undefined && at >= planned[t]!;
  for (const a of attempts) {
    if (DELIBERATE.has(a.mode)) {
      for (const t of tagsOf(a.themes ?? [])) out[t] = { start: Math.min(out[t]?.start ?? Infinity, a.at), work: (out[t]?.work ?? 0) + 1 };
    } else {
      // a drill shared by several patterns (positional) credits only the tag its position carried
      const ts = drillTags(a.mode);
      for (const t of ts) if (targeted(t, a.at) && (ts.length === 1 || a.tag === t)) out[t]!.work++;
    }
  }
  for (const [t, times] of Object.entries(cards) as [Tag, number[]][]) for (const at of times) if (targeted(t, at)) out[t]!.work++;
  for (const v of Object.values(out)) v.start = Math.max(imported, v.start);
  return out;
}

/** A test on the first games since: their rate and the control over the same weeks (firstGames). */
export type Look = { rate: Rate; control: number };
export type Transfer = { earlier: Rate; recent: Rate; since: number /* when training on the tag began */; work: number;
  control: number /* the untrained patterns' average drop over the same windows (drift) */;
  looks: [Look, Look] /* at the first MIN_GAMES and CONFIRM_GAMES games since */ };

/** Games (byGame rows) newest first, without the undated: a game with no date can't say when it was played. */
export const datedGames = (opps: OpportunityRow[]) => byGame(opps.filter((o) => !o.undated)).sort((a, b) => b.date - a.date);

/** The last RECENT_GAMES games of the selection half (byGame rows), newest first; undated ones only fill up the rest. */
export const recentGames = (opps: OpportunityRow[]) => byGame(selection(opps))
  .sort((a, b) => Number(!!a.undated) - Number(!!b.undated) || b.date - a.date).slice(0, RECENT_GAMES);

/** Your worst patterns, worst first: the one ranking home, the plan, the profile and the puzzles share. Most missed in
 *  recentGames, so a weakness from long ago doesn't stay on top; with a chance in MIN_CHANCES games of any age. */
export function rankedLeaks(opps: OpportunityRow[]): Tag[] {
  const ever = gameRates(selection(opps));
  return leaks(gameRates(recentGames(opps)), 1).filter((t) => ever[t].available >= MIN_CHANCES);
}

export const PACE_WEEKS = 26;
export const FAR_WEEKS = 13; // a date further off than about three months is a guess: say it in games instead
export const FIRM_GAMES = 5; // and so is one resting on fewer games with the pattern in the pace's weeks
/** `week`: games with a chance at a pattern a week; `share`: of all your games in the same weeks; `games`: how many. */
export type Pace = { week: number; share: number; games: number };
/** Your pace at a pattern (`games`: datedGames, newest first) over the PACE_WEEKS weeks up to `now`, or since your
 *  first game if that is less (a week at least), so a weekend event or a quiet month moves it little. */
export function pace(games: OpportunityRow[], tag: Tag, now: number): Pace {
  const from = Math.max(now - PACE_WEEKS * 7 * DAY, games.at(-1)?.date ?? now);
  const all = games.filter((g) => g.date >= from && g.date <= now), n = all.filter((g) => g.available.includes(tag)).length;
  return { week: n / Math.max(1, (now - from) / (7 * DAY)), share: all.length ? n / all.length : 0, games: n };
}

/** `more` games with a chance at a pattern at pace `p`: in weeks, and in your games of any kind (`mine`). `dated`:
 *  near and firm enough to say as a time (FAR_WEEKS, FIRM_GAMES). undefined: none in the pace's weeks, no estimate. */
export const toGoAt = (more: number, p: Pace) =>
  p.games ? { weeks: more / p.week, mine: Math.ceil(more / p.share), dated: p.games >= FIRM_GAMES && more / p.week <= FAR_WEEKS } : undefined;

/**
 * A pattern's miss rate in `games` (datedGames, newest first) over the last RECENT_GAMES games of the measurement half
 * (lib/rates.ts measured) with a chance at it before `before` (earlier), and over all the games from `from` up to
 * `to` (recent): the leaks were picked on the other half, so the baseline carries none of the bad luck that picked them.
 */
export function windows(games: OpportunityRow[], tag: Tag, before: number, from: number, to = Infinity, half = true): { earlier: Rate; recent: Rate } {
  const earlier = { missed: 0, available: 0 }, recent = { missed: 0, available: 0 };
  for (const g of games) {
    if (!g.available.includes(tag)) continue;
    const r = g.date >= from && g.date < to ? recent : g.date < before && earlier.available < RECENT_GAMES && (!half || measured(g.gameId)) ? earlier : undefined;
    if (!r) continue;
    r.available++;
    if (g.missed.includes(tag)) r.missed++;
  }
  return { earlier, recent };
}

/**
 * The control: how far the miss rate of the patterns not trained fell over the same windows, on average over those
 * with MIN_GAMES games on each side (0 without any). General growth, regression to the mean, a new opponent pool:
 * whatever moved them moved the trained pattern too, so only a drop beyond it is the training's.
 */
export function control(games: OpportunityRow[], trained: ReadonlySet<Tag>, before: number, from: number, to = Infinity, half = true): number {
  const drops = TAGS.filter((t) => !trained.has(t)).map((t) => windows(games, t, before, from, to, half))
    .filter((w) => w.earlier.available >= MIN_GAMES && w.recent.available >= MIN_GAMES)
    .map((w) => share(w.earlier) - share(w.recent));
  return drops.length ? drops.reduce((a, b) => a + b, 0) / drops.length : 0;
}

/** The rate over the first `n` games with a chance at `tag` (`games`: datedGames, newest first) from `from` up to
 *  `to`, and the end of that window: just after its last game (`from` without one). */
export function firstGames(games: OpportunityRow[], tag: Tag, n: number, from: number, to = Infinity): { rate: Rate; end: number } {
  const g = games.filter((x) => x.available.includes(tag) && x.date >= from && x.date < to).slice(-n); // the oldest n
  return { rate: { missed: g.filter((x) => x.missed.includes(tag)).length, available: g.length }, end: g.length ? g[0].date + 1 : from };
}

/** One look: the first `n` games since (firstGames) and the control over the same weeks, so later games change neither. */
export function look(games: OpportunityRow[], tag: Tag, trained: ReadonlySet<Tag>, before: number, n: number, from: number, to = Infinity, half = true): Look {
  const { rate, end } = firstGames(games, tag, n, from, to);
  return { rate, control: control(games, trained, before, from, end, half) };
}

/**
 * Per pattern trained on purpose (trainingStarts), its miss rate over the last RECENT_GAMES games with a chance at it
 * played before its training began (earlier) and over the games played SETTLE_DAYS or more after (recent), counted
 * per game (byGame), with the control over the same windows. Games in between count in neither, so the games of the
 * first import can never prove anything on their own. `looks`: the one look at MIN_GAMES games since and its
 * confirmation at CONFIRM_GAMES (lib/mastery.ts judge). `imported` is the first import's time (earliest GameRow.importedAt).
 */
export function transfer(opps: OpportunityRow[], attempts: AttemptRow[], imported: number, planned: Partial<Record<Tag, number>> = {}, cards: CardWork = {}): Partial<Record<Tag, Transfer>> {
  const games = datedGames(opps), starts = trainingStarts(attempts, imported, planned, cards);
  const trained = new Set(Object.keys(starts) as Tag[]);
  return Object.fromEntries((Object.entries(starts) as [Tag, { start: number; work: number }][]).map(([tag, { start: since, work }]) => {
    const from = since + SETTLE_DAYS * DAY;
    const looks: [Look, Look] = [look(games, tag, trained, since, MIN_GAMES, from), look(games, tag, trained, since, CONFIRM_GAMES, from)];
    return [tag, { ...windows(games, tag, since, from), since, work, control: control(games, trained, since, from), looks }];
  }));
}

/**
 * How far the miss rate fell from `before` to `since` beyond `shift`, in standard errors (a pooled two-proportion z;
 * negative: it rose).
 */
export function zDrop(before: Rate, since: Rate, shift = 0): number {
  const p = (before.missed + since.missed) / (before.available + since.available);
  const se = Math.sqrt(p * (1 - p) * (1 / before.available + 1 / since.available));
  return se > 0 ? (share(before) - share(since) - shift) / se : 0;
}

/**
 * The one test of "fixed" and "improved": MIN_GAMES games with a chance on each side, and a drop that beats the
 * control (never credited below 0) clearly enough for a one-sided test at 90%. No low rate counts as proven without it.
 */
export const provenDrop = (before: Rate, since: Rate, drift = 0) =>
  before.available >= MIN_GAMES && since.available >= MIN_GAMES && zDrop(before, since, Math.max(0, drift)) >= Z_90;

/** The same test the other way: a rise clear at 90%. */
export const provenRise = (before: Rate, since: Rate) =>
  before.available >= MIN_GAMES && since.available >= MIN_GAMES && zDrop(before, since) <= -Z_90;

// V16: the key plainTrend counts errors no pattern explains under; not a Tag (never in TAGS): only windows and
// firstGames see it
const PLAIN = 'no_pattern' as Tag;
export type PlainTrend = { before: Rate; since: Rate; trend: 'nobase' | 'measuring' | 'holding' | 'fewer' | 'more' | 'same' };

/**
 * V16: errors no pattern explains (lib/rates.ts judgement), per game like a pattern's ledger row: every dated game is
 * a chance, missed if it holds one. Before: the last RECENT_GAMES games of the measurement half before `start` (when
 * the first training began); since: the games from SETTLE_DAYS after it, judged by the ledger's test and confirmation
 * (lib/mastery.ts judge) but with no control: it says whether they got rarer, not that a drill did it. A drop at the
 * look (MIN_GAMES) holds until CONFIRM_GAMES, and reads fewer only while it still passes there and on all games since;
 * otherwise no clear change. A trend, never fixed, a leak, a target or a season.
 */
export function plainTrend(opps: OpportunityRow[], start: number): PlainTrend {
  const plain = new Set(opps.filter((r) => r.bad && noPattern(r.missed)).map((r) => r.gameId));
  const games = datedGames(opps).map((g) => ({ ...g, available: [PLAIN], missed: plain.has(g.gameId) ? [PLAIN] : [] }));
  const from = start + SETTLE_DAYS * DAY, { earlier: before, recent: since } = windows(games, PLAIN, start, from);
  const look = (n: number) => firstGames(games, PLAIN, n, from).rate, n = since.available;
  const trend = before.available < MIN_GAMES ? 'nobase' : n < MIN_GAMES ? 'measuring'
    : provenDrop(before, look(MIN_GAMES)) ? (n < CONFIRM_GAMES ? 'holding' : provenDrop(before, look(CONFIRM_GAMES)) && provenDrop(before, since) ? 'fewer' : 'same')
    : provenRise(before, look(MIN_GAMES)) && (n < CONFIRM_GAMES || provenRise(before, since)) ? 'more' : 'same';
  return { before, since, trend };
}
