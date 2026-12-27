import { afterEach, describe, expect, it, vi } from 'vitest';

const order: string[] = [];
vi.mock('@/lib/sync', () => ({
  SYNC_OFF_KEY: 'blindspot:syncOff',
  stopSync: async () => { await new Promise((r) => setTimeout(r, 5)); order.push('stopSync'); },
}));
vi.mock('@/lib/db', () => ({ db: { delete: async () => { order.push('db.delete'); } } }));

afterEach(() => { vi.unstubAllGlobals(); order.length = 0; });

describe('wipeDevice', () => {
  it('stops sync before deleting the database, then removes every blindspot: key and the caches; that syncing is off stays (115)', async () => {
    const store = new Map([['blindspot:clock', '1'], ['blindspot:device', 'abc'], ['blindspot:reportSpan', 'month'], ['blindspot:syncOff', '1'], ['other', 'kept']]);
    const localStorage = { removeItem: (k: string) => store.delete(k) };
    // Object.keys(localStorage) lists the stored keys, as a browser's does
    for (const k of store.keys()) Object.defineProperty(localStorage, k, { value: store.get(k), enumerable: true, configurable: true });
    const deleted: string[] = [];
    vi.stubGlobal('localStorage', localStorage);
    vi.stubGlobal('caches', { keys: async () => ['bs-pages-v5', 'bs-puzzles'], delete: async (k: string) => { deleted.push(k); return true; } });
    const { wipeDevice } = await import('./wipe');
    await wipeDevice(true);
    expect(order).toEqual(['stopSync', 'db.delete']);
    expect([...store.keys()]).toEqual(['blindspot:syncOff', 'other']);
    expect(deleted).toEqual(['bs-pages-v5', 'bs-puzzles']);
    await wipeDevice(false); // signed out: it names the account, so it goes too (253)
    expect([...store.keys()]).toEqual(['other']);
  });
});
