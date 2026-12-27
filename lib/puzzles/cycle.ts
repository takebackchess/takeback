import { db } from '@/lib/db';
import { attemptedIds } from '@/lib/srs';
import { getLineLength } from '@/lib/settings';
import { loadIndex, loadShard, nearestBands, yourMoves, type Puzzle } from './data';
import { getRating } from './rating';

/**
 * Woodpecker-style cycles: one fixed set of puzzles, solved again and again, faster each time. The whole set lives
 * in one settings row (`cycle:set`), puzzles included, so a cycle plays offline. Sync keeps the row changed last
 * (`at`, as with self-reviews), so a cycle goes on from where another device left it. Cycle puzzles are not
 * attempts: repeats would inflate the rating and theme stats.
 */
export const SIZES = [25, 50, 100] as const;
export const KEY = 'cycle:set';
const BANDS = 3; // the band at your rating and the two next to it

/** `ms`: time on the board for the puzzles done so far (paused while the page is hidden). */
export type Cycle = { startedAt: number; ms: number; solved: number; done: number; finishedAt?: number };
/** `at`: the last change, for sync (rows written before it existed have none). */
/** `past`: the cycles played on sets before this one, for the report. */
export type CycleSet = { startedAt: number; puzzles: Puzzle[]; cycles: Cycle[]; at?: number; past?: Cycle[] };

/** Time the page was hidden while a puzzle was on screen: taken off the board's own time for it. */
export type Away = { ms: number; since: number | null };
export const away = (hidden: boolean, now: number): Away => ({ ms: 0, since: hidden ? now : null });
export function visibility(a: Away, hidden: boolean, now: number): Away {
  if (hidden) return a.since === null ? { ...a, since: now } : a;
  return a.since === null ? a : { ms: a.ms + now - a.since, since: null };
}
// shortcut: hidden time during the setup move's ~0.6 s animation is taken off too, which the board doesn't count
export const boardMs = (timeMs: number, a: Away, now: number) => Math.max(0, timeMs - a.ms - (a.since === null ? 0 : now - a.since));

export function rng(seed: number) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(xs: readonly T[], rand: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** `bands` nearest your rating first. Multi-move lines first, then puzzles not tried before, then nearer bands. */
export function drawSet(bands: Puzzle[][], size: number, minMoves: number, seen: Set<string>, rand: () => number = Math.random): Puzzle[] {
  const rank = (p: Puzzle) => (yourMoves(p) < minMoves ? 2 : 0) + (seen.has(p.id) ? 1 : 0);
  return bands.flatMap((b) => shuffle(b, rand)).sort((a, b) => rank(a) - rank(b)).slice(0, size);
}

const fresh = (now: number): Cycle => ({ startedAt: now, ms: 0, solved: 0, done: 0 });
export const makeSet = (puzzles: Puzzle[], now: number): CycleSet => ({ startedAt: now, puzzles, cycles: [fresh(now)], at: now });

/** The new set, with what was played on the one it replaces; a cycle left unfinished counts when it was last played. */
export const after = (old: CycleSet | undefined, s: CycleSet): CycleSet => {
  const past = [...(old?.past ?? []), ...(old?.cycles ?? []).filter((c) => c.done).map((c) => ({ ...c, finishedAt: c.finishedAt ?? old!.at ?? c.startedAt }))];
  return past.length ? { ...s, past } : s;
};
export const current = (s: CycleSet) => s.cycles[s.cycles.length - 1];

/** Cycle `n` (1-based) plays the set in its own order, the same on every reload. */
export const order = (s: CycleSet, n: number) => shuffle(s.puzzles, rng(s.startedAt + Math.imul(n, 0x9e3779b9)));

/** One puzzle of the current cycle done; the last one finishes the cycle. */
export function record(s: CycleSet, solved: boolean, ms: number, now: number): CycleSet {
  const c = current(s);
  if (c.finishedAt !== undefined) return s;
  const done = c.done + 1;
  const next: Cycle = { ...c, done, ms: c.ms + Math.max(0, ms), solved: c.solved + Number(solved), ...(done >= s.puzzles.length && { finishedAt: now }) };
  return { ...s, cycles: [...s.cycles.slice(0, -1), next], at: now };
}

export const nextCycle = (s: CycleSet, now: number): CycleSet =>
  current(s).finishedAt === undefined ? s : { ...s, cycles: [...s.cycles, fresh(now)], at: now };

/** Finished cycles, each against the one before: `change` is the time's fraction up or down, `gained` the first-try solves. */
export type CycleResult = { n: number; ms: number; solved: number; total: number; change?: number; gained?: number };
export function results(s: CycleSet): CycleResult[] {
  const out: CycleResult[] = [];
  s.cycles.forEach((c, i) => {
    if (c.finishedAt === undefined) return;
    const prev = out.at(-1);
    out.push({ n: i + 1, ms: c.ms, solved: c.solved, total: s.puzzles.length,
      ...(prev && { change: prev.ms > 0 ? c.ms / prev.ms - 1 : 0, gained: c.solved - prev.solved }) });
  });
  return out;
}

/** The Woodpecker target: half the time of the last finished cycle. */
export function target(s: CycleSet): { of: number; ms: number } | undefined {
  const last = results(s).at(-1);
  return last && { of: last.n, ms: last.ms / 2 };
}

const isNum = (x: unknown) => typeof x === 'number' && Number.isFinite(x);
// the row may come from another device through sync: keep it only if it has the shape this code writes
export function parseSet(v: unknown): CycleSet | undefined {
  const s = v as CycleSet;
  const ok = !!s && isNum(s.startedAt) && (s.at === undefined || isNum(s.at)) && (s.past === undefined || Array.isArray(s.past)) && Array.isArray(s.puzzles) && s.puzzles.length > 0 && Array.isArray(s.cycles) && s.cycles.length > 0
    && s.puzzles.every((p) => typeof p?.id === 'string' && typeof p.fen === 'string' && Array.isArray(p.moves) && p.moves.length >= 2)
    && s.cycles.every((c) => isNum(c?.ms) && isNum(c.solved) && isNum(c.done) && c.done <= s.puzzles.length);
  return ok ? s : undefined;
}

export const loadSet = async () => parseSet((await db.settings.get(KEY))?.value);
export const saveSet = (s: CycleSet) => db.settings.put({ key: KEY, value: s }).then(() => undefined);

/** Saves `s`, the stored set gone one step on, unless another tab has got as far or further, or has drawn another set:
 *  then that one stays. Returns the set now stored. */
export const saveProgress = (s: CycleSet): Promise<CycleSet> => db.transaction('rw', db.settings, async () => {
  const kept = await loadSet();
  if (kept && (kept.startedAt !== s.startedAt || (kept.cycles.length - s.cycles.length || current(kept).done - current(s).done) >= 0)) return kept;
  await db.settings.put({ key: KEY, value: s });
  return s;
});

/** A new set of `size` puzzles from the shards around your puzzle rating, with line length as rated mode has it;
 *  `old`: the set it replaces, whose puzzles count as seen and whose cycles stay in the report. Fails only if none of the bands loads. */
export async function drawNewSet(size: number, now: number, old?: CycleSet): Promise<CycleSet> {
  const [{ rating }, seen, len, index] = await Promise.all([getRating(), attemptedIds(), getLineLength(), loadIndex()]);
  for (const p of old?.puzzles ?? []) seen.add(p.id);
  const bands = nearestBands(Object.keys(index.mix ?? {}).map(Number), rating).slice(0, BANDS);
  const got = await Promise.allSettled(bands.map((b) => loadShard('mix', b)));
  const shards = got.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
  const failed = got.find((r) => r.status === 'rejected');
  if (!shards.length && failed) throw failed.reason;
  return after(old, makeSet(drawSet(shards, size, len === 'any' ? 0 : Number(len), seen), now));
}
