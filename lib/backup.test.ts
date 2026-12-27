import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { createQueue } from '@/lib/analysis/queue';
import { db, loadTombs } from '@/lib/db';
import { MESSAGES } from '@/lib/i18n/messages';
import { backupCounts, backupFileName, backupTables, exportBackup, gamesAtRisk, MAX_BACKUP_BYTES, parseBackup, restoreBackup, storedDate, type Backup } from './backup';

const game = { id: 'lichess:a', source: 'lichess', white: 'w', black: 'b', userColor: 'white', result: '1-0', date: 1, pgn: '1. e4', importedAt: 0, analysis: 'done' };

async function seed() {
  await db.games.put(game as never);
  await db.moves.put({ gameId: 'lichess:a', ply: 1, san: 'e4' } as never);
  await db.puzzleAttempts.put({ id: 3, puzzleId: 'p', at: 5 } as never);
  await db.settings.bulkPut([{ key: 'lichessToken', value: 'lip_secret' }, { key: 'theme', value: 'dark' }]);
}
// without the sync stamps: a restore writes the rows anew
const dump = async () => Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name, (await t.toArray()).map(({ _mt, ...r }) => { void _mt; return r; })])));
const valid = async (): Promise<Backup> => JSON.parse(JSON.stringify(await exportBackup()));
const reject = (text: string, problem: string) => expect(() => parseBackup(text)).toThrow(expect.objectContaining({ problem }));

beforeEach(async () => {
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe('backup', () => {
  it('round-trips every table through a cleared database', async () => {
    await seed();
    const before = await dump();
    const text = JSON.stringify(await exportBackup());
    // the token lives outside backups: it stays, everything else goes
    await Promise.all(db.tables.map((t) => (t.name === 'settings' ? db.settings.where('key').notEqual('lichessToken').delete() : t.clear())));
    await restoreBackup(parseBackup(text));
    expect(await dump()).toEqual(before);
  });

  it('stamps restored rows now and forgets their deletions, so the next sync keeps them', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    try {
      await seed();
      const b = await valid();
      await db.games.delete(game.id);
      const [tomb] = loadTombs();
      expect(tomb).toMatchObject({ t: 'games', k: JSON.stringify([game.id]) });
      await restoreBackup(b);
      expect(((await db.games.get(game.id)) as unknown as { _mt: number })._mt).toBeGreaterThan(tomb.at);
      expect(loadTombs()).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('carries the day\'s session and the week, and leaves them alone when a file has none', async () => {
    const store = new Map<string, string>([['blindspot:week', '[1]'], ['blindspot:session', '{"day":"x"}'], ['other', 'stays home']]);
    // Object.keys lists the stored keys, as a browser's does
    vi.stubGlobal('localStorage', new Proxy({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
      { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) }));
    try {
      const text = JSON.stringify(await exportBackup());
      expect(JSON.parse(text).kept).toEqual({ 'blindspot:week': '[1]', 'blindspot:session': '{"day":"x"}' });
      store.set('blindspot:week', '[2]').set('blindspot:rule', 'loose');
      await restoreBackup(parseBackup(text));
      expect([store.get('blindspot:week'), store.has('blindspot:rule'), store.get('other')]).toEqual(['[1]', false, 'stays home']);
      // where you are in a lesson goes along; a file from before that leaves the lessons here alone
      const at5 = JSON.stringify({ lesson: { id: 'missed_fork', guided: [{ m: 1, solution: ['e4'] }], mixed: [] }, step: 'guided', n: 0, found: {} });
      const lesson = 'blindspot:lesson:missed_fork';
      store.set(lesson, at5);
      const withLesson = parseBackup(JSON.stringify(await exportBackup()));
      await restoreBackup(parseBackup(text));
      expect(store.get(lesson)).toBe(at5);
      store.delete(lesson);
      await restoreBackup(withLesson);
      expect(store.get(lesson)).toBe(at5);
      // one the Learn page could not go on with never replaces the one here, and stops nothing after it
      const broken = { [lesson]: at5.replace('"n":0', '"n":7'), 'blindspot:lesson:missed_pin': '{', 'blindspot:lesson:back_rank': at5.replace('[{"m":1,"solution":["e4"]}]', '[5]').replace('missed_fork', 'back_rank') };
      await restoreBackup({ ...withLesson, kept: { ...broken, 'blindspot:lesson:missed_skewer': at5.replace('missed_fork', 'missed_skewer') } });
      expect([store.get(lesson), store.has('blindspot:lesson:missed_pin'), store.has('blindspot:lesson:back_rank'), store.has('blindspot:lesson:missed_skewer')]).toEqual([at5, false, false, true]);
      const old = JSON.parse(text);
      delete old.kept;
      store.set('blindspot:week', '[3]');
      await restoreBackup(parseBackup(JSON.stringify(old)));
      expect(store.get('blindspot:week')).toBe('[3]');
      expect(() => parseBackup(JSON.stringify({ ...old, kept: { 'blindspot:week': 5 } }))).toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a stored date that cannot be read counts as none, and a file with one is refused', async () => {
    const store: Record<string, string> = { ok: '2026-12-25T10:00:00.000Z', bad: 'garbage' };
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null });
    expect([storedDate('ok'), storedDate('bad'), storedDate('none')]).toEqual([store.ok, null, null]);
    vi.unstubAllGlobals();
    const b = await exportBackup();
    expect(() => parseBackup(JSON.stringify({ ...b, exportedAt: 'garbage' }))).toThrow('shape');
  });

  it('never writes the token', async () => {
    await seed();
    const text = JSON.stringify(await exportBackup());
    expect(text).not.toContain('lichessToken');
    expect(text).not.toContain('lip_secret');
  });

  it('replaces existing data and keeps the stored token', async () => {
    await seed();
    const b = await valid();
    await db.games.put({ ...game, id: 'extra' } as never);
    await db.settings.put({ key: 'lichessToken', value: 'lip_new' });
    b.tables.settings.push({ key: 'lichessToken', value: 'from-file' });
    await restoreBackup(b);
    expect((await db.games.toArray()).map((g) => g.id)).toEqual(['lichess:a']);
    expect((await db.settings.get('lichessToken'))?.value).toBe('lip_new');
  });

  it('restores nothing when a row is unusable', async () => {
    await seed();
    const b = await valid();
    b.tables.games.push({ white: 'no id' });
    await db.games.put({ ...game, id: 'extra' } as never);
    await expect(restoreBackup(b)).rejects.toThrow();
    expect(await db.games.count()).toBe(2);
  });

  it('counts rows per table', async () => {
    await seed();
    const counts = Object.fromEntries(backupCounts(await valid()));
    expect(counts).toMatchObject({ games: 1, moves: 1, puzzleAttempts: 1, settings: 1 });
    expect(counts).not.toHaveProperty('evals');
  });

  it('leaves the caches out of the export, and a restore keeps them', async () => {
    await seed();
    await db.evals.put({ fen: 'f', cp: 10 } as never);
    await db.explorer.put({ fen: 'f' } as never);
    const b = await valid();
    expect(Object.keys(b.tables)).not.toContain('evals');
    expect(Object.keys(b.tables)).not.toContain('explorer');
    expect(Object.keys(b.tables)).not.toContain('gaps');
    expect(Object.keys(b.tables).sort()).toEqual(backupTables().map((t) => t.name).sort());
    await restoreBackup(b);
    expect(await db.evals.count()).toBe(1);
    expect(await db.explorer.count()).toBe(1);
  });

  it('every table has a label for the confirm step', () => {
    for (const t of backupTables()) expect(MESSAGES.en).toHaveProperty([`settings.table.${t.name}`]);
  });

  it('names the file by local date', () => {
    expect(backupFileName(new Date(2026, 0, 5))).toBe('takeback-backup-2026-01-05.json');
  });
});

describe('parseBackup rejects', () => {
  it('a file over 400 MB, before parsing it', () => {
    expect(MAX_BACKUP_BYTES).toBe(400 * 1024 * 1024);
    const parse = vi.spyOn(JSON, 'parse');
    reject(' '.repeat(MAX_BACKUP_BYTES + 1), 'size');
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });
  it('invalid JSON', () => reject('{', 'json'));
  it('the wrong app', async () => reject(JSON.stringify({ ...(await valid()), app: 'other' }), 'app'));
  it('a non-object', () => reject('[]', 'app'));
  it('a newer version', async () => reject(JSON.stringify({ ...(await valid()), version: db.verno + 1 }), 'version'));
  it('takes a backup from an older version, without the tables added since', async () => {
    const { tables, ...b } = await valid();
    const { lines: _, ...older } = tables; void _;
    expect(parseBackup(JSON.stringify({ ...b, version: db.verno - 1, tables: older })).tables.lines).toEqual([]);
    reject(JSON.stringify({ ...b, tables: older }), 'shape'); // at this version every table must be there
    reject(JSON.stringify({ ...b, version: db.verno - 1, tables: { ...older, other: [] } }), 'shape');
  });
  it('a missing table', async () => {
    const b = await valid();
    delete (b.tables as Record<string, unknown>).games;
    reject(JSON.stringify(b), 'shape');
  });
  it('an extra table', async () => {
    const b = await valid();
    (b.tables as Record<string, unknown>).extra = [];
    reject(JSON.stringify(b), 'shape');
  });
  it('a table that is not an array', async () => {
    const b = await valid();
    (b.tables as Record<string, unknown>).games = { id: 'x' };
    reject(JSON.stringify(b), 'shape');
  });
  it('a row that is not an object', async () => {
    const b = await valid();
    (b.tables.games as unknown[]).push(['x']);
    reject(JSON.stringify(b), 'shape');
  });
  it('a __proto__ key in a row', async () => {
    await seed();
    const text = JSON.stringify(await valid()).replace('"games":[', '"games":[{"id":"x","__proto__":{"polluted":1}},');
    reject(text, 'shape');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
  it('constructor and prototype keys', async () => {
    const b = JSON.stringify(await valid());
    reject(b.replace('"tables":{', '"tables":{"constructor":[],'), 'shape');
    reject(b.replace('"app":', '"prototype":1,"app":'), 'shape');
  });
  it('accepts its own export', async () => {
    await seed();
    expect(parseBackup(JSON.stringify(await exportBackup())).tables.games).toHaveLength(1);
  });
});

it('a restore drops the opening-gap rows of games the backup lacks, and keeps the others', async () => {
  await seed();
  const b = await exportBackup(), kept = (await db.games.toArray())[0].id;
  await db.gaps.bulkPut([kept, 'gone'].map((gameId) => ({ gameId, userColor: 'white', gap: 'setup', sans: [] })) as never);
  await restoreBackup(parseBackup(JSON.stringify(b)));
  expect((await db.gaps.toArray()).map((r) => r.gameId)).toEqual([kept]);
  await Promise.all([...backupTables(), db.gaps].map((t) => t.clear()));
});

describe('restore while the queue is mid-game', () => {
  it('pauses the queue for the restore, resumes it, and leaves no rows for a game the backup lacks', async () => {
    const empty = await valid(); // nothing in the database yet
    await db.games.put({ ...game, id: 'pgn:m', source: 'pgn', pgn: '1. f3 e5 2. g4 Qh4#', analysis: 'pending' } as never);
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const engine = {
      newGame: () => {}, terminate: () => {},
      analyse: async (fen: string) => {
        await held; // the first search is still running when the restore starts
        const m = new Chess(fen).moves({ verbose: true })[0];
        return { bestUci: m.from + m.to, score: { cp: 20 }, pv: [] };
      },
    };
    const q = createQueue(() => engine);
    const seen: string[] = [];
    q.subscribe((s) => seen.push(s.status));
    q.start();
    await vi.waitFor(() => expect(seen.at(-1)).toBe('running'));
    const restoring = restoreBackup(empty, q);
    expect(seen.at(-1)).toBe('paused');
    await restoring;
    expect(seen.at(-1)).toBe('running');
    release();
    await vi.waitFor(() => expect(seen.at(-1)).toBe('idle'));
    expect(await db.moves.count()).toBe(0);
    expect(await db.games.count()).toBe(0);

    q.pause(); // a pause the user chose survives a restore
    await restoreBackup(empty, q);
    expect(q.paused()).toBe(true);
  });
});

it('warns about games at risk only once ten have sat here two weeks without a backup or sync', async () => {
  const day = 864e5, now = 100 * day;
  await db.games.clear();
  await db.games.bulkPut(Array.from({ length: 10 }, (_, i) => ({ ...game, id: `g${i}`, importedAt: now - day })) as never);
  expect(await gamesAtRisk(0, now)).toBe(0); // a new user: never backed up, but nothing has been here two weeks
  await db.games.update('g3', { importedAt: now - 15 * day });
  expect(await gamesAtRisk(0, now)).toBe(10);
  expect(await gamesAtRisk(now - 3 * day, now)).toBe(0); // backed up or synced lately
  await db.games.delete('g0');
  expect(await gamesAtRisk(0, now)).toBe(0); // fewer than ten
  await db.games.clear();
});
