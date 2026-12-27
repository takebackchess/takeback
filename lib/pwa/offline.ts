import { pickEngineFile } from '@/lib/engine/uci';
import { bandOf, loadIndex } from '@/lib/puzzles/data';
import { startRating } from '@/lib/puzzles/runs/ladder';

// The unversioned cache public/sw.js serves puzzle shards from, cache first.
const PUZZLES = 'bs-puzzles';
const SPREAD = 3; // bands either side of your rating band

type Index = Awaited<ReturnType<typeof loadIndex>>;

// Ruling 4: the mix (Rated, Streak, Storm, Race) and each target theme, for your band ±3 (the mix from where
// Storm and Race start), minus files already saved.
export function filesToFetch(index: Index, rating: number, themes: string[], cached: Set<string>): string[] {
  const b = bandOf(rating), low = b - SPREAD * 100;
  return ['mix', ...themes]
    .filter((k) => Object.hasOwn(index, k))
    .flatMap((k) => Object.keys(index[k]).map(Number).filter((x) => x >= (k === 'mix' ? Math.min(low, startRating('storm', rating)) : low) && x <= b + SPREAD * 100).sort((x, y) => x - y)
      .map((x) => `/puzzles/${k}/${x}.json`))
    .filter((u) => !cached.has(u));
}

// Saved files by path, with their sizes. Includes shards the worker cached while you played.
async function saved(): Promise<Map<string, number>> {
  const c = await caches.open(PUZZLES);
  const out = new Map<string, number>();
  for (const req of await c.keys()) out.set(new URL(req.url).pathname, (await (await c.match(req))?.blob())?.size ?? 0);
  return out;
}

// The engine this browser runs, with its size in bytes (public/engine): the drills from your own games need it.
const engine = (): Record<string, number> => {
  const js = pickEngineFile(crossOriginIsolated);
  return { [js]: 33_000, [js.replace('.js', '.wasm')]: crossOriginIsolated ? 1_700_000 : 1_850_000 };
};
// Kept with the puzzles, or saved by the worker when it ran.
export const engineSaved = async (): Promise<boolean> => (await Promise.all(Object.keys(engine()).map((u) => caches.match(u)))).every(Boolean);

const sum = (xs: Iterable<number>) => [...xs].reduce((a, b) => a + b, 0);

export async function offlineStatus(): Promise<{ files: number; bytes: number }> {
  const s = await saved();
  return { files: s.size, bytes: sum(s.values()) };
}

// A shard line is ~157 bytes (public/puzzles, Nov 2026); the index counts puzzles, not bytes.
const BYTES_PER_PUZZLE = 160;

// What "Keep puzzles" would save, and an estimate of the bytes still to download.
// Not from HEAD: a failed HEAD (offline) or one without Content-Length (a streamed dev response) counted 0, so it read 0.0 MB.
export async function offlinePlan(rating: number, themes: string[]): Promise<{ files: string[]; missing: string[]; bytes: number }> {
  const [index, s] = await Promise.all([loadIndex(), saved()]);
  const e = engine();
  const files = [...filesToFetch(index, rating, themes, new Set()), ...Object.keys(e)];
  const missing = files.filter((u) => !s.has(u));
  return { files, missing, bytes: sum(missing.map((u) => { if (u in e) return e[u]; const [, , k, band] = u.replace('.json', '').split('/'); return index[k][band] * BYTES_PER_PUZZLE; })) };
}

// Saves `files`, skipping those already saved, so an interrupted run resumes where it stopped.
export async function keepOffline(files: string[], onProgress: (done: number, total: number, bytes: number) => void): Promise<void> {
  // the user asked to keep these: ask the browser not to evict them (or the IndexedDB games) under storage pressure
  navigator.storage?.persist?.().catch(() => {});
  const c = await caches.open(PUZZLES);
  const s = await saved();
  let done = 0;
  let bytes = 0;
  for (const u of files) if (s.has(u)) { done++; bytes += s.get(u)!; }
  onProgress(done, files.length, bytes);
  for (const u of files) {
    if (s.has(u)) continue;
    const res = await fetch(u);
    if (!res.ok) throw new Error(`${u}: ${res.status}`);
    const [, blob] = await Promise.all([c.put(u, res.clone()), res.blob()]);
    onProgress(++done, files.length, (bytes += blob.size));
  }
}

export const removeOffline = async (): Promise<void> => { await caches.delete(PUZZLES); };
