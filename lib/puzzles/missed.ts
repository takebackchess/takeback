// Lichess puzzles you missed, in any mode or run: kept whole, so they come back offline and on every device, one
// settings row each (`missed:<id>`) as play-outs keep theirs. Solved once, the next visit brings a new position on the
// same idea, so remembering the move is never enough.
import { TAG_THEMES } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { attemptedIds, recordAttempt, reviewStored } from '@/lib/srs';
import type { AttemptRow, StoredCard } from '@/lib/types';
import { loadIndex, pickPuzzle, type Puzzle } from './data';
import { toSessionStart } from './session';
import { saveResult } from '@/lib/saving';

const KEY = 'missed:';
export const MISSED_PER_DAY = 10; // a bad storm run doesn't fill the next day

type Row = StoredCard & { puzzle: Puzzle; fresh?: true };
/** `id`: the puzzle first missed; `fresh`: `puzzle` is another one on its idea. */
export type Missed = { id: string; due: number; puzzle: Puzzle; fresh: boolean };

const strings = (x: unknown) => Array.isArray(x) && x.every((s) => typeof s === 'string');
const isRow = (v: unknown): v is Row => {
  const r = v as Partial<Row> | null, p = r?.puzzle as Partial<Puzzle> | undefined; // synced from other devices
  if (!(typeof r?.due === 'number' && typeof p?.id === 'string' && typeof p.fen === 'string' && strings(p.moves) && p.moves!.length > 1 && strings(p.themes))) return false;
  try { toSessionStart(p as Puzzle); return true; } catch { return false; } // one that can't be set up would stop the whole queue
};

/** Keeps a puzzle just missed. Missed again, its schedule starts over. */
export async function keepMiss(p: Puzzle, now = Date.now()): Promise<void> {
  const old = (await db.settings.get(KEY + p.id))?.value;
  await db.settings.put({ key: KEY + p.id, value: { ...reviewStored(isRow(old) ? old : undefined, false, now), puzzle: p } });
}

export const CHECK_DAYS = 7;

/** A lesson's check (lib/lessons/load.ts): a puzzle not met yet, kept like a miss's new position but first due CHECK_DAYS
 *  days on, so it comes up in Due today with no pattern named. Returns when it is due. */
export async function keepCheck(p: Puzzle, now = Date.now()): Promise<number> {
  const d = new Date(now), due = new Date(d.getFullYear(), d.getMonth(), d.getDate() + CHECK_DAYS).getTime();
  await db.settings.put({ key: KEY + p.id, value: { ...reviewStored(undefined, true, now), due, puzzle: p, fresh: true } });
  return due;
}

/** Missed puzzles due now, oldest first, at most MISSED_PER_DAY a day. */
export async function dueMissed(now = Date.now()): Promise<Missed[]> {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const [rows, today] = await Promise.all([db.settings.where('key').startsWith(KEY).toArray(),
    db.puzzleAttempts.where('at').aboveOrEqual(midnight).filter((a) => a.mode === 'missed').count()]);
  return rows.flatMap((r) => (isRow(r.value) && r.value.due <= now ? [{ id: r.key.slice(KEY.length), due: r.value.due, puzzle: r.value.puzzle, fresh: !!r.value.fresh }] : []))
    .sort((a, b) => a.due - b.due).slice(0, Math.max(0, MISSED_PER_DAY - today));
}

const IDEAS = new Set(Object.values(TAG_THEMES).flat());
const BROAD = new Set(['mix', 'crushing', 'advantage', 'equality', 'opening', 'middlegame', 'endgame', 'mate']); // no idea of their own

/** A puzzle not met yet on the same idea, about as hard: a pattern the app trains, else the puzzle's rarest theme. */
async function another(p: Puzzle): Promise<Puzzle | null> {
  const index = await loadIndex();
  const size = (k: string) => Object.values(index[k]).reduce((s, n) => s + n, 0);
  const named = p.themes.filter((k) => Object.hasOwn(index, k) && !BROAD.has(k));
  const ideas = named.filter((k) => IDEAS.has(k));
  const keys = ideas.length ? ideas : named.sort((a, b) => size(a) - size(b)).slice(0, 1);
  if (!keys.length) return null;
  return pickPuzzle(keys, p.rating, (await metIds()).add(p.id));
}

/** Every puzzle tried or waiting here: none of them is new. */
export async function metIds(): Promise<Set<string>> {
  const met = await attemptedIds();
  for (const k of await db.settings.where('key').startsWith(KEY).primaryKeys()) met.add(String(k).slice(KEY.length));
  return met;
}

/** A returned puzzle's result: never rated. Solved, its next visit is a new position; offline it stays this one. */
export async function settleMissed(m: Missed, r: Pick<AttemptRow, 'solved' | 'timeMs' | 'sure' | 'depth' | 'of'>, now = Date.now()): Promise<void> {
  const key = KEY + m.id;
  await saveResult(db.transaction('rw', db.settings, db.puzzleAttempts, async () => {
    const old = (await db.settings.get(key))?.value;
    await db.settings.put({ key, value: { ...reviewStored(isRow(old) ? old : undefined, r.solved, now), puzzle: m.puzzle, ...(m.fresh && { fresh: true }) } });
    await recordAttempt({ puzzleId: m.puzzle.id, mode: 'missed', solved: r.solved, timeMs: r.timeMs, at: now, puzzleRating: m.puzzle.rating, themes: m.puzzle.themes, ...(r.sure && { sure: true as const }), ...(r.of !== undefined && { depth: r.depth ?? 0, of: r.of }) });
  }));
  if (!r.solved) return;
  const puzzle = await another(m.puzzle).catch(() => null);
  if (puzzle) await db.settings.where('key').equals(key).modify((row) => { row.value = { ...(row.value as Row), puzzle, fresh: true }; });
}
