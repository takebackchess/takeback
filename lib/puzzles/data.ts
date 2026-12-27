export type Puzzle = { id: string; fen: string; moves: string[]; rating: number; themes: string[]; game?: string };
type Tuple = [string, string, string, number, string, string];

export class PuzzleLoadError extends Error {}
export const NOT_OFFLINE = "This puzzle set isn't saved for offline use.";

export const bandOf = (r: number) => Math.floor(r / 100) * 100;

export const decode = (t: Tuple): Puzzle => ({ id: t[0], fen: t[1], moves: t[2].split(' '), rating: t[3], themes: t[4].split(' ').filter(Boolean), game: t[5] });

const INDEX = '/puzzles/index.json';
const cache = new Map<string, Promise<unknown>>();
async function fetchJson(path: string): Promise<unknown> {
  try {
    const r = await fetch(path);
    if (!r.ok) throw new PuzzleLoadError(`${path}: ${r.status}`);
    return await r.json();
  } catch (e) {
    if (e instanceof PuzzleLoadError) throw e;
    // offline, the worker only answers files kept for offline use
    throw new PuzzleLoadError(typeof navigator !== 'undefined' && !navigator.onLine ? NOT_OFFLINE : `${path}: ${e instanceof Error ? e.message : e}`);
  }
}
function load<T>(path: string, valid: (x: unknown) => boolean): Promise<T> {
  let p = cache.get(path);
  if (!p) {
    p = fetchJson(path).then((x) => { if (!valid(x)) throw new PuzzleLoadError(`${path}: bad format`); return x; });
    // don't cache failures; a missing shard may mean a redeploy, so re-read the index too
    p.catch(() => { cache.delete(path); cache.delete(INDEX); });
    cache.set(path, p);
  }
  return p as Promise<T>;
}

const isObj = (x: unknown) => typeof x === 'object' && x !== null && !Array.isArray(x);

export const loadIndex = async (): Promise<Record<string, Record<string, number>>> =>
  (await load<{ shards: Record<string, Record<string, number>> }>(INDEX, (x) => isObj(x) && isObj((x as { shards?: unknown }).shards))).shards;

export const loadShard = async (key: string, band: number): Promise<Puzzle[]> =>
  (await load<Tuple[]>(`/puzzles/${key}/${band}.json`, Array.isArray)).map(decode);

export function nearestBands(available: number[], rating: number): number[] {
  const b = bandOf(rating);
  return [...available].sort((x, y) => Math.abs(x - b) - Math.abs(y - b) || x - y);
}

/** Your own moves in a Lichess line: moves[0] is the opponent's setup move, then yours and the replies. */
export const yourMoves = (p: Puzzle) => Math.floor(p.moves.length / 2);

/** `minMoves`: prefer lines with at least that many of your moves; a band without one gives any length (rating first). `maxMoves`: at most
 *  that many, the same way. */
export async function pickPuzzle(keys: string[], rating: number, exclude: Set<string>, minMoves = 0, rand = Math.random, maxMoves = Infinity): Promise<Puzzle | null> {
  const index = await loadIndex();
  const pool = keys.filter((k) => Object.hasOwn(index, k));
  let failed: unknown;
  while (pool.length) {
    const key = pool.splice(Math.floor(rand() * pool.length), 1)[0];
    for (const band of nearestBands(Object.keys(index[key]).map(Number), rating)) {
      let shard;
      try { shard = await loadShard(key, band); } catch (e) { failed ??= e; continue; } // offline, a band that was not kept: the nearest one that was
      const free = shard.filter((p) => !exclude.has(p.id));
      const long = free.filter((p) => yourMoves(p) >= minMoves && yourMoves(p) <= maxMoves);
      if (long.length) return long[Math.floor(rand() * long.length)];
      if (free.length) return free[Math.floor(rand() * free.length)];
    }
  }
  if (failed) throw failed;
  return null;
}
