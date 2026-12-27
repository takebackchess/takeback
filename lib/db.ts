import Dexie, { type EntityTable, type Table, type Transaction } from 'dexie';
import type { GameRow, MoveRow, EvalRow, MistakeRow, OpportunityRow, SnapshotRow, CardRow, AttemptRow, MemoryRunRow, BlindfoldRunRow, PuzzleRunRow, ExplorerRow, MasterGuessRow, LineRow, GapRow } from '@/lib/types';

export const db = new Dexie('blindspot') as Dexie & {
  games: EntityTable<GameRow, 'id'>;
  moves: Table<MoveRow, [string, number]>;
  evals: EntityTable<EvalRow, 'fen'>;
  settings: EntityTable<{ key: string; value: unknown }, 'key'>;
  mistakes: EntityTable<MistakeRow, 'id'>;
  opportunities: Table<OpportunityRow, [string, number]>;
  snapshots: EntityTable<SnapshotRow, 'weekStart'>;
  cards: EntityTable<CardRow, 'id'>;
  puzzleAttempts: EntityTable<AttemptRow, 'id'>;
  memoryRuns: EntityTable<MemoryRunRow, 'id'>;
  blindfoldRuns: EntityTable<BlindfoldRunRow, 'id'>;
  puzzleRuns: EntityTable<PuzzleRunRow, 'id'>;
  explorer: EntityTable<ExplorerRow, 'fen'>;
  masterGuesses: EntityTable<MasterGuessRow, 'id'>;
  lines: EntityTable<LineRow, 'id'>;
  gaps: EntityTable<GapRow, 'gameId'>;
};
db.version(1).stores({ games: 'id, source, date, analysis', moves: '[gameId+ply], gameId', evals: 'fen', settings: 'key' });
// M1 games have no tags yet: re-analyse them (the eval cache keeps their scores).
db.version(2)
  .stores({ mistakes: 'id, gameId', opportunities: '[gameId+ply], gameId, date', snapshots: 'weekStart' })
  .upgrade((tx) => tx.table('games').where('analysis').equals('done').modify({ analysis: 'pending' }));
db.version(3).stores({ cards: 'id, due', puzzleAttempts: '++id, puzzleId, at' });
db.version(4).stores({ memoryRuns: '++id, [source+pieces+seconds], [source+pieces], at' });
db.version(5).stores({ blindfoldRuns: '++id, level, at' });
db.version(6).stores({ puzzleRuns: '++id, mode, at' });
db.version(7).stores({ explorer: 'fen', masterGuesses: '++id, gameId, at' });
db.version(8).stores({ lines: 'id, gameId' });
db.version(9).stores({ gaps: 'gameId' });

// Pure caches rebuild on their own: never backed up or synced, so never stamped.
export const CACHES = new Set(['evals', 'explorer', 'gaps']);

/** The field holding when a row was last written here (ms). Unindexed, so no schema change; old rows lack it. */
export const STAMP = '_mt';
/** Deletions, kept on this device for 90 days (not in backups) and sent with every sync. */
export const TOMBS_KEY = 'blindspot:deleted';
export const TOMB_MS = 90 * 864e5;
export type Tomb = { t: string; k: string; at: number };
type KeyInfo = { keyPath: string | string[] | null; auto: boolean };
type Row = Record<string, unknown>;

/**
 * A row's identity across devices: its primary key, or, for auto-numbered tables (attempts, runs), its content
 * without the number (and the stamp), since two devices number their rows independently.
 */
export function rowKey(row: Row, k: KeyInfo): string {
  if (k.auto && typeof k.keyPath === 'string') { const { [k.keyPath]: _id, [STAMP]: _mt, ...rest } = row; void _id; void _mt; return JSON.stringify(rest); }
  const paths = Array.isArray(k.keyPath) ? k.keyPath : [k.keyPath ?? ''];
  return JSON.stringify(paths.map((p) => row[p]));
}

/** Every tombstone once, the latest time for each row, none older than 90 days. */
export function mergeTombs(lists: Tomb[][], now: number): Tomb[] {
  const m = new Map<string, Tomb>();
  for (const x of lists.flat()) {
    if (!x || typeof x.t !== 'string' || typeof x.k !== 'string' || typeof x.at !== 'number' || x.at < now - TOMB_MS) continue;
    const id = JSON.stringify([x.t, x.k]);
    const cur = m.get(id);
    if (!cur || cur.at < x.at) m.set(id, { t: x.t, k: x.k, at: x.at });
  }
  return [...m.values()];
}
export const loadTombs = (): Tomb[] => {
  try { const v = JSON.parse(localStorage.getItem(TOMBS_KEY) ?? '[]') as unknown; return Array.isArray(v) ? v : []; } catch { return []; }
};
const writeTombs = (list: Tomb[]) => {
  try { localStorage.setItem(TOMBS_KEY, JSON.stringify(list)); } catch { /* storage blocked: deletions just don't travel */ }
};
// shortcut: load, merge and save with no lock, so two tabs deleting at the same moment can lose one tombstone (that row
// may come back from another device); move tombstones into IndexedDB if that shows up.
export const saveTombs = (list: Tomb[]) => writeTombs(mergeTombs([loadTombs(), list], Date.now()));
/** Forgets the tombstones `drop` picks out (rows a restore brought back). */
export const dropTombs = (drop: (x: Tomb) => boolean) => writeTombs(loadTombs().filter((x) => !drop(x)));

// A hybrid clock: wall time, but always past every stamp this device has seen, its own or another device's, so a
// device whose clock runs ahead can't outrank edits made after its rows arrived. The high-water mark lives in
// localStorage, so every tab shares it.
export const CLOCK_KEY = 'blindspot:clock';
let clock = 0; // this tab's mark, for when storage is blocked
const stored = () => { try { return Number(localStorage.getItem(CLOCK_KEY)) || 0; } catch { return 0; } };
/** Notes a stamp seen here or from another device: every later stamp here comes after it. */
export function seeTime(t: number) {
  const hw = Math.max(clock, stored());
  clock = Math.max(hw, t);
  if (clock > hw) try { localStorage.setItem(CLOCK_KEY, String(clock)); } catch { /* storage blocked */ }
}
/** Forgets a high-water mark from a visit with a wrong clock: past `limit` it goes back to `now`, both by the server's clock. */
export function mendClock(now: number, limit: number) {
  if (Math.max(clock, stored()) <= limit) return;
  clock = now;
  try { localStorage.setItem(CLOCK_KEY, String(now)); } catch { /* storage blocked */ }
}
/** The next stamp: now, or just past the latest stamp seen if that is later. */
export function tick(): number {
  const t = Math.max(Date.now(), Math.max(clock, stored()) + 1);
  seeTime(t);
  return t;
}

// Sync writes rows exactly as given: their stamps stay, and what it removes isn't a deletion to send on.
const asIs = new WeakSet<Transaction>();
export const writeAsIs = (tx: Transaction) => { asIs.add(tx); };
// A restore stamps what it writes, but what it clears isn't a deletion to send on either.
const noTombs = new WeakSet<Transaction>();
export const keepDeletesHere = (tx: Transaction) => { noTombs.add(tx); };
const root = (tx: Transaction) => { let x = tx; while (x.parent) x = x.parent; return x; };
// rows deleted in a transaction and not written again in it: tombstones once it commits
const gone = new WeakMap<Transaction, Map<string, Tomb>>();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Bumps when a write to a kept table commits, in this tab: counts cached in memory (the puzzle hub's, the menu's due
// badge) are read again after any change, never from a half-written transaction.
let version = 0;
export const dataVersion = () => version;
const bumping = new WeakSet<Transaction>();
const bumpOn = (tx: Transaction) => {
  const r = root(tx);
  if (bumping.has(r)) return;
  bumping.add(r);
  r.on('complete', () => { version++; });
};

for (const t of db.tables) {
  if (CACHES.has(t.name)) continue;
  const pk = t.schema.primKey;
  const k: KeyInfo = { keyPath: pk.keyPath ?? null, auto: !!pk.auto };
  const id = (obj: Row) => JSON.stringify([t.name, rowKey(obj, k)]);
  t.hook('creating', (_key, obj: Row, tx) => {
    bumpOn(tx);
    const r = root(tx);
    if (asIs.has(r)) return;
    obj[STAMP] = tick();
    gone.get(r)?.delete(id(obj));
  });
  t.hook('updating', (mods: object, _key, old: Row, tx) => {
    bumpOn(tx);
    if (asIs.has(root(tx))) return;
    // the same content written again keeps its time, so an unchanged row doesn't win on other devices. By value:
    // Dexie's diff reports every array (plan:shown's list) as changed, since it compares them by reference.
    const changed = Object.entries(mods).some(([p, v]) => p !== STAMP && !same(Dexie.getByKeyPath(old, p), v));
    if (!changed) return typeof old[STAMP] === 'number' ? { [STAMP]: old[STAMP] } : undefined;
    return { [STAMP]: tick() };
  });
  t.hook('deleting', (_key, obj: Row | undefined, tx) => {
    bumpOn(tx);
    const r = root(tx);
    if (!obj || asIs.has(r) || noTombs.has(r)) return;
    let m = gone.get(r);
    if (!m) {
      gone.set(r, (m = new Map()));
      r.on('complete', () => { if (m!.size) saveTombs([...m!.values()]); });
    }
    m.set(id(obj), { t: t.name, k: rowKey(obj, k), at: tick() });
  });
}

// a damaged mistake has no list of labels, and its first reader would stop the page: it is read as one without labels
db.mistakes.hook('reading', (m) => (!m || Array.isArray(m.tags) ? m : { ...m, tags: [] }));

const WIPED_KEY = 'blindspot:wiped';
/** This tab was open when another one deleted all data: it has just been loaded afresh, and says so once. */
export const wipedElsewhere = (() => {
  try { const v = sessionStorage.getItem(WIPED_KEY); sessionStorage.removeItem(WIPED_KEY); return !!v; } catch { return false; }
})();
// Another tab opened a newer schema: close here so its upgrade isn't blocked, and tell the page to reload.
let replaced = false;
const onReplaced = new Set<() => void>();
db.on('versionchange', (e) => {
  db.close();
  if (e.newVersion === null) { // deleted: what this page still holds must not be stored again, not even while it is leaving
    try { sessionStorage.setItem(WIPED_KEY, '1'); } catch { /* it goes without saying why */ }
    Storage.prototype.setItem = () => {};
    location.reload();
    return false;
  }
  replaced = true;
  onReplaced.forEach((f) => f());
  return false;
});
export const dbReplaced = () => replaced;
export const subscribeDbReplaced = (f: () => void) => { onReplaced.add(f); return () => { onReplaced.delete(f); }; };
