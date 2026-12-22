import { db } from '@/lib/db';
import { movesOf } from '@/lib/games';
import { TAGGED, taggedFor } from '@/lib/analysis/tags';
import { dayKey } from '@/lib/plan/day';
import { getLevel, getStatSpeeds, SELF_SINCE_KEY, statSpeed } from '@/lib/settings';
import type { GameRow, MoveClass, MoveRow } from '@/lib/types';

/**
 * Self-review: before seeing the engine, you mark the moves you think were your mistakes.
 * One settings row per game (`selfreview:<gameId>`), so sync, which merges rows by key, merges them across devices.
 */
export type Notes = Record<number, string>;
/** notes: what you were thinking, by ply (any move, yours or your opponent's). */
export type SelfReview = { marked: number[]; at: number; notes?: Notes; reasons?: Reasons };
/** Why a marked mistake happened, in your own words: it steers practice (lib/skillRecord.ts) and never a verdict. */
export const REASONS = ['reply', 'judged', 'early', 'fast', 'idea'] as const;
export type Reason = (typeof REASONS)[number];
/** By ply, on moves you marked. */
export type Reasons = Record<number, Reason>;
export const REASON_ASKS = 3; // marked moves a day that ask for a reason
const SAID_DAYS = 30; // older reasons no longer steer the plan
export const NOTE_MAX = 2000;
export type SelfScore = { found: number[]; missed: number[]; wrong: number[] };

const KEY = 'selfreview';
// W1: the review in progress, kept as you go until you compare (same shape; not under KEY:, so never counted as done)
const DRAFT = 'selfreview-draft';
const RECENT_DAYS = 21; // W3: the games the plan's row picks from
// A game whose engine review you have seen (one row per game, so sync merges them): its self-review would not be blind
const SEEN = 'engineseen';
const FINE = new Set(['best', 'good']);

// Rows come from sync too: notes must be an object of strings under ply keys.
const isNotes = (n: unknown) => n === undefined || (typeof n === 'object' && n !== null && !Array.isArray(n)
  && Object.entries(n).every(([k, v]) => /^\d+$/.test(k) && typeof v === 'string'));
const isSelf = (v: unknown): v is SelfReview =>
  Array.isArray((v as SelfReview)?.marked) && (v as SelfReview).marked.every(Number.isInteger) && typeof (v as SelfReview).at === 'number'
  && isNotes((v as SelfReview).notes);

/** Trimmed, capped at NOTE_MAX characters, empty ones dropped. */
export const cleanNotes = (notes: Notes): Notes =>
  Object.fromEntries(Object.entries(notes).flatMap(([k, v]) => { const t = v.trim().slice(0, NOTE_MAX); return t ? [[Number(k), t]] : []; }));

// Rows come from sync too: a reason stays only on a marked move, and only one of REASONS.
const cleanReasons = (reasons: unknown, marked: number[]): { reasons?: Reasons } => {
  const kept = Object.entries(typeof reasons === 'object' && reasons !== null ? reasons : {})
    .filter(([k, v]) => marked.includes(Number(k)) && (REASONS as readonly unknown[]).includes(v));
  return kept.length ? { reasons: Object.fromEntries(kept) as Reasons } : {};
};

/** Your move, by the side to move: plies count from 1 even in a game that starts from a position with Black to move. */
export const isMine = (game: Pick<GameRow, 'userColor'>, m: Pick<MoveRow, 'fen'>) => m.fen.split(' ')[1] === game.userColor[0];

/** `errors`: what you are asked to find, the level's error definition (tags.ts taggedFor). A class outside it that isn't
 *  fine (an inaccuracy below the strong level) is neither a target nor a false alarm: marking one is fair. */
export function scoreSelf(game: Pick<GameRow, 'userColor'>, moves: MoveRow[], marked: number[], errors: ReadonlySet<MoveClass> = TAGGED): SelfScore {
  const set = new Set(marked);
  const mine = moves.filter((m) => isMine(game, m));
  const targets = mine.filter((m) => m.cls && errors.has(m.cls));
  return {
    found: targets.filter((m) => set.has(m.ply)).map((m) => m.ply),
    missed: targets.filter((m) => !set.has(m.ply)).map((m) => m.ply),
    wrong: mine.filter((m) => set.has(m.ply) && m.cls && FINE.has(m.cls)).map((m) => m.ply),
  };
}

async function read(key: string): Promise<SelfReview | undefined> {
  const v = (await db.settings.get(key))?.value;
  // synced notes skip the editor's length cap: clean them here too
  return isSelf(v) ? { marked: v.marked, at: v.at, notes: cleanNotes(v.notes ?? {}), ...cleanReasons(v.reasons, v.marked) } : undefined;
}
const row = (marked: number[], notes: Notes, at: number, reasons: Reasons): SelfReview =>
  ({ marked: [...new Set(marked)].sort((a, b) => a - b), at, notes: cleanNotes(notes), ...cleanReasons(reasons, marked) });

export const loadSelf = (gameId: string) => read(`${KEY}:${gameId}`);
export const loadDraft = (gameId: string) => read(`${DRAFT}:${gameId}`);

/** Compared: saved, and the draft goes. */
export const saveSelf = (gameId: string, marked: number[], notes: Notes = {}, at = Date.now(), reasons: Reasons = {}) =>
  db.settings.put({ key: `${KEY}:${gameId}`, value: row(marked, notes, at, reasons) }).then(() => dropDraft(gameId));
export const saveDraft = (gameId: string, marked: number[], notes: Notes, at = Date.now(), reasons: Reasons = {}) =>
  db.settings.put({ key: `${DRAFT}:${gameId}`, value: row(marked, notes, at, reasons) }).then(() => undefined);
export const dropDraft = (gameId: string) => db.settings.delete(`${DRAFT}:${gameId}`);
export const markSeen = (gameId: string, at = Date.now()) => db.settings.put({ key: `${SEEN}:${gameId}`, value: at }).then(() => undefined);
export const seenEngine = async (gameId: string) => (await db.settings.get(`${SEEN}:${gameId}`)) !== undefined;

/** Where the editor starts: the draft when it is newer than the saved review (a draft synced from another device, or
 *  left behind by one whose delete didn't sync, is older than the review compared since). */
export const startFrom = (saved?: SelfReview, draft?: SelfReview) => (draft && (!saved || draft.at > saved.at) ? draft : saved);

/** Every game's self-review notes, for the PGN export of many games. */
export async function allNotes(): Promise<Map<string, Notes>> {
  const rows = (await db.settings.where('key').startsWith(`${KEY}:`).toArray()).filter((r) => isSelf(r.value));
  return new Map(rows.map((r) => [r.key.slice(KEY.length + 1), cleanNotes((r.value as SelfReview).notes ?? {})]));
}

const reviews = async () => (await db.settings.where('key').startsWith(`${KEY}:`).toArray()).flatMap((r) => (isSelf(r.value) ? [{ gameId: r.key.slice(KEY.length + 1), ...r.value }] : []));

/** How many more marked moves may ask for a reason today: every move marked in another review saved today used one. */
export async function asksLeft(gameId: string, now = Date.now()): Promise<number> {
  const today = (await reviews()).filter((r) => r.gameId !== gameId && dayKey(r.at) === dayKey(now));
  return Math.max(0, REASON_ASKS - today.reduce((n, r) => n + r.marked.length, 0));
}

/** The reasons you gave in the last SAID_DAYS, newest review first, for moves the engine called mistakes too. */
export async function saidReasons(now = Date.now()): Promise<Reason[]> {
  const said = (await reviews()).filter((r) => r.at >= now - SAID_DAYS * 864e5).sort((a, b) => b.at - a.at)
    .flatMap((r) => Object.entries(cleanReasons(r.reasons, r.marked).reasons ?? {}).map(([ply, reason]) => ({ id: `${r.gameId}:${ply}`, reason })));
  const real = await db.mistakes.bulkGet(said.map((s) => s.id));
  return said.filter((_, i) => real[i]).map((s) => s.reason);
}

/** Ids of the games you have reviewed yourself. */
export const selfReviewed = async () =>
  new Set((await db.settings.where('key').startsWith(`${KEY}:`).toArray()).filter((r) => isSelf(r.value)).map((r) => r.key.slice(KEY.length + 1)));

/** T18: your newest rapid, classical or correspondence game (V18) of the last RECENT_DAYS before `since` that you haven't
 *  reviewed yourself, so a weekend's earlier rounds come up once the newest is done (W3); a PGN with no speed (an
 *  over-the-board game without a TimeControl) counts (W2), and so does a game not analysed yet (W6: the review needs no
 *  engine); never one whose engine review you have seen; and how many self-reviews were saved since `since` (the plan row's progress). */
export async function lastSerious(since: number): Promise<{ game?: GameRow; today: number }> {
  // correspondence only when the player counts it in stats (it's left out by default: often played with engine help)
  const serious = ['rapid', 'classical', ...(await getStatSpeeds()).filter((s) => s === 'correspondence')];
  const saved = (await db.settings.where('key').startsWith(`${KEY}:`).toArray()).filter((r) => isSelf(r.value));
  const seen = (await db.settings.where('key').startsWith(`${SEEN}:`).primaryKeys()).map((k) => String(k).slice(SEEN.length + 1));
  const done = new Set([...saved.map((r) => r.key.slice(KEY.length + 1)), ...seen]);
  const game = await db.games.where('date').aboveOrEqual(since - RECENT_DAYS * 864e5).reverse()
    .filter((g) => { const s = statSpeed(g.speed); return g.analysis !== 'error' && (s === undefined || serious.includes(s)) && !done.has(g.id); }).first();
  return { game, today: saved.filter((r) => (r.value as SelfReview).at >= since).length };
}

/**
 * When self-review was switched on, or undefined while it's off. Only games imported since then wait for your own
 * review: older ones keep their verdicts and drills, so switching it on never empties a big library's training.
 */
export async function selfSince(): Promise<number | undefined> {
  if ((await db.settings.get('selfReview'))?.value !== true) return undefined;
  const v = (await db.settings.get(SELF_SINCE_KEY))?.value;
  if (typeof v === 'number') return v;
  const now = Date.now(); // switched on before the date was kept: from now
  await db.settings.put({ key: SELF_SINCE_KEY, value: now });
  return now;
}

export const waitsForSelf = (game: Pick<GameRow, 'importedAt'>, since: number | undefined) => since !== undefined && game.importedAt >= since;

/** Analysed games that wait for your own review: no verdict, no drills from them until you've done it. */
export async function heldBack(): Promise<Set<string>> {
  const since = await selfSince();
  if (since === undefined) return new Set();
  const [ids, reviewed] = await Promise.all([db.games.where('analysis').equals('done').filter((g) => waitsForSelf(g, since)).primaryKeys(), selfReviewed()]);
  return new Set(ids.map(String).filter((id) => !reviewed.has(id)));
}

/** Totals over every self-reviewed game that is still analysed: how many of your mistakes you spot on your own. */
export async function selfTotals(): Promise<{ games: number; found: number; missed: number; wrong: number }> {
  const rows = (await db.settings.where('key').startsWith(`${KEY}:`).toArray()).filter((r) => isSelf(r.value));
  const games = (await db.games.bulkGet(rows.map((r) => r.key.slice(KEY.length + 1)))).filter((g): g is GameRow => g?.analysis === 'done');
  const moves = await movesOf(games.map((g) => g.id));
  const byGame = new Map<string, MoveRow[]>();
  for (const m of moves) { const l = byGame.get(m.gameId); if (l) l.push(m); else byGame.set(m.gameId, [m]); }
  const marked = new Map(rows.map((r) => [r.key.slice(KEY.length + 1), (r.value as SelfReview).marked]));
  const out = { games: games.length, found: 0, missed: 0, wrong: 0 };
  const errors = taggedFor(await getLevel()); // W4: as the review page scores them
  for (const g of games) {
    const s = scoreSelf(g, byGame.get(g.id) ?? [], marked.get(g.id)!, errors);
    out.found += s.found.length;
    out.missed += s.missed.length;
    out.wrong += s.wrong.length;
  }
  return out;
}
