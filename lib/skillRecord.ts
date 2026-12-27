// One record per pattern: what your games say (lib/skills.ts rankedLeaks, the ledger) and what training says, read from
// the tables every trainer already writes. It decides what to train next. It never touches a verdict: games alone do.
import { TAG_DRILL, TAGS, type Tag } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { SOURCE, lessonFor } from '@/lib/lessons/lesson';
import { firstImport, ledger, overallRating } from '@/lib/mastery';
import { dayKey } from '@/lib/plan/day';
import { DRILLS, type Thinking } from '@/lib/plan/drills';
import { isSeason } from '@/lib/plan/season';
import { drillWork, loadStarts } from '@/lib/plan/starts';
import { targetThemes } from '@/lib/puzzles/targets';
import { gameRates, type Rate } from '@/lib/rates';
import type { Reason } from '@/lib/review/self';
import { drillTags, recentGames, tagsOf } from '@/lib/skills';
import { countedOpportunities } from '@/lib/stats';
import type { AttemptRow, OpportunityRow } from '@/lib/types';

/** The ledger's rows ("Is your training working?") as the profile builds them, for the plan and the home page, so
 *  the pages can't disagree. Load the plan first: that records the start of a pattern it targets for the first time. */
export async function loadLedger(have?: OpportunityRow[]) {
  const [opps, attempts, planned, cards, analysed] = await Promise.all([have ?? countedOpportunities(), db.puzzleAttempts.toArray(), loadStarts(), drillWork(),
    db.games.where('analysis').equals('done').toArray()]);
  return ledger(attempts, opps, overallRating(attempts), firstImport(analysed), planned, cards, Date.now());
}

/** What to train now (lib/puzzles/targets.ts): a running season's patterns first, and none the ledger calls fixed. */
export async function loadTargets(have?: OpportunityRow[], now = Date.now()) {
  const opps = have ?? await countedOpportunities();
  const [row, rows] = await Promise.all([db.settings.get('season'), loadLedger(opps)]);
  const season = isSeason(row?.value) && row.value.end > now ? row.value.tags.filter((t) => (TAGS as readonly string[]).includes(t)) : [];
  return targetThemes(opps, { season, fixed: rows.filter((r) => r.judgement === 'fixed').map((r) => r.tag) });
}

export const FORM = 10; // the newest tries that say how a drill or a pattern is going
export const FORM_MIN = 5; // fewer say nothing yet

const form = (tries: AttemptRow[]): Rate => {
  const last = [...tries].sort((a, b) => b.at - a.at).slice(0, FORM);
  return { missed: last.filter((a) => !a.solved).length, available: last.length };
};

/** Why a drill leads the day: a target it trains (`tag`, in recent games), a reason you gave for your own mistakes
 *  (`reason`: `missed` times among your last `of`), or without either your last tries in it. */
export type Why = { tag?: Tag; reason?: Reason; missed: number; of: number };

/** What each reason (lib/review/self.ts) sends you to practise. "idea" has no drill: the lesson on the mistake's pattern. */
export const REASON_TRAINS: Record<Reason, readonly ('threat' | 'judge' | 'compare' | 'deep' | 'clock')[]> =
  { reply: ['threat'], judged: ['judge', 'compare'], early: ['deep'], fast: ['clock'], idea: [] };
const SAID_MIN = 3; // a reason given fewer times among the newest FORM steers nothing

/** Where a reason sends you: its drills, and for "idea" the first lesson on one of the mistakes' patterns (`tags`),
 *  where one exists: one that puzzles fill first, since a lesson from your own games alone may have too few positions. No message keys here: the menu's bundle reaches this file (scripts/route-keys.mjs). */
export function reasonSteer(reason: Reason, tags: readonly Tag[] = []): { href: string; to: (typeof REASON_TRAINS)[Reason][number] | 'lesson' }[] {
  const lessons = reason === 'idea' ? tags.map(lessonFor).filter((id) => id !== undefined) : [];
  const lesson = lessons.find((id) => SOURCE[id].themes.length) ?? lessons[0];
  return [...REASON_TRAINS[reason].map((to) => ({ href: `/puzzles/${to}`, to })), ...(lesson ? [{ href: `/learn/${lesson}`, to: 'lesson' as const }] : [])];
}

/**
 * The drills that should lead today, most needed first: those that train a target, in the targets' order, then those
 * your own reasons ask for (`said`, newest first: lib/review/self.ts saidReasons), then those you miss at least half of
 * lately. One worked on both days before rests, so the week stays mixed. `recent`: the newest attempts.
 */
export function leadDrills(targets: Tag[], opps: OpportunityRow[], recent: AttemptRow[], now: number, said: readonly Reason[] = []): { drill: Thinking; why: Why }[] {
  const rates = gameRates(recentGames(opps)), d = new Date(now);
  const before = [1, 2].map((n) => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n, 12).getTime()));
  const rested = (k: Thinking) => !before.every((day) => recent.some((a) => a.mode === k && dayKey(a.at) === day));
  const out = new Map<Thinking, Why>();
  for (const tag of targets) {
    const k = DRILLS.find((x) => x === TAG_DRILL[tag]);
    if (k && !out.has(k)) out.set(k, { tag, missed: rates[tag].missed, of: rates[tag].available });
  }
  const last = said.slice(0, FORM), times = (r: Reason) => last.filter((x) => x === r).length;
  for (const r of [...new Set(last)].sort((a, b) => times(b) - times(a))) {
    const k = DRILLS.find((x) => (REASON_TRAINS[r] as readonly string[]).includes(x));
    if (k && times(r) >= SAID_MIN && !out.has(k)) out.set(k, { reason: r, missed: times(r), of: last.length });
  }
  const failing = DRILLS.map((k) => ({ k, r: form(recent.filter((a) => a.mode === k)) }))
    .filter(({ r }) => r.available >= FORM_MIN && 2 * r.missed >= r.available)
    .sort((a, b) => b.r.missed / b.r.available - a.r.missed / a.r.available);
  for (const { k, r } of failing) if (!out.has(k)) out.set(k, { missed: r.missed, of: r.available });
  return [...out].filter(([k]) => rested(k)).map(([drill, why]) => ({ drill, why }));
}

// exercises on your own mistakes that ask for the best move: they train whatever pattern the mistake carried
const OWN_MOVE: ReadonlySet<AttemptRow['mode']> = new Set<AttemptRow['mode']>(['mistakes', 'critical', 'deep']);

/** How training is going per pattern: its newest FORM tries in every trainer. `tags`: the mistakes' tags by id. */
export function trainingForm(attempts: AttemptRow[], tags: ReadonlyMap<string, Tag[]>): Partial<Record<Tag, Rate>> {
  const by = new Map<Tag, AttemptRow[]>();
  for (const a of attempts) {
    const own = drillTags(a.mode);
    const on = OWN_MOVE.has(a.mode) ? tags.get(a.puzzleId) ?? []
      : own.length ? own.filter((t) => own.length === 1 || a.tag === t) : tagsOf(a.themes ?? []);
    for (const t of on) by.set(t, [...(by.get(t) ?? []), a]);
  }
  return Object.fromEntries([...by].map(([t, tries]) => [t, form(tries)]));
}

export async function loadTrainingForm(attempts: AttemptRow[]) {
  const ids = [...new Set(attempts.filter((a) => OWN_MOVE.has(a.mode)).map((a) => a.puzzleId))];
  const found = await db.mistakes.bulkGet(ids);
  return trainingForm(attempts, new Map(found.flatMap((m) => (m ? [[m.id, m.tags] as const] : []))));
}
