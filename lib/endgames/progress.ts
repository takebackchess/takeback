// Spaced repetition for the endgame syllabus, and your own games' endings by material.
import { State as FsrsState } from 'ts-fsrs';
import { db } from '@/lib/db';
import { checkClock, isDue, reviewStored } from '@/lib/srs';
import { countedOpportunities } from '@/lib/stats';
import { endgameType, type EndgameType } from '@/lib/analysis/motifs';
import type { StoredCard } from '@/lib/types';
import { SYLLABUS, type EndgameKind, type Position } from '@/lib/endgames/syllabus';

export const NEW_PER_DAY = 5;

// One settings row per position (`endgame:<id>`), so sync, which merges rows by key, merges them across devices.
const KEY = 'endgame';
export type EndgameCard = StoredCard & { introducedAt?: number /* first attempt; drives the daily new-position cap */ };
export type Cards = Record<string, EndgameCard>;

const isCard = (c: unknown): c is EndgameCard => typeof (c as StoredCard)?.due === 'number';

export async function loadCards(): Promise<Cards> {
  // synced from other devices: keep only rows shaped like a card
  const rows = await db.settings.where('key').startsWith(`${KEY}:`).toArray();
  const cards: Cards = Object.fromEntries(rows.flatMap((r) => (isCard(r.value) ? [[r.key.slice(KEY.length + 1), r.value]] : [])));
  await checkClock(Object.values(cards), Date.now());
  return cards;
}

export async function recordEndgame(id: string, pass: boolean, now = Date.now()): Promise<EndgameCard> {
  return db.transaction('rw', db.settings, async () => {
    const raw = (await db.settings.get(`${KEY}:${id}`))?.value;
    const old = isCard(raw) ? raw : undefined;
    const card: EndgameCard = { ...reviewStored(old, pass, now), introducedAt: old ? old.introducedAt : now };
    await db.settings.put({ key: `${KEY}:${id}`, value: card });
    return card;
  });
}

export type State = 'new' | 'due' | 'learning' | 'learned';
/** Learned: in FSRS review (passed beyond the short learning steps); learning: waiting for its next short step. */
export const stateOf = (c: EndgameCard | undefined, now: number): State =>
  (!c ? 'new' : isDue(c, now) ? 'due' : c.state === FsrsState.Review ? 'learned' : 'learning');

/** What to play next: due positions, the most overdue first, then new ones in syllabus order, `perDay` a (local) day
 *  (0 just before and during a tournament: lib/plan/tournament.ts newPaused). */
export function queue(cards: Cards, now: number, list: Position[] = SYLLABUS, perDay = NEW_PER_DAY, known: Known = new Set()): Position[] {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const room = perDay - list.filter((p) => (cards[p.id]?.introducedAt ?? -Infinity) >= midnight).length;
  const due = list.filter((p) => cards[p.id] && isDue(cards[p.id], now)).sort((a, b) => cards[a.id].due - cards[b.id].due);
  // a chapter tested out of brings no new positions; its cards stay due as usual
  return [...due, ...list.filter((p) => !cards[p.id] && !known.has(p.type)).slice(0, Math.max(0, room))];
}

/** After playing `p`: the next one in the queue, else the next in the syllabus. With no new positions allowed
 *  (`perDay` 0) only one already played, so "Next position" never starts a new card; undefined when there is none. */
export function nextPosition(cards: Cards, now: number, p: Position, perDay = NEW_PER_DAY, list: Position[] = SYLLABUS, known: Known = new Set()): Position | undefined {
  const queued = queue(cards, now, list, perDay, known).find((x) => x.id !== p.id);
  if (queued) return queued;
  const i = list.indexOf(p);
  const rest = [...list.slice(i + 1), ...list.slice(0, i + 1)];
  return perDay === 0 ? rest.find((x) => cards[x.id] && x.id !== p.id) : rest.find((x) => cards[x.id] || !known.has(x.type));
}

/** Per kind of ending: games, your points from them (shown), and `vsEntry`, the sum over those games of your result
 *  minus your expected score when the ending began (the win % before your first move in it), which ranks them. */
export type Yours = Partial<Record<EndgameType, { games: number; points: number; vsEntry: number }>>;

/** Games of yours (in stats) that reached each kind of ending, your points from them and against your chances on
 *  entering it; unfinished games left out. */
export async function yourEndings(): Promise<Yours> {
  const entry = new Map<string, Map<EndgameType, number>>(); // game -> kind -> ply of your first move in it
  for (const o of await countedOpportunities()) {
    if (!o.endgame) continue;
    const kinds = entry.get(o.gameId) ?? entry.set(o.gameId, new Map()).get(o.gameId)!;
    const was = kinds.get(o.endgame);
    if (was === undefined || o.ply < was) kinds.set(o.endgame, o.ply);
  }
  const games = await db.games.bulkGet([...entry.keys()]);
  const at = [...entry].flatMap(([id, kinds]) => [...kinds].map(([k, ply]) => ({ id, k, ply })));
  const moves = await db.moves.bulkGet(at.map((x) => [x.id, x.ply] as [string, number]));
  const byId = new Map(games.flatMap((g) => (g && g.result !== '*' ? [[g.id, g] as const] : [])));
  const out: Yours = {};
  at.forEach(({ id, k }, i) => {
    const g = byId.get(id), win = moves[i]?.winBefore;
    if (!g || win === undefined) return;
    const points = g.result === '1/2-1/2' ? 0.5 : (g.result === '1-0') === (g.userColor === 'white') ? 1 : 0;
    const s = (out[k] ??= { games: 0, points: 0, vsEntry: 0 });
    s.games++;
    s.points += points;
    s.vsEntry += points - win / 100;
  });
  return out;
}

/** Strong level: the kinds of ending your games reach (3 games at least: one loss says little) first, the one where
 *  you score worst against your chances on entering it first; the rest, and ties, keep the syllabus order. */
export const MIN_ENDING_GAMES = 3;
export function yoursFirst(list: Position[], yours: Yours): Position[] {
  const score = (p: Position) => { const y = yours[endgameType(p.fen)]; return y && y.games >= MIN_ENDING_GAMES ? y.vsEntry / y.games : 2; };
  return [...list].sort((a, b) => score(a) - score(b));
}

// "I know this: test me": a chapter passed in a short test brings no new positions. One settings row per chapter
// (`endgame-known:<chapter>`, outside loadCards' `endgame:` prefix), merged by key like the cards.
const KNOWN = 'endgame-known';
export type Known = ReadonlySet<EndgameKind>;
export const TEST_SIZE = 3;

export async function loadKnown(): Promise<Set<EndgameKind>> {
  const rows = await db.settings.where('key').startsWith(`${KNOWN}:`).toArray();
  // undone: the row stays with known false, so sync's newest-wins carries the undo to other devices
  return new Set(rows.filter((r) => (r.value as { known?: unknown } | undefined)?.known !== false).map((r) => r.key.slice(KNOWN.length + 1) as EndgameKind));
}

export const markKnown = (type: EndgameKind, now = Date.now()) => db.settings.put({ key: `${KNOWN}:${type}`, value: { at: now } });
/** Known no longer: the chapter brings new positions again. */
export const unmarkKnown = (type: EndgameKind, now = Date.now()) => db.settings.put({ key: `${KNOWN}:${type}`, value: { at: now, known: false } });

/** A chapter's test: one position per idea first (a mirrored twin adds nothing), then the rest, TEST_SIZE at most. */
export function testPositions(chapter: Position[]): Position[] {
  const ideas = new Set<string>();
  const first = chapter.filter((p) => !ideas.has(p.idea) && !!ideas.add(p.idea));
  return [...first, ...chapter.filter((p) => !first.includes(p))].slice(0, TEST_SIZE);
}

/** Passed once every test position is passed; the first fail ends it. */
export const testOutcome = (results: boolean[], size: number): 'going' | 'passed' | 'failed' =>
  results.includes(false) ? 'failed' : results.length >= size ? 'passed' : 'going';
