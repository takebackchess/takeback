import { TAGS } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { gameRates } from '@/lib/rates';
import { countedOpportunities } from '@/lib/stats';
import { HREF, isPrepHref, isSelfHref, makePlan, type PlanItem } from './plan';
import { loadRepertoire } from '@/lib/openings/repertoire';
import { loadCritical } from '@/lib/puzzles/critical';
import { loadResults } from '@/lib/puzzles/playout';
import { lastSerious, loadSelf, REASONS, saidReasons } from '@/lib/review/self';
import { getBudget, getLevel, getTrainingDays, getWeekTarget, statSpeed } from '@/lib/settings';
import { REVIEW_MODES, todayProgress, trainingStreak } from './progress';
import { ensureStarts, loadStarts } from './starts';
import { FIRST_PASS_MS, longSelfMs, paceMs, sessionEstimate } from './estimate';
import { dayKey, isDayKey } from './day';
import { loadDue, reviewTotal } from './due';
import { loadWeekDays, markDone, weekStart } from './week';
import { DRILLS, endgameCounts, extraDrills, isDeepDay, pickThinking, thinkingCount, thinkingOrder, withLeads } from './drills';
import { leadDrills, loadTargets, type Why } from '@/lib/skillRecord';
import { loadCards } from '@/lib/endgames/progress';
import { savedSheets } from '@/lib/prep';
import { activeTournament, checked, effectiveBudget, gameDay, linesApart, linkNewSheets, loadTournaments, prepSeenAt, prepSeenToday, roundAhead, SHOWN_KEY, type Active } from './tournament';
import type { Thinking } from './drills';
import type { AttemptRow, GameRow } from '@/lib/types';
import { tagValue } from '@/lib/games/filter';
import { againstBot, sameEvent } from '@/lib/names';
import { nameKeys, sideOf } from '@/lib/import/map';

export async function loadPlanData(now = Date.now()) {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const [opps, attempts, memoryRuns, stamps, rep, critical, recent, cards, outs, serious, level, chosen, weekTarget, listed, prepSeen, check, training] = await Promise.all([
    countedOpportunities(),
    db.puzzleAttempts.where('at').aboveOrEqual(midnight).toArray(),
    db.memoryRuns.where('at').aboveOrEqual(midnight).toArray(),
    Promise.all([db.puzzleAttempts, db.memoryRuns, db.puzzleRuns, db.blindfoldRuns].map((t) => t.orderBy('at').keys() as Promise<number[]>)),
    loadRepertoire(now),
    loadCritical(now),
    // shortcut: a mode with no attempts among the newest 500 falls back to its default pace; add a mode index if that matters
    db.puzzleAttempts.orderBy('at').reverse().limit(500).toArray(),
    loadCards(),
    loadResults(),
    lastSerious(midnight),
    getLevel(),
    getBudget(),
    getWeekTarget(),
    loadTournaments(now),
    prepSeenAt(),
    checked(),
    getTrainingDays(),
  ]);
  // T19 tournament mode: the event's name is its own, else its newest prep sheet's (savedSheets lists newest first)
  const sheets = listed.length ? await savedSheets() : [];
  const events = await linkNewSheets(listed, sheets, now);
  const tour = activeTournament(events);
  const linked = tour ? sheets.filter((s) => tour.prep.includes(s.key)) : [];
  const event = tour?.name || linked[0]?.event || '';
  // on the event's days, the newest sheet for an opponent not played there yet (141)
  const met = tour?.phase === 'during' && linked.length ? (await eventGames(tour, event)).map((g) => ({ White: g.userColor === 'white' ? g.black : g.white })) : [];
  const sheet = linked.find((s) => { const keys = nameKeys(s.name); return !met.some((h) => sideOf(h, keys)); });
  // V12, round by round: on the event's days, the games of the day (played today, or imported today from the event)
  const day = tour?.phase === 'during' ? await roundDay(tour, event, now) : undefined;
  const ahead = !!tour && roundAhead(tour, day?.played ?? 0);
  const brought = tour?.phase === 'after' && (await eventGames(tour, event)).length > 0; // the day after: its games are in
  const tournament = tour && { ...tour, event, sheet: sheet?.key, ahead, brought };
  const budget = effectiveBudget(chosen, tour);
  const due = await loadDue(now, { rep, critical });
  const endgames = endgameCounts(cards, now, midnight);
  const playouts = Object.values(outs).filter((c) => (c.last_review ?? -Infinity) >= midnight).length;
  // what was done today left the due lists: add it back, so a finished row keeps its target instead of vanishing.
  // Solved items only, each once: a failed one stays due (a failed card again within minutes), where it is already counted.
  const solved = (modes: readonly string[]) => new Set(attempts.filter((a) => modes.includes(a.mode) && a.solved).map((a) => a.puzzleId)).size;
  // a missed puzzle or critical moment is not due again today, so missed ones count too
  const reviewed = solved(REVIEW_MODES) + new Set(attempts.filter((a) => !a.solved && (a.mode === 'missed' || a.mode === 'critical')).map((a) => a.puzzleId)).size;
  // U12: with an event coming or on, the repertoire lines due (and solved today) get a row of their own
  const split = linesApart(tour);
  const repertoire = split ? due.lines + solved(['repertoire']) : 0;
  const targets = await loadTargets(opps, now);
  const { drill: thinking, extra, counts, why } = await todaysThinking(now, level === 'strong', (k) => attempts.filter((a) => a.mode === k).length, extraDrills(budget), training,
    leadDrills(targets.tags, opps, recent, now, await saidReasons(now)));
  // kinds already worked on today: the cap and the budget keep them (lib/plan/plan.ts makePlan)
  const modes = new Set(attempts.map((a) => a.mode));
  const worked = new Set(MODE_KIND.filter(([m]) => modes.has(m)).map(([, k]) => k));
  if (split && modes.has('repertoire')) worked.add('repertoire');
  if (endgames.today > 0 || playouts > 0) worked.add('review');
  if (serious.today > 0) worked.add('selfreview');
  if (memoryRuns.length) worked.add('memory');
  const pace = paceMs(recent, split ? { ...due, lines: 0 } : due);
  // a prep row nobody read goes once everyone it was for has been played; one read today stays, done
  const shown = (await shownToday(now, budget, tour?.phase, worked)).filter((i) => i.kind !== 'prep' || sheet || !linked.length || (prepSeen ?? -Infinity) >= midnight);
  // V18: the game to review yourself, or the one reviewed today from a row already shown; a classical or
  // correspondence game sets the row's pace by its length, and so does one with no speed (W2: an over-the-board PGN
  // without a TimeControl), paced as classical; with an event close or on, a first pass (W3, plan.ts makePlan)
  const selfGame = (await shownSelfGame(shown)) ?? serious.game; // a row shown today stays, so its own game sets it
  const longSelf = !!selfGame && LONG_SELF.includes(statSpeed(selfGame.speed) ?? 'classical');
  if (longSelf) pace.selfreview = split ? FIRST_PASS_MS : longSelfMs(await db.moves.where('gameId').equals(selfGame.id).count());
  const reviewAll = reviewTotal(due) + reviewed + endgames.today + playouts - repertoire;
  const plan = makePlan({ opps, targets, review: reviewAll, repertoire, selfReview: serious.game?.id,
    longSelf, thinking, extra, counts, level, worked, shown, budget: { ms: budget * 60_000, pace },
    // on the event's days a prep row only while a round is ahead; it is for the next one, so read since the last game
    tournament: tour && { phase: tour.phase, prep: tour.phase !== 'during' || ahead ? sheet?.key : undefined, check: day?.game?.id } });
  const prepFrom = ahead && sheet && day?.game ? Math.max(midnight, day.game.importedAt) : midnight;
  const checkDone = !!day?.game && (check?.id === day.game.id || !!(await loadSelf(day.game.id)));
  await settleShown(now, [cards, outs]); // before today's rows replace the last day's
  await db.settings.put({ key: SHOWN, value: { day: dayKey(now), budget, phase: tour?.phase, items: plan.items } }).catch(() => {});
  const progress = todayProgress({ attempts, memoryRuns, now, reviews: endgames.today + playouts, selfReviews: serious.today,
    prep: Number((prepSeen ?? -Infinity) >= prepFrom), check: Number(checkDone) }, plan.items);
  if (progress.complete && plan.items.length) await markDone(now); // an event day with nothing due is no session
  const starts = plan.tags.length ? await ensureStarts(plan.tags, now) : await loadStarts();
  return {
    plan,
    why, // why today's thinking drills were picked, by drill
    reviewAll, // W30: the review row's whole queue, before the day's cap and the time budget
    rates: gameRates(opps), // per game over all your games, as the profile shows them (the targets rank on the selection half)
    starts,
    progress,
    estimate: sessionEstimate(plan.items, progress.done, pace), // whole minutes, per row and their sum
    // endgame reviews live in settings rows, not a table: their review times count too
    // U10: none at the strong level, where the week is the only measure
    streak: level === 'strong' ? undefined : trainingStreak([...stamps.flat(), ...Object.values(cards).flatMap((c) => (c.last_review ? [c.last_review] : []))], now),
    week: { ...(await loadWeekDays(now)), target: weekTarget, today: dayKey(now) }, // the sessions, and Monday to Sunday's work
    budget, // the day's, after a tournament's cap
    tournament,
    events, // every event set, for the plan page's form
    due, // the home panel's review line
    level, // the training days are picked at the strong level, where they place the deep exercise
    training,
  };
}

const LONG_SELF = ['classical', 'correspondence'];
/** The game of a self-review row shown earlier today (its link is kept only in selfHref's shape). */
const shownSelfGame = async (shown: PlanItem[]): Promise<GameRow | undefined> => {
  const href = shown.find((i) => i.kind === 'selfreview' && isSelfHref(i.href))?.href;
  try {
    return href ? await db.games.get(decodeURIComponent(href.slice('/games/'.length, href.indexOf('?')))) : undefined;
  } catch { return undefined; } // a malformed escape in a synced link
};

/** The event's games of today: how many were played today, and the newest one played today or imported today from
 *  the event (the opening check's game). Rounds are over-the-board games, brought in as PGN: online games played
 *  meanwhile don't count. A game carrying an Event tag counts only when it names this event (V21); one without, or
 *  an event with no name, counts as before. */
async function roundDay(t: Active, event: string, now: number) {
  const today = dayKey(now);
  const games = (await eventGames(t, event)).filter((g) => g.source === 'pgn' && (gameDay(g) === today || dayKey(g.importedAt) === today));
  return { played: games.filter((g) => gameDay(g) === today).length, game: games.sort((a, b) => b.importedAt - a.importedAt || b.date - a.date)[0] };
}

/** The games from an event so far: those naming it, and PGN games since its first day that name none (or any, when the
 *  event has no name). */
async function eventGames(t: Active, event: string) {
  const [y, m, d] = t.start.split('-').map(Number);
  return (await db.games.where('date').aboveOrEqual(Math.min(new Date(y, m - 1, d).getTime(), Date.UTC(y, m - 1, d)))
    .filter((g) => { const e = tagValue(g.event); return !againstBot(g) && (e && event ? sameEvent(e, event) : g.source === 'pgn'); }).toArray())
    .filter((g) => gameDay(g) >= t.start);
}

// an attempt's mode, and the plan row it counts for
const MODE_KIND: [AttemptRow['mode'], PlanItem['kind']][] = [
  ['targeted', 'targeted'], ['rated', 'rated'], ...REVIEW_MODES.map((m): [AttemptRow['mode'], PlanItem['kind']] => [m, 'review']),
  ...DRILLS.map((k): [AttemptRow['mode'], PlanItem['kind']] => [k, k]),
];

const SHOWN = SHOWN_KEY;
/** Today's rows as last shown (a settings row): they stay for the day, like the thinking pick below. When the time
 *  budget or a tournament's phase has changed since, only the rows already worked on today stay (U11), with their
 *  targets; the rest are sized again. The row may come from sync or a backup file, so only its kind and target are
 *  read; the link is rebuilt from the kind (a self-review or prep-sheet link is kept only in its own shape). */
async function shownToday(now: number, budget: number, phase: string | undefined, worked: ReadonlySet<PlanItem['kind']>): Promise<PlanItem[]> {
  const kept = (await db.settings.get(SHOWN))?.value as { day?: string; budget?: unknown; phase?: unknown; items?: unknown } | undefined;
  if (kept?.day !== dayKey(now)) return [];
  const items = keptItems(kept.items);
  // a new phase moves the repertoire lines into or out of the due-today row, so both are sized again even if worked on
  const resized = kept.phase !== phase ? ['review', 'repertoire'] : [];
  return (kept.budget ?? budget) !== budget || kept.phase !== phase ? items.filter((i) => worked.has(i.kind) && !resized.includes(i.kind)) : items;
}
const keptItems = (items: unknown): PlanItem[] =>
  !Array.isArray(items) ? [] : items.flatMap((i: { kind?: unknown; target?: unknown; href?: unknown } | null) => {
    const kind = i?.kind as PlanItem['kind'];
    return Object.hasOwn(HREF, kind) && Number.isInteger(i?.target) && (i!.target as number) > 0
      ? [{ kind, target: i!.target as number,
        href: (kind === 'selfreview' && isSelfHref(i!.href)) || (kind === 'prep' && isPrepHref(i!.href)) ? i!.href as string : HREF[kind] }] : [];
  });

/** U10: the plan last shown on an earlier day this week, done by the end of that day, counts that day as a session,
 *  also when the plan wasn't opened again after its last row (only loading the plan marks a day done). */
async function settleShown(now: number, cards: Record<string, { last_review?: number }>[]) {
  const kept = (await db.settings.get(SHOWN))?.value as { day?: unknown; items?: unknown } | undefined;
  const day = kept?.day;
  if (!isDayKey(day) || day >= dayKey(now) || day < dayKey(weekStart(now))) return;
  const [y, m, d] = day.split('-').map(Number);
  const from = new Date(y, m - 1, d).getTime(), to = new Date(y, m - 1, d + 1).getTime();
  const items = keptItems(kept!.items);
  if (!items.length) return;
  const [attempts, memoryRuns, self, selfAfter, prep, check] = await Promise.all([
    db.puzzleAttempts.where('at').between(from, to).toArray(), db.memoryRuns.where('at').between(from, to).toArray(),
    lastSerious(from), lastSerious(to), prepSeenToday(from), checked(),
  ]);
  const reviews = cards.flatMap((c) => Object.values(c)).filter((c) => c.last_review !== undefined && c.last_review >= from && c.last_review < to).length;
  if (todayProgress({ attempts, memoryRuns, now: from, reviews, selfReviews: self.today - selfAfter.today, prep: Number(prep),
    check: Number(!!check && check.at >= from && check.at < to) }, items).complete) await markDone(from);
}

const PICK = 'plan:thinking';
/** Today's thinking drill, chosen once a day and kept (a settings row): it can't switch mid-day when new positions
 *  turn up, and the drills' loaders run at most once a day instead of on every plan load. A drill already worked on
 *  today wins over the day's order. `wanted` (U11, V18: lib/plan/drills.ts extraDrills): more drills with a longer
 *  budget, the deep exercise first if it has one, else the next in the day's order; each picked once, the first time it
 *  is wanted, and kept in the same row (`extra`, then `extra2`, so a device on older code reads the first as before).
 *  `training`: the picked training days, which place the strong level's deep days. `counts` (`n` in the row): the
 *  positions each picked drill could give when picked (drills.ts thinkingCount), which cap its row's target. `leads`: the
 *  drills you need most (lib/skillRecord.ts leadDrills), ahead of the rotation; `why` keeps their reasons for the day. */
async function todaysThinking(now: number, strong: boolean, doneToday: (k: Thinking) => number, wanted: number, training: number[], leads: { drill: Thinking; why: Why }[]) {
  const day = dayKey(now);
  const kept = (await db.settings.get(PICK))?.value as { day?: string; drill?: unknown; extra?: unknown; extra2?: unknown; n?: unknown; why?: unknown } | undefined;
  const same = kept?.day === day;
  const known = (v: unknown) => (DRILLS.includes(v as Thinking) ? v as Thinking : null); // the row may come from sync
  const keptN = same ? keptCounts(kept!.n) : {};
  const found: Partial<Record<Thinking, number>> = { ...keptN };
  const count = thinkingCount(now, doneToday);
  const available = async (k: Thinking) => (found[k] ??= await count(k)) > 0;
  const order = withLeads(thinkingOrder(day, strong, training), leads.map((l) => l.drill), strong && isDeepDay(day, training));
  const drill = same ? known(kept!.drill) : DRILLS.find((k) => doneToday(k) > 0) ?? (await pickThinking(order, available)) ?? null;
  // undefined: not picked yet; null: none had positions
  const keptAs = (v: unknown) => (same && v !== undefined ? known(v) : undefined);
  const more = (taken: (Thinking | null | undefined)[]) =>
    pickThinking([...new Set(['deep' as const, ...order])].filter((k) => !taken.includes(k)), available).then((k) => k ?? null);
  let extra = keptAs(kept?.extra), extra2 = keptAs(kept?.extra2);
  if (wanted >= 1 && extra === undefined) extra = await more([drill]);
  if (wanted >= 2 && extra2 === undefined) extra2 = await more([drill, extra]);
  const counts: Partial<Record<Thinking, number>> = {};
  for (const k of [drill, extra, extra2]) if (k) counts[k] = found[k] ?? (found[k] = await count(k));
  const keptW = same ? keptWhy(kept!.why) : {};
  const why: Whys = {};
  for (const k of DRILLS) if (counts[k] !== undefined) { const w = keptN[k] !== undefined ? keptW[k] : leads.find((l) => l.drill === k)?.why; if (w) why[k] = w; }
  // compared with the row as read, so a row holding null (none had positions) isn't written again on every load
  if (!same || extra !== keptAs(kept!.extra) || extra2 !== keptAs(kept!.extra2) || DRILLS.some((k) => counts[k] !== keptN[k])) {
    await db.settings.put({ key: PICK, value: { day, drill, ...(extra !== undefined && { extra }), ...(extra2 !== undefined && { extra2 }), n: counts, ...(Object.keys(why).length && { why }) } })
      .catch(() => {});
  }
  return { drill: drill ?? undefined, extra: [wanted >= 1 && extra, wanted >= 2 && extra2].filter((k): k is Thinking => !!k), counts, why };
}
const keptCounts = (v: unknown): Partial<Record<Thinking, number>> => Object.fromEntries(DRILLS.flatMap((k) => {
  const n = (v as Record<string, unknown> | null | undefined)?.[k];
  return typeof v === 'object' && Number.isInteger(n) && (n as number) >= 0 ? [[k, n as number]] : [];
}));
type Whys = Partial<Record<Thinking, Why>>;
const keptWhy = (v: unknown): Whys => Object.fromEntries(DRILLS.flatMap((k) => {
  const w = (v as Record<string, Partial<Record<'tag' | 'reason' | 'missed' | 'of', unknown>> | null> | null | undefined)?.[k];
  return w && Number.isInteger(w.missed) && Number.isInteger(w.of) && (w.tag === undefined || (TAGS as readonly unknown[]).includes(w.tag))
    && (w.reason === undefined || (REASONS as readonly unknown[]).includes(w.reason)) ? [[k, w as Why]] : [];
}));
