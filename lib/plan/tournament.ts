// T19, tournament mode: events on the calendar shape the plan. One settings row holds the list, so sync carries it.
import { db, writeAsIs } from '@/lib/db';
import { dayKey, daysBetween, isDayKey } from './day';
import type { GameRow } from '@/lib/types';
import { tagValue } from '@/lib/games/filter';
import { sameEvent } from '@/lib/names';
import { savedSheets } from '@/lib/prep';

/** `id`: set once (a migrated event's is its first day); `start`: the first day (a day key); `days`: how many days it
 *  runs; `prep`: saved prep sheets' keys (lib/prep.ts); `ownBudget`: the player chose a time budget after setting the
 *  event, so the last days aren't capped. `rounds`: rounds on each day, from the first (absent: one a day). `at`: when it was last changed, and `removed`: removed by the player, so
 *  sync can merge the list event by event (lib/sync.ts) without a removed one coming back. */
export type Tournament = { id: string; start: string; days: number; name: string; prep: string[]; rounds?: number[]; ownBudget?: boolean; at?: number; removed?: boolean };
/** far: more than 10 days out. soon: openings and prep first. light: the last 3 days, also a lighter load. calm: the
 *  last 2 days, also no new positions. during: reviews, openings and prep for the next round. after: the day after the
 *  last day (import its games). over: later than that; no longer shown. */
export type Phase = 'far' | 'soon' | 'light' | 'calm' | 'during' | 'after' | 'over';
/** An event as the plan uses it, with its phase and `until`: days until the first day (0 on it, negative after). */
export type Active = Tournament & { phase: Phase; until: number };
export const SOON_DAYS = 10, LIGHT_DAYS = 3, CALM_DAYS = 2, LIGHT_BUDGET = 15, MAX_EVENT_DAYS = 14, NAME_MAX = 80, MAX_DAY_ROUNDS = 3;
/** Phases that put repertoire and prep first. */
export const OPENINGS_FIRST: readonly Phase[] = ['soon', 'light', 'calm', 'during'];
/** V10: in these phases the repertoire lines due have a plan row of their own (/puzzles/repertoire), so the due-today
 *  row, its queue (/due) and its counts leave them out: each line is counted in one place. */
export const linesApart = (t?: { phase: Phase }) => !!t && OPENINGS_FIRST.includes(t.phase);
const NO_NEW: readonly Phase[] = ['calm', 'during'];
const LIGHT: readonly Phase[] = ['light', 'calm', 'during'];
const KEY = 'tournaments';
const OLD_KEY = 'tournament'; // the single event before the list
const PREP_SEEN = 'plan:prep';
const PREP_FOR = 'plan:prepFor';
const PREP_FOR_MS = 2 * 864e5; // how long a "Prep for tomorrow" click claims the sheets saved after it
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v);
const isSheetKey = (v: unknown): v is string => typeof v === 'string' && v.startsWith('prep:');

/** A stored event (it may come from sync or a backup file), or undefined if it isn't one. The old row's single `prep`
 *  string reads as a list of one. */
export function parseTournament(v: unknown): Tournament | undefined {
  const t = v as (Omit<Partial<Tournament>, 'prep'> & { prep?: unknown }) | null;
  if (!t || !isDayKey(t.start)) return undefined;
  const days = Number.isInteger(t.days) ? Math.min(MAX_EVENT_DAYS, Math.max(1, t.days!)) : 1;
  // one count per day; a missing or odd one is a day's single round. Kept only when it isn't one a day (an event as before)
  const rounds = Array.from({ length: days }, (_, i) => {
    const n = (t.rounds as unknown[] | undefined)?.[i];
    return Number.isInteger(n) ? Math.min(MAX_DAY_ROUNDS, Math.max(0, n as number)) : 1;
  });
  return {
    id: isId(t.id) ? t.id : t.start,
    start: t.start,
    days,
    name: typeof t.name === 'string' ? t.name.trim().slice(0, NAME_MAX) : '',
    prep: [...new Set((Array.isArray(t.prep) ? t.prep : [t.prep]).filter(isSheetKey))],
    ...(Array.isArray(t.rounds) && rounds.some((n) => n !== 1) && { rounds }),
    ...(t.ownBudget === true && { ownBudget: true }),
    ...(typeof t.at === 'number' && { at: t.at }),
    ...(t.removed === true && { removed: true }),
  };
}

/** Where `today` (a day key) stands: `until` the first day (0 on it, negative after), and the phase. */
export function tournamentPhase(t: Pick<Tournament, 'start' | 'days'>, today: string): { phase: Phase; until: number } {
  const until = daysBetween(today, t.start);
  const sinceEnd = -until - (t.days - 1); // 1 on the day after the last day
  const phase: Phase = sinceEnd > 1 ? 'over' : sinceEnd === 1 ? 'after' : until <= 0 ? 'during'
    : until <= CALM_DAYS ? 'calm' : until <= LIGHT_DAYS ? 'light' : until <= SOON_DAYS ? 'soon' : 'far';
  return { phase, until };
}

/** Rounds on the event's day `i` (0: its first day; none outside the event). */
export const roundsOn = (t: Pick<Tournament, 'days' | 'rounds'>, i: number) => (i >= 0 && i < t.days ? t.rounds?.[i] ?? 1 : 0);
/** Tomorrow is a round day: there is a round to prepare for. */
export const roundTomorrow = (t: Pick<Active, 'until' | 'days' | 'rounds'>) => roundsOn(t, 1 - t.until) > 0;
/** V12: a round still to play today (fewer games played today than its rounds) or tomorrow. */
export const roundAhead = (t: Pick<Active, 'until' | 'days' | 'rounds'>, playedToday: number) => roundsOn(t, -t.until) > playedToday || roundTomorrow(t);

/** The day's time budget: capped in the last days unless the player chose one after setting the event. */
export const effectiveBudget = (budget: number, t?: Pick<Tournament, 'ownBudget'> & { phase: Phase }) =>
  t && LIGHT.includes(t.phase) && !t.ownBudget ? Math.min(budget, LIGHT_BUDGET) : budget;

const put = (list: Tournament[]) => db.settings.put({ key: KEY, value: list });
const stored = async () => {
  const raw = (await db.settings.get(KEY))?.value;
  return (Array.isArray(raw) ? raw : []).flatMap((v) => parseTournament(v) ?? []);
};

/** Every event not yet over, by first day, with its phase. Reading never rewrites the list: a fresh stamp from a device
 *  behind on sync would win over another device's edits (lib/sync.ts). shortcut: events over stay in the row, filtered
 *  here; drop them in a user's own edit if the row ever grows large. The old single-event row moves into the list on
 *  first read, keeping its stamp. */
export async function loadTournaments(now: number): Promise<Active[]> {
  if (!(await db.settings.get(KEY))) {
    const old = await db.settings.get(OLD_KEY);
    if (old) {
      const ev = parseTournament(old.value);
      await db.transaction('rw', db.settings, async (tx) => {
        writeAsIs(tx); // the old row's time, so the move itself doesn't count as an edit
        await db.settings.put({ ...old, key: KEY, value: ev ? [ev] : [] });
      });
      await db.settings.delete(OLD_KEY);
    }
  }
  return (await stored()).filter((t) => !t.removed).map((t) => ({ ...t, ...tournamentPhase(t, dayKey(now)) }))
    .filter((t) => t.phase !== 'over').sort((a, b) => a.start.localeCompare(b.start));
}
// Read and written in one transaction: a sync or another tab writing in between would lose an event.
const change = (f: (list: Tournament[]) => Tournament[]) => db.transaction('rw', db.settings, async () => { await put(f(await stored())); });
// One event changed by the player, stamped for sync's merge.
const edit = (id: string, f: (t: Tournament) => Tournament) => change((list) =>
  list.map((x) => (x.id === id ? { ...f(x), at: Date.now() } : x)));

/** The event that shapes today: the first in its last 10 days or on, else one just over, else the next far one. */
export const activeTournament = (list: Active[]) =>
  list.find((t) => OPENINGS_FIRST.includes(t.phase)) ?? list.find((t) => t.phase === 'after') ?? list.find((t) => t.phase === 'far');

/** Today's event with its phase, if one is set. */
export const loadTournament = async (now: number): Promise<Active | undefined> => activeTournament(await loadTournaments(now));

/** Saves an event, replacing the one with its id; saving starts the budget cap over. Without an id the list becomes
 *  this one event (the single event of before). */
export async function setTournament(t: Omit<Tournament, 'id' | 'prep' | 'ownBudget'> & { id?: string; prep?: string[] }): Promise<void> {
  const ev = parseTournament({ ...t, prep: t.prep ?? [] });
  if (ev) await change((list) => (t.id ? [...list.filter((x) => x.id !== t.id), { ...ev, at: Date.now() }] : [ev]));
}
/** Kept in the list as removed, so another device's copy of it doesn't bring it back. */
export const removeTournament = (id: string) => edit(id, (x) => ({ ...x, removed: true }));
/** After the player picks a time budget: it wins over the active event's last days' cap. */
export async function ownBudget(now = Date.now()): Promise<void> {
  const active = await loadTournament(now);
  if (active && !active.ownBudget) await edit(active.id, (x) => ({ ...x, ownBudget: true }));
}

/** The last two days before an event and its days: no new mistake cards or endgame positions, reviews only. */
export const newPaused = async (now: number) => NO_NEW.includes((await loadTournament(now))?.phase ?? 'far');

/** The prep page calls this once a sheet was really read ("Reviewed", or minutes on it): the plan's prep row is done. */
export const markPrepSeen = (now: number) => db.settings.put({ key: PREP_SEEN, value: now }).catch(() => {});
/** When prep was last marked read; a row from before kept only the day (read as its start). */
export async function prepSeenAt(): Promise<number | undefined> {
  const v = (await db.settings.get(PREP_SEEN))?.value;
  if (typeof v === 'number') return v;
  if (!isDayKey(v)) return undefined;
  const [y, m, d] = v.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}
export const prepSeenToday = async (now: number) => { const at = await prepSeenAt(); return at !== undefined && dayKey(at) === dayKey(now); };

const CHECK = 'plan:check';
/** Today's plan rows as last shown (lib/plan/load.ts). */
export const SHOWN_KEY = 'plan:shown';
/** V12: the opening check of a game is done. */
export const markChecked = (gameId: string, now: number) => db.settings.put({ key: CHECK, value: { id: gameId, at: now } }).catch(() => {});
/** A PGN's Date is its calendar day, stored as that day at 10:00 UTC (lib/import/map.ts; midnight in older rows); undated, the import time. */
export const gameDay = (g: Pick<GameRow, 'date' | 'undated' | 'importedAt'>) => (g.undated ? dayKey(g.importedAt) : new Date(g.date).toISOString().slice(0, 10));
/** Two minutes on a game's review are the opening check of it, if it is a round game of today: brought in as PGN and
 *  played or imported today, and from the event when both name one (lib/plan/load.ts roundDay picks the check row's game
 *  the same way), so another event's game reviewed later doesn't take the mark. Decided from the game, so a review
 *  opened straight from the import, before the plan was shown, still counts. */
export async function reviewedForCheck(game: Pick<GameRow, 'id' | 'source' | 'date' | 'undated' | 'importedAt' | 'event'>, now: number): Promise<void> {
  const today = dayKey(now);
  if (game.source !== 'pgn' || (gameDay(game) !== today && dayKey(game.importedAt) !== today)) return;
  // the event's name is its own, else its newest prep sheet's, as in lib/plan/load.ts; an unnamed event accepts any game
  const e = tagValue(game.event), tour = e ? await loadTournament(now) : undefined;
  const name = tour && (tour.name || (await savedSheets()).find((s) => tour.prep.includes(s.key))?.event);
  if (!e || !name || sameEvent(e, name)) await markChecked(game.id, now);
}
/** The game last opened for an opening check, and when (the row may come from sync). */
export async function checked(): Promise<{ id: string; at: number } | undefined> {
  const v = (await db.settings.get(CHECK))?.value as { id?: unknown; at?: unknown } | undefined;
  return typeof v?.id === 'string' && typeof v.at === 'number' ? { id: v.id, at: v.at } : undefined;
}

/** "Prep for tomorrow" followed: sheets saved from `now` on belong to event `id` (linkNewSheets). */
export const markPrepFor = (id: string, now: number) => db.settings.put({ key: PREP_FOR, value: { id, at: now } }).catch(() => {});
/** Links the sheets saved since "Prep for tomorrow" was followed, and on no event yet, to that event, so the prep page
 *  needs no change. The marker goes once a sheet is linked, or after two days. Returns the events as updated. */
export async function linkNewSheets(list: Active[], sheets: { key: string; at: number }[], now: number): Promise<Active[]> {
  const mark = (await db.settings.get(PREP_FOR))?.value as { id?: unknown; at?: unknown } | undefined;
  if (!mark) return list;
  const at = typeof mark.at === 'number' ? mark.at : 0;
  const ev = list.find((t) => t.id === mark.id);
  const onEvent = new Set(list.flatMap((t) => t.prep));
  const fresh = ev ? sheets.filter((s) => s.at > at && s.at <= at + PREP_FOR_MS && !onEvent.has(s.key)).map((s) => s.key) : [];
  if (fresh.length) await edit(ev!.id, (x) => ({ ...x, prep: [...x.prep, ...fresh] }));
  if (fresh.length || !ev || now - at > PREP_FOR_MS) await db.settings.delete(PREP_FOR);
  return list.map((t) => (fresh.length && t.id === ev!.id ? { ...t, prep: [...t.prep, ...fresh] } : t));
}
