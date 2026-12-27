import type { IndexableType, Table } from 'dexie';
import { noteServerTime } from '@/lib/serverTime';
import { CLOCK_KEY, dataVersion, db, dropTombs, loadTombs, mendClock, mergeTombs, rowKey, saveTombs, seeTime, STAMP, writeAsIs, type Tomb } from '@/lib/db';
import { forgetKeys } from '@/lib/forget';
import { backupTables, exportBackup, isDate, isSecret, restoreBackup, type Backup } from '@/lib/backup';
import { MAX_SYNC_CHARS } from '@/lib/server/oauth';

/** What the server keeps for you: the database version, when it was written, and the gzipped backup tables. */
export type Remote = { v: number; at: string; z: string };
type Rows = Backup['tables'];
type Row = Record<string, unknown>;
type KeyInfo = { keyPath: string | string[] | null; auto: boolean };

export const LAST_SYNC_KEY = 'blindspot:lastSync';
// set once this device has merged the server copy, even if the upload after it failed: later syncs are not firsts
const PULLED_KEY = 'blindspot:pulled';
let pulledHere = false; // the same, for when storage is blocked
// the Lichess account this device's sync state and data belong to
const ACCOUNT_KEY = 'blindspot:syncAccount';
// set to the account whose synced data was deleted here ('1': an older version, which did not say): nothing of theirs
// syncs on its own until they sync by hand again. The next person to sign in is asked whose data this is ('other', 253)
export const SYNC_OFF_KEY = 'blindspot:syncOff';
let accountHere: string | null = null, offHere: string | null = null; // the same two, for when storage is blocked
let staleFor: string | undefined; // the server answered for another account: signed in as someone else in another tab

/** Why this device must not sync on its own while signed in as `account`: its data was synced with another account
 *  ('other'), you deleted the synced data here ('off'), or this page's sign-in is out of date ('stale'). Null: sync
 *  away. */
export function syncHold(account: string): 'other' | 'off' | 'stale' | null {
  if (staleFor === account) return 'stale';
  let was = accountHere, off = offHere;
  try { was = localStorage.getItem(ACCOUNT_KEY); off = localStorage.getItem(SYNC_OFF_KEY); } catch { /* storage blocked */ }
  // shortcut: a device that synced before the account was recorded counts as the signed-in account's; fine once
  // every device has synced with this version
  // after a wipe the off switch alone still names whose device it is: what they did here since is not the next person's
  const owner = was || (off === '1' ? null : off);
  return owner && owner !== account ? 'other' : off === '1' || off === account ? 'off' : null;
}

/** How many games `account`'s copy has no room for, so no sync would bring them back here. Known only by syncing now:
 *  what the last sync left says nothing of a backup restored since, or of what another device pushed out of the copy.
 *  Undefined when that can't be done, or when something is kept off the account on purpose (V14). */
export async function gamesOnlyHere(account: string): Promise<number | undefined> {
  if (syncHold(account)) return undefined;
  try {
    const r = await Promise.race([syncNow(account), new Promise<undefined>((ok) => setTimeout(ok, 30_000))]);
    if (r?.left) return r.left;
    if (!r || ((await keepPrepLocal()) && (await db.settings.filter((x) => isPrepSheet(x) || isRepCard(x)).first()))) return undefined;
    return 0;
  } catch { return undefined; }
}

/** Whether this device has ever synced with an account. */
export const everSynced = () => {
  try { return !!(localStorage.getItem(LAST_SYNC_KEY) ?? localStorage.getItem(ACCOUNT_KEY)); } catch { return false; }
};

/** Hands this device to `account` after another one synced here: forgets that account's sync state (when it last
 *  synced, that it pulled, its deletions), so the next sync is a first one. `wipe` also clears this device's data, so
 *  that sync only downloads. */
export async function adoptAccount(account: string, wipe: boolean) {
  if (wipe) {
    await restoreBackup({ app: 'blindspot', version: db.verno, exportedAt: '', tables: Object.fromEntries(backupTables().map((t) => [t.name, []])) });
    await db.settings.filter((r) => isSecret(r)).delete(); // the other account's Lichess token too
    forgetKeys(CLOCK_KEY); // and their day, week and lessons; the clock must never run backwards
  }
  pulledHere = false;
  accountHere = account;
  offHere = null;
  dropTombs(() => true);
  try {
    for (const k of [PULLED_KEY, LAST_SYNC_KEY, SYNC_OFF_KEY]) localStorage.removeItem(k);
    localStorage.setItem(ACCOUNT_KEY, account);
  } catch { /* storage blocked */ }
  noteSync(null);
}

/** Why a sync failed: the server's answers (see api below), offline (the browser says so), unreachable (online, but a
 *  request got no answer: a firewall, a blocking extension, DNS), or anything else ('store'). */
export type SyncError = 'signin' | 'unavailable' | 'size' | 'store' | 'newer' | 'offline' | 'unreachable';
/** The last sync on this device: when it ran, and its error or the share of the sync limit the upload used. While the
 *  server can't be reached, `fails` counts the failures in a row and `since` is when the first of them ran. */
export type SyncResult = { at: string; error?: SyncError; used?: number; left?: number /* oldest games the upload had no room for: here only */; fails?: number; since?: string };
export const SYNC_RESULT_KEY = 'blindspot:syncResult';
/** Dispatched on window after every sync, so notices can update. */
export const SYNC_EVENT = 'blindspot:synced';
const REASONS: SyncError[] = ['signin', 'unavailable', 'size', 'store', 'newer'];
/** Offline only when the browser says so; online, a request that got no answer (api below) is 'unreachable'; any other
 *  error, a bug included, is 'store'. */
export const syncError = (e: unknown): SyncError =>
  typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline'
    : (e as Error)?.message === 'offline' ? 'unreachable' : REASONS.find((r) => r === (e as Error)?.message) ?? 'store';
/** Failures in a row, online, before "Can't reach the sync server" shows: one alone is often a blip. */
export const UNREACHABLE_AFTER = 3;
/** When the server became unreachable (a date that prints), once that has lasted UNREACHABLE_AFTER syncs; else undefined. */
export const unreachableSince = (r: SyncResult | null) =>
  r?.error === 'unreachable' && (r.fails ?? 0) >= UNREACHABLE_AFTER ? [r.since, r.at].find(isDate) : undefined;

export function readSyncResult(): SyncResult | null {
  try {
    const v = JSON.parse(localStorage.getItem(SYNC_RESULT_KEY) ?? 'null') as SyncResult | null;
    return v && typeof v.at === 'string' ? v : null;
  } catch { return null; }
}
/** Records a sync's outcome (null forgets it: signed out on purpose). */
export function noteSync(r: SyncResult | null) {
  // a failed sync changes nothing about the games the account's copy has no room for
  const left = r?.error && readSyncResult()?.left;
  if (r && left) r = { left, ...r };
  try { if (r) localStorage.setItem(SYNC_RESULT_KEY, JSON.stringify(r)); else localStorage.removeItem(SYNC_RESULT_KEY); } catch { /* storage blocked */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SYNC_EVENT));
}

const toB64 = (u: Uint8Array) => {
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

// The two tables with a row per move are most of an upload. Packed by game and column (like values together, field names
// once) and with percentages at 3 decimals, a game takes about a third less room.
const PER_MOVE = ['moves', 'opportunities'], COLUMNS = '_columns';
type Columns = [gameId: unknown, keys: string[], values: unknown[][]][];
const short = (v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v);
const toColumns = (rows: Row[]): Columns => {
  const games = new Map<unknown, Row[]>();
  for (const r of rows) { const l = games.get(r.gameId); if (l) l.push(r); else games.set(r.gameId, [r]); }
  return [...games].map(([id, rs]) => {
    const keys = [...new Set(rs.flatMap((r) => Object.keys(r)))].filter((k) => k !== 'gameId');
    return [id, keys, keys.map((k) => rs.map((r) => short(r[k]) ?? null))]; // null: this row has no such field
  });
};
const fromColumns = (cols: Columns): Row[] => cols.flatMap(([gameId, keys, values]) =>
  (values[0] ?? []).map((_, i) => ({ gameId, ...Object.fromEntries(keys.flatMap((k, j) => (values[j][i] === null ? [] : [[k, values[j][i]]]))) })));

/** The version written with an upload: past the database's own, so an app from before the columns asks for a reload
 *  instead of reading a copy without moves. */
export const syncVersion = () => db.verno + 0.1;

export async function pack(tables: Rows): Promise<string> {
  const { ...out }: Record<string, unknown> = tables;
  const cols: Record<string, Columns> = {};
  for (const t of PER_MOVE) if (tables[t]) { cols[t] = toColumns(tables[t]); delete out[t]; }
  const gz = new Blob([JSON.stringify({ ...out, [COLUMNS]: cols })]).stream().pipeThrough(new CompressionStream('gzip'));
  return toB64(new Uint8Array(await new Response(gz).arrayBuffer()));
}

export async function unpack(z: string): Promise<Rows> {
  const raw = new Blob([fromB64(z)]).stream().pipeThrough(new DecompressionStream('gzip'));
  const d = JSON.parse(await new Response(raw).text()) as unknown;
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('sync data');
  const { [COLUMNS]: cols, ...tables } = d as Rows & { [COLUMNS]?: Record<string, Columns> };
  return { ...tables, ...Object.fromEntries(Object.entries(cols ?? {}).map(([t, c]) => [t, fromColumns(c)])) } as Rows;
}

/** Without the games not in `keep` (and their moves, mistakes, cards and lines). */
export function onlyGames(tables: Rows, keep: ReadonlySet<unknown>): Rows {
  const out = { ...tables };
  for (const t of ['moves', 'opportunities', 'mistakes', 'lines']) if (out[t]) out[t] = out[t].filter((r) => keep.has(r.gameId));
  if (out.games) out.games = out.games.filter((r) => keep.has(r.id));
  if (out.cards) out.cards = out.cards.filter((r) => keep.has(String(r.id).replace(/:\d+$/, ''))); // `${gameId}:${ply}`
  return out;
}

/** The upload, within `max` characters: everything, or when that is too much, without the oldest games. A row the server
 *  lacks is never deleted anywhere, so those stay on the devices that have them. `left`: how many were left out. */
export async function packWithin(tables: Rows, max = MAX_SYNC_CHARS): Promise<{ z: string; left: number }> {
  let z = await pack(tables);
  const ids = [...(tables.games ?? [])].sort((a, b) => num(b.date) - num(a.date)).map((g) => g.id);
  let n = ids.length;
  while (z.length > max) {
    if (!n) throw new Error('size');
    n = Math.floor(n * Math.min(0.95, (max / z.length) * 0.97));
    z = await pack(onlyGames(tables, new Set(ids.slice(0, n))));
  }
  return { z, left: ids.length - n };
}

export { rowKey };

// V14: "Keep prep sheets (W24: and repertoires) on this device". Prep sheets (lib/prep.ts, `prep:<id>` settings rows) name opponents, so
// with this on they stay out of every upload. A download only ever deletes what a deletion (DELETED) names, never a
// row it lacks, so the sheets stay here, and another device keeps the copies it already has. The switch row itself
// syncs: a switch on one device only would let the next device's upload put the same sheets back on the server.
// W24: the same switch keeps imported repertoires (lib/openings/repertoire.ts, `repbook:<id>`) here too.
export const PREP_LOCAL_KEY = 'prepLocal';
const isPrepSheet = (r: Row) => typeof r.key === 'string' && /^(prep|repbook|repbook-parsed):/.test(r.key);
// W23: rows never uploaded: the parsed copies of imported repertoires, a cache each device rebuilds from the book row
const isLocalOnly = (r: Row) => typeof r.key === 'string' && r.key.startsWith('repbook-parsed:');
export const keepPrepLocal = async () => (await db.settings.get(PREP_LOCAL_KEY))?.value === true;
export const setKeepPrepLocal = (on: boolean) => db.settings.put({ key: PREP_LOCAL_KEY, value: on });
// a repertoire card's key, and its attempts' puzzleId, hold the position's FEN: with the switch on they stay here too,
// each device keeping its own (the cards of your games' lines with them); a repaired position's row
// (lib/openings/repair.ts) is keyed the same way
const isRepCard = (r: Row) => typeof r.key === 'string' && /^(repertoire|repair):/.test(r.key);
/** The tables to upload: everything but local-only rows, and prep sheets and repertoires kept on this device. */
export const uploadTables = (tables: Rows, prepLocal: boolean): Rows => {
  const out = tables.settings ? { ...tables, settings: tables.settings.filter((r) => !isLocalOnly(r) && !(prepLocal && (isPrepSheet(r) || isRepCard(r)))) } : tables;
  return prepLocal && out.puzzleAttempts ? { ...out, puzzleAttempts: out.puzzleAttempts.filter((r) => r.mode !== 'repertoire') } : out;
};
/** The deletions to upload: with the switch on, none naming a repertoire position. */
export const uploadTombs = (tombs: Tomb[], prepLocal: boolean) => (prepLocal ? tombs.filter((x) => !x.k.includes('repertoire:')) : tombs);

/** The key in the synced tables that carries deletions. Older versions only read table names, so they skip it. */
export const DELETED = '_deleted';

const stampOf = (r: Row) => (typeof r[STAMP] === 'number' ? (r[STAMP] as number) : -Infinity);
/** The rows a deletion outranks: deleted after they were last written (old unstamped rows included). */
export const buried = (r: Row, k: KeyInfo, dead: Map<string, number>) => {
  const at = dead.get(rowKey(r, k));
  return at !== undefined && stampOf(r) < at;
};
/** One table's deletions, by row key. */
export const deadKeys = (tombs: Tomb[], table: string) => new Map(tombs.filter((x) => x.t === table).map((x) => [x.k, x.at]));

const newer = (a: unknown, b: unknown) => typeof (a as { at?: unknown })?.at === 'number' && (a as { at: number }).at > ((b as { at?: unknown })?.at as number ?? -Infinity);
const num = (v: unknown) => (typeof v === 'number' ? v : -Infinity);
const obj = (v: unknown): Row | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Row) : undefined);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const bare = (r: Row) => { const { [STAMP]: _mt, ...rest } = r; void _mt; return rest; };
type Verdict = 'remote' | 'local' | Row | undefined; // or a merged row to write, or no opinion
/** Remote wins on more, this device on less, no opinion on a tie. */
const more = (d: number): Verdict => (d > 0 ? 'remote' : d < 0 ? 'local' : undefined);

// A spaced-repetition card (the cards table's fsrs, or an endgame:, repertoire: or playout: setting's value).
const fsrsOf = (name: string, r: Row) => {
  const c = obj(name === 'cards' ? r.fsrs : r.value);
  return c && typeof c.reps === 'number' && typeof c.due === 'number' ? c : undefined;
};
// a line's card that started over for another move keeps the earlier ones in `past` (lib/openings/repertoire.ts): they count
const repsOf = (c: Record<string, unknown>): number => num(c.reps) + Object.values(obj(c.past) ?? {}).reduce<number>((n, p) => n + num(obj(p)?.reps), 0);
const merged = (here: Row, r: Row, value: unknown): Verdict =>
  same(value, here.value) ? 'local' : { ...here, value, [STAMP]: Math.max(num(here[STAMP]), num(r[STAMP]), 0) };

/**
 * What the rows themselves say about which copy has more behind it, before any clock is asked. Two devices can
 * create the same row independently (a puzzle rating, a card, an imported game), so the later write isn't
 * always the one that built on the other.
 */
function decide(name: string, here: Row, r: Row): Verdict {
  if (name === 'games') {
    // a finished analysis never loses to an unanalysed copy; a game sent back for analysis (it keeps its
    // accuracy) is an edit, left to the clock
    if (r.analysis === 'done' && here.analysis !== 'done' && here.accuracy === undefined) return 'remote';
    if (here.analysis === 'done' && r.analysis !== 'done' && r.accuracy === undefined) return 'local';
    return undefined;
  }
  const a = fsrsOf(name, r), b = fsrsOf(name, here);
  // more reviews, then the later review
  if (a && b) return more(repsOf(a) - repsOf(b) || num(a.last_review) - num(b.last_review));
  if (name !== 'settings') return undefined;
  const rv = obj(r.value), hv = obj(here.value);
  // a self-review redone, or a puzzle cycle played on, on another device: the newer one wins
  if (String(r.key).startsWith('selfreview:') || r.key === 'cycle:set') return newer(r.value, here.value) ? 'remote' : 'local';
  // the rating with more puzzles behind it
  if (r.key === 'puzzleRating') return more(num(rv?.n) - num(hv?.n));
  // each pattern's first day of training: the earliest on either device
  if (r.key === 'trainingStarts' && rv && hv) {
    const out = { ...hv };
    for (const [t, v] of Object.entries(rv)) if (typeof v === 'number' && (typeof out[t] !== 'number' || v < (out[t] as number))) out[t] = v;
    return merged(here, r, out);
  }
  // a game lesson finished on either device stays finished; where you are in it comes from the later copy
  if (String(r.key).startsWith('gameLesson:') && rv && hv && !rv.done !== !hv.done) {
    return merged(here, r, { ...(num(r[STAMP]) > num(here[STAMP]) ? rv : hv), done: true });
  }
  // homework done on two devices: every position's result from both. Which try was the first can't be told, so "solved
  // first try" needs both to say so; the rest is the later copy's.
  if (String(r.key).startsWith('homework:') && rv && hv && obj(rv.results) && obj(hv.results)) {
    const out: Row = { ...obj(hv.results) };
    for (const [i, x] of Object.entries(rv.results as Row)) {
      const a = obj(x), b = obj(out[i]);
      if (!a || !b) { out[i] = b ?? x; continue; }
      const solved = !!a.solved || !!b.solved;
      out[i] = { first: !!a.first && !!b.first, solved, ...(!solved && (a.shown || b.shown) ? { shown: true } : {}) };
    }
    return merged(here, r, { ...(num(r[STAMP]) > num(here[STAMP]) ? rv : hv), results: out });
  }
  // finished seasons from both devices, one per start, newest first
  if (r.key === 'seasonHistory' && Array.isArray(r.value) && Array.isArray(here.value)) {
    const byStart = new Map<unknown, unknown>([...r.value, ...here.value].map((x) => [obj(x)?.start, x]));
    return merged(here, r, [...byStart.values()].sort((x, y) => num(obj(y)?.start) - num(obj(x)?.start)));
  }
  // tournament events from both devices, one per id (lib/plan/tournament.ts): of an event in both, the copy changed
  // last (its `at`; a removed one stays in the list as removed), else the later row's
  if (r.key === 'tournaments' && Array.isArray(r.value) && Array.isArray(here.value)) {
    const [older, later] = num(r[STAMP]) > num(here[STAMP]) ? [here.value, r.value] : [r.value, here.value];
    const byId = new Map<unknown, unknown>();
    for (const x of [...older, ...later]) {
      const id = obj(x)?.id, had = byId.get(id);
      if (had === undefined || num(obj(x)?.at) >= num(obj(had)?.at)) byId.set(id, x);
    }
    return merged(here, r, [...byId.values()]);
  }
  // two running seasons: the one started later replaced the other (a season carries no progress of its own;
  // its results come from the games). A stopped one (null) is left to the clock.
  if (r.key === 'season' && rv && hv) return more(num(rv.start) - num(hv.start));
  return undefined;
}

/**
 * The rows to write here: remote rows, or a merge of both copies. Per row, what the row says comes first (above);
 * then, on this device's first sync, the server's copy (rows made here before it ever pulled are not edits of
 * that copy); after that the later stamp. Rows from before stamps keep the old rule: added if missing, otherwise
 * this device's copy stays. A row deleted since it was written never comes back.
 */
export function rowsToAdd(name: string, local: Row[], remote: Row[], k: KeyInfo, dead = new Map<string, number>(), first = false): Row[] {
  // a local row being deleted here doesn't stand in the way of a copy written after the deletion
  const mine = new Map(local.filter((r) => !buried(r, k, dead)).map((r) => [rowKey(r, k), r]));
  return remote.flatMap((r) => {
    if (buried(r, k, dead)) return [];
    const here = mine.get(rowKey(r, k));
    if (!here) return [r];
    if (k.auto) return []; // same content is the same row
    const v = decide(name, here, r)
      ?? (first ? (same(bare(r), bare(here)) ? 'local' : 'remote') : stampOf(r) > stampOf(here) ? 'remote' : 'local');
    return v === 'local' ? [] : v === 'remote' ? [r] : [v];
  });
}

/** Rows stamped past `limit` were written while a clock was wrong: they count as written `now`, so a later change on any
 *  device still wins (109). `ahead`: how far this device's clock runs ahead, for its own rows: they get the time they were
 *  really written. Every other row is given back as it is. */
export const mendStamps = (rows: Row[], now: number, limit: number, ahead = 0): Row[] =>
  rows.map((r) => (r && stampOf(r) > limit ? { ...r, [STAMP]: Math.min(now, stampOf(r) - ahead) } : r));

/** A table's rows on this device, those stamped past `limit` dated right, here in the database too. */
async function mendTable(t: Table, now: number, limit: number, ahead: number): Promise<Row[]> {
  const stored = (await t.toArray()) as Row[], all = mendStamps(stored, now, limit, ahead);
  const mended = all.filter((r, i) => r !== stored[i]);
  if (mended.length) await t.bulkPut(mended);
  return all;
}

/** This device's deletions stamped past `limit`, dated right. The ones made since its last sync are what the player did
 *  just now, with the clock ahead (242); a row that is here again outlives its deletion, and an older one went up already. */
async function mendTombs(now: number, limit: number, ahead: number): Promise<Tomb[]> {
  const future = loadTombs().filter((x) => x?.at > limit);
  if (!future.length) return [];
  let last = 0;
  try { last = Date.parse(localStorage.getItem(LAST_SYNC_KEY) ?? '') || 0; } catch { /* storage blocked */ }
  const here = new Map<string, Set<string>>();
  for (const t of backupTables()) if (future.some((x) => x.t === t.name)) here.set(t.name, new Set((await t.toArray()).map((r) => rowKey(r as Row, keyInfo(t.name)))));
  dropTombs((x) => x?.at > limit);
  const mended = future.filter((x) => x.at > last && here.get(x.t)?.has(x.k) === false).map((x) => ({ ...x, at: Math.min(now - 1, x.at - ahead) }));
  saveTombs(mended); // kept should this sync fail; given back too, as a clock 90 days ahead finds them too old to keep
  return mended;
}

const keyInfo = (name: string): KeyInfo => {
  const pk = db.table(name).schema.primKey;
  return { keyPath: pk.keyPath ?? null, auto: !!pk.auto };
};

/** The longest one request may take: enough for 4 MB on a slow line, but a network that never answers ends too. */
export const REQUEST_MS = 5 * 60_000;
const stopping = new AbortController(); // this device's data is being deleted (stopSync): every request ends

/** `account`: the one this page is signed in as; the server refuses (409) when its cookie is another's. `base`: when the
 *  copy an upload was merged from was written ('' for none); the server refuses (412) when it holds another by now. */
async function api(method: 'GET' | 'PUT' | 'DELETE', account?: string, body?: string, base?: string) {
  const headers: Record<string, string> = { ...(body && { 'Content-Type': 'application/json' }), ...(account && { 'X-Sync-Account': account }), ...(base !== undefined && { 'X-Sync-Base': base }) };
  const end = new AbortController();
  setTimeout(() => end.abort(), REQUEST_MS); // never cleared: it covers reading the answer too, and ends nothing already over
  stopping.signal.addEventListener('abort', () => end.abort(), { once: true });
  if (stopping.signal.aborted) end.abort();
  const r = await fetch('/api/sync', { method, body, headers, cache: 'no-store', signal: end.signal })
    .catch(() => { throw new Error('offline'); }); // fetch rejects only when the request never got an answer
  if (r.status === 409) { staleFor = account; throw new Error('account'); } // no retry: only reloading the page helps
  if (r.status === 401) throw new Error('signin');
  if (r.status === 503) throw new Error('unavailable');
  if (r.status === 413) throw new Error('size');
  if (r.status === 412) throw new Error('changed');
  if (!r.ok) throw new Error('store');
  return r;
}

type Synced = { at: string; added: number; used: number; left: number };

let sent = 0; // dataVersion() as of the last sync's upload
/** Whether something was written in this tab that no sync has taken up yet. */
export const unsent = () => dataVersion() !== sent;

/** Pulls your synced data, merges it in here, and pushes the result back. Returns when it finished, how many rows
 *  arrived and the share of the sync limit used. Every outcome is recorded (readSyncResult). `account`, the signed-in
 *  one, is recorded as this device's, and a sync asked for turns syncing back on; check syncHold first. `leaving`: the
 *  page was just hidden, and the browser may cut its requests off: one with no answer says nothing about the server. */
export async function syncNow(account?: string, leaving = false): Promise<Synced> {
  if (account) {
    accountHere = account;
    offHere = null;
    try { localStorage.setItem(ACCOUNT_KEY, account); localStorage.removeItem(SYNC_OFF_KEY); } catch { /* storage blocked */ }
  }
  if (stopped) throw new Error('stopped'); // this device's data is being deleted: nothing to sync
  const run = alone(() => {
    if (syncOff()) throw new Error('stopped'); // the synced data was deleted while this one waited its turn
    return sync(account);
  });
  running.add(run);
  try {
    const r = await run;
    noteSync({ at: r.at, used: r.used, ...(r.left && { left: r.left }) });
    return r;
  } catch (e) {
    if (['account', 'stopped'].includes((e as Error)?.message)) throw e; // this page is out of date (Settings says so), or syncing went off: no failure
    const error = syncError(e), last = readSyncResult(), used = last?.used; // Settings keeps showing the last known share
    if (error === 'offline' && last?.error) throw e; // offline is quiet, and never hides an earlier failure
    if (leaving && error === 'unreachable') throw e;
    const at = new Date().toISOString();
    const fails = error === 'unreachable' ? (last?.fails ?? 0) + 1 : 0;
    // until the server has been unreachable a few times in a row, an earlier failure stays the one recorded (and shown)
    const kept = fails > 0 && fails < UNREACHABLE_AFTER && last?.error && last.error !== 'offline' ? last.error : error;
    noteSync({ at, error: kept, ...(error === 'size' ? { used: 1 } : used !== undefined && { used }), ...(fails > 0 && { fails, since: last?.since ?? at }) });
    throw e;
  } finally {
    running.delete(run);
  }
}

const running = new Set<Promise<unknown>>(); // a tick and the Sync button can overlap

const syncOff = () => { try { return !!localStorage.getItem(SYNC_OFF_KEY); } catch { return !!offHere; } };

/** Runs `job` with no other sync or deletion going on, in this tab or another. */
async function alone<T>(job: () => Promise<T>): Promise<T> {
  const locks = globalThis.navigator?.locks as LockManager | undefined; // absent outside a secure context
  if (locks) return await locks.request('blindspot-sync', { signal: stopping.signal }, job);
  await Promise.allSettled([...running]);
  return job();
}
let stopped = false;

/** Stops syncing in this tab: ends the request a sync is waiting on, sends no more, and waits for that sync to be over,
 *  so deleting the database can't land between its merge and its upload (which would upload empty tables over the
 *  account's copy). Nothing is left half done: the merge here is one transaction, and the server stores an upload
 *  whole, in one write, or not at all. */
export async function stopSync() {
  stopped = true;
  stopping.abort();
  await Promise.allSettled([...running]);
}

/** `check`: false for the second try after another device uploaded in between, so a sync never goes round for ever. */
async function sync(account?: string, check = true): Promise<Synced> {
  const answer = await api('GET', account);
  const remote = (await answer.json()) as Remote | null;
  // The server's clock says which stamps lie in the future: this device's own may be the wrong one, and one that runs
  // behind would take every good stamp for a bad one. An answer without a date changes no stamp.
  const served = Date.parse(answer.headers.get('date') ?? '');
  const now = served || Date.now(), limit = served ? served + 864e5 : Infinity, ahead = Math.max(0, Date.now() - now);
  noteServerTime(answer.headers.get('date'));
  mendClock(now, limit);
  if (remote && remote.v > syncVersion()) throw new Error('newer');
  let added = 0;
  let first = true;
  try { first = !localStorage.getItem(LAST_SYNC_KEY) && !localStorage.getItem(PULLED_KEY); } catch { first = !pulledHere; }
  const mended = await mendTombs(now, limit, ahead);
  let tombs = mergeTombs([loadTombs(), mended], now);
  if (remote?.z) {
    const theirs = await unpack(remote.z);
    for (const t of backupTables()) theirs[t.name] = Array.isArray(theirs[t.name]) ? mendStamps(theirs[t.name], now, limit) : [];
    // a deletion from elsewhere dated in the future would also remove what was made again since: it is dropped
    const deleted = Array.isArray(theirs[DELETED]) ? (theirs[DELETED] as Tomb[]).filter((x) => !(x?.at > limit)) : [];
    tombs = mergeTombs([tombs, deleted], now);
    // every stamp seen from the other devices: what is written here next comes after them, also when this device's own
    // clock runs behind (245); one far ahead can't drag every other device's stamps along
    let latest = 0;
    for (const x of deleted) latest = Math.max(latest, num(x?.at));
    for (const t of backupTables()) for (const r of theirs[t.name]) latest = Math.max(latest, num(r?.[STAMP]));
    seeTime(Math.min(latest, now + 864e5));
    await db.transaction('rw', [...backupTables(), db.gaps], async (tx) => {
      writeAsIs(tx); // remote rows keep their stamps; removing what another device deleted is not a new deletion
      for (const t of backupTables()) {
        // read inside the transaction, so the analysis queue can't write between the read and the merge
        const all = await mendTable(t, now, limit, ahead);
        const local = t.name === 'settings' ? all.filter((r) => !isSecret(r)) : all;
        const k = keyInfo(t.name);
        const dead = deadKeys(tombs, t.name);
        const drop = local.filter((r) => buried(r, k, dead));
        if (drop.length) await t.bulkDelete(drop.map((r) => (Array.isArray(k.keyPath) ? k.keyPath.map((p) => r[p]) : r[k.keyPath ?? ''])) as IndexableType[]);
        if (t.name === 'games') await db.gaps.bulkDelete(drop.map((r) => r.id as string)); // its opening check goes with it
        const rows = rowsToAdd(t.name, local, theirs[t.name], k, dead, first);
        if (!rows.length) continue;
        added += rows.length;
        if (k.auto && typeof k.keyPath === 'string') await t.bulkAdd(rows.map(({ [k.keyPath as string]: _id, ...r }) => { void _id; return r; }));
        else await t.bulkPut(rows);
      }
    });
  }
  else await db.transaction('rw', backupTables(), async (tx) => { // the first upload carries no date from the future either (243)
    writeAsIs(tx);
    for (const t of backupTables()) await mendTable(t, now, limit, ahead);
  });
  pulledHere = true;
  try { localStorage.setItem(PULLED_KEY, '1'); } catch { /* storage blocked */ }
  saveTombs(tombs);
  const at = new Date().toISOString();
  // shortcut: a client from before deletions travelled PUTs without _deleted, dropping the server's tombstones; each
  // device keeps its own for 90 days and sends them again, so only a retired device's deletions are lost. Fine until
  // no old clients are left.
  const version = dataVersion(); // before the tables are read: what is written from here on waits for the next sync
  // read after the merge, so a switch turned on elsewhere already holds for this upload
  const local = await keepPrepLocal();
  const { z, left } = await packWithin({ ...uploadTables((await exportBackup()).tables, local), [DELETED]: uploadTombs(tombs, local) });
  // nothing new since the copy just read: no need to send up to 4 MB again every ten minutes
  if (z !== remote?.z) {
    try { await api('PUT', account, JSON.stringify({ v: syncVersion(), at, z }), check ? remote?.at ?? '' : undefined); } catch (e) {
      if ((e as Error).message !== 'changed') throw e;
      const again = await sync(account, false); // merges what the other device uploaded meanwhile
      return { ...again, added: added + again.added };
    }
  }
  sent = version;
  try { localStorage.setItem(LAST_SYNC_KEY, at); } catch { /* storage blocked */ }
  return { at, added, used: left ? 1 : z.length / MAX_SYNC_CHARS, left };
}

/** Deletes the server copy and turns syncing off here, so the ten-minute sync doesn't upload it all again. An upload
 *  already on its way is waited for: given up, it could still land after the deletion and put the copy back. This device
 *  stays one that pulled: a later sync is not a first one, where the server's copy would win. */
export const deleteSynced = async (account?: string) => {
  await alone(async () => {
    await api('DELETE', account);
    offHere = account ?? '1';
    try { localStorage.setItem(SYNC_OFF_KEY, offHere); } catch { /* storage blocked */ }
  });
};
