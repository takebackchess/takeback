import { CACHES, db, dropTombs, keepDeletesHere, rowKey } from '@/lib/db';
import { queue } from '@/lib/analysis/queue';
import { LESSON_PREFIX, statusOf, type LessonId } from '@/lib/lessons/lesson';
import { RULE_KEY, SESSION_KEY, WEEK_KEY } from '@/lib/session';

// About 10,000 analysed games (some 37 KB each); browsers can't hold much more than 500 MB in one piece of text.
export const MAX_BACKUP_BYTES = 400 * 1024 * 1024;
// Backups from this database version on still restore: since then versions only added tables (lib/db.ts). A version that
// changes rows needs a step here.
const OLDEST = 3;
export const LAST_BACKUP_KEY = 'blindspot:lastBackup';
export const isDate = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
/** A date kept in this browser; one that can't be read counts as none, as printing it would stop the page. */
export const storedDate = (key: string): string | null => {
  try { const v = localStorage.getItem(key); return isDate(v) ? v : null; } catch { return null; }
};
/** With this many games, no backup or sync in this many days is worth a warning. */
export const NUDGE_DAYS = 14;
export const NUDGE_GAMES = 10;

/**
 * How many games are at risk (0: none worth a warning): at least NUDGE_GAMES, no backup or sync (`last`, ms; 0:
 * never) for NUDGE_DAYS, and a game that has itself been here that long. So a new user isn't told "no backup for
 * two weeks" on their first day.
 */
export async function gamesAtRisk(last: number, now: number): Promise<number> {
  const cutoff = now - NUDGE_DAYS * 864e5;
  if (last > cutoff) return 0;
  const games = await db.games.count();
  if (games < NUDGE_GAMES) return 0;
  // importedAt isn't indexed: this stops at the first old game, and reads every row only while all are new
  return (await db.games.filter((g) => g.importedAt < cutoff).first()) ? games : 0;
}

/**
 * Whether the browser keeps this site's data under storage pressure (Safari otherwise clears it after about a week
 * unvisited): asks for it if not yet granted. Null where the browser has no such setting.
 */
export async function keepStorage(): Promise<boolean | null> {
  const s = typeof navigator === 'undefined' ? undefined : navigator.storage;
  if (!s?.persisted) return null;
  if (await s.persisted()) return true;
  return s.persist ? s.persist() : false;
}

// Pure caches rebuild on their own: left out of backups, and a restore leaves them as they are.
export const backupTables = () => db.tables.filter((t) => !CACHES.has(t.name));

/** What the day's session keeps in the browser, outside the database. */
const KEPT = [SESSION_KEY, WEEK_KEY, RULE_KEY];
const isLesson = (k: string) => k.startsWith(LESSON_PREFIX); // and where you are in each lesson
/** A lesson the Learn page could go on with, by the check it makes itself: another would only replace the one here. */
const playable = (k: string, v: string) => {
  try { return statusOf(v, k.slice(LESSON_PREFIX.length) as LessonId, Date.now()) !== null; } catch { return false; }
};

/** `kept`: the session's own entries (KEPT), as stored; files from before it was added have none. */
export type Backup = { app: 'blindspot'; version: number; exportedAt: string; tables: Record<string, Record<string, unknown>[]>; kept?: Record<string, string> };
export type BackupProblem = 'size' | 'json' | 'app' | 'version' | 'shape';

export class BackupError extends Error {
  constructor(readonly problem: BackupProblem) {
    super(`backup rejected: ${problem}`);
  }
}

// The Lichess token (and anything else secret) never goes into a file, and never comes back from one.
export const isSecret = (row: { key?: unknown }) => typeof row.key === 'string' && /token/i.test(row.key);
// a parsed repertoire is rebuilt from its book on first use: no need to carry it in a backup
const isCache = (row: { key?: unknown }) => typeof row.key === 'string' && /^(repbook-parsed|importSpan):/.test(row.key);
const POISON = new Set(['__proto__', 'constructor', 'prototype']);
const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

export const backupFileName = (d = new Date()) =>
  `takeback-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;

export async function exportBackup(): Promise<Backup> {
  const tables: Backup['tables'] = {};
  await db.transaction('r', backupTables(), async () => {
    for (const t of backupTables()) {
      const rows = (await t.toArray()) as Record<string, unknown>[];
      tables[t.name] = t.name === 'settings' ? rows.filter((r) => !isSecret(r) && !isCache(r)) : rows;
    }
  });
  const kept: Record<string, string> = {};
  try {
    for (const k of [...KEPT, ...Object.keys(localStorage).filter(isLesson)]) { const v = localStorage.getItem(k); if (v !== null) kept[k] = v; }
  } catch { /* storage blocked: there is no session to save */ }
  return { app: 'blindspot', version: db.verno, exportedAt: new Date().toISOString(), tables, kept };
}

/** Validates a backup file's text without trusting it: size first, then JSON, then the exact shape. */
export function parseBackup(text: string): Backup {
  // A UTF-16 length over the limit means at least as many UTF-8 bytes; the caller checks File.size too.
  if (text.length > MAX_BACKUP_BYTES) throw new BackupError('size');
  let data: unknown;
  try {
    data = JSON.parse(text, (k, v) => {
      if (POISON.has(k)) throw new BackupError('shape');
      return v;
    });
  } catch (e) {
    throw e instanceof BackupError ? e : new BackupError('json');
  }
  if (!isPlain(data) || data.app !== 'blindspot') throw new BackupError('app');
  const version = data.version as number;
  if (!Number.isInteger(version) || version < OLDEST || version > db.verno) throw new BackupError('version');
  const { tables } = data;
  if (!isDate(data.exportedAt) || !isPlain(tables)) throw new BackupError('shape');
  const names = backupTables().map((t) => t.name);
  if (version < db.verno) for (const n of names) if (!Object.hasOwn(tables, n)) tables[n] = []; // a table added since
  const given = Object.keys(tables);
  if (given.length !== names.length || !names.every((n) => Object.hasOwn(tables, n))) throw new BackupError('shape');
  for (const n of names) {
    const rows = tables[n];
    if (!Array.isArray(rows) || !rows.every(isPlain)) throw new BackupError('shape');
  }
  if (data.kept !== undefined && (!isPlain(data.kept) || !Object.values(data.kept).every((v) => typeof v === 'string'))) throw new BackupError('shape');
  return data as Backup;
}

export const backupCounts = (b: Backup) => backupTables().map((t) => [t.name, b.tables[t.name].length] as const);

/** Replaces every backed-up table with the backup's rows, all or nothing. The stored token and the caches are kept. */
export async function restoreBackup(b: Backup, q: Pick<typeof queue, 'pause' | 'paused' | 'resume'> = queue): Promise<void> {
  // the queue must not write a half-analysed game into the restored data; a user's own pause stays
  const wasPaused = q.paused();
  q.pause();
  try {
    await replaceAll(b);
    if (b.kept) try { // a file without them says nothing about them
      for (const k of KEPT) if (Object.hasOwn(b.kept, k)) localStorage.setItem(k, b.kept[k]); else localStorage.removeItem(k);
      // a file from before lessons were kept says nothing about them, so the lessons here are never cleared
      for (const [k, v] of Object.entries(b.kept)) if (isLesson(k) && playable(k, v)) localStorage.setItem(k, v);
    } catch { /* storage blocked or full: the games are back all the same */ }
  } finally {
    if (!wasPaused) q.resume();
  }
}

async function replaceAll(b: Backup) {
  await db.transaction('rw', [...backupTables(), db.gaps], async (tx) => {
    // the restored rows are stamped now, so they win the next sync; what the restore clears isn't sent on as deleted
    keepDeletesHere(tx);
    for (const t of backupTables()) {
      const rows = b.tables[t.name];
      if (t.name === 'settings') {
        await t.filter((r) => !isSecret(r)).delete();
        await t.bulkPut(rows.filter((r) => !isSecret(r)));
      } else {
        await t.clear();
        await t.bulkPut(rows);
      }
    }
    // the opening check of a game the backup lacks goes with the game
    const games = new Set(b.tables.games.map((g) => g.id));
    await db.gaps.filter((r) => !games.has(r.gameId)).delete();
  });
  // nor are rows deleted earlier and brought back by the restore still deleted
  const back = new Set(backupTables().flatMap((t) => {
    const pk = t.schema.primKey;
    return b.tables[t.name].map((r) => JSON.stringify([t.name, rowKey(r, { keyPath: pk.keyPath ?? null, auto: !!pk.auto })]));
  }));
  dropTombs((x) => back.has(JSON.stringify([x.t, x.k])));
}
