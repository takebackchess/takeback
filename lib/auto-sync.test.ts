import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// components/AutoSync.tsx run as its effect alone: what goes to the server, and when.
let cleanup: () => void;
vi.mock('react', async (real) => ({ ...(await real<typeof import('react')>()), useEffect: (f: () => () => void) => { cleanup = f(); } }));
const session = vi.fn();
vi.mock('@/components/settings/AccountPanel', () => ({ getSession: session }));
let changed = false, hold: string | null = null;
const syncNow = vi.fn(async (...of: unknown[]) => { void of; changed = false; });
vi.mock('@/lib/sync', () => ({ noteSync: vi.fn(), readSyncResult: () => null, syncHold: () => hold, syncNow, unsent: () => changed }));

const heard = new Set<() => void>();
const page = { visibilityState: 'visible', addEventListener: (_: string, f: () => void) => heard.add(f), removeEventListener: (_: string, f: () => void) => heard.delete(f) };
const show = async (state: 'visible' | 'hidden') => { page.visibilityState = state; heard.forEach((f) => f()); await vi.advanceTimersByTimeAsync(0); };
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const open = async () => { (await import('@/components/AutoSync')).default(); await wait(0); };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('document', page);
  page.visibilityState = 'visible';
  changed = false;
  hold = null;
  session.mockReset().mockResolvedValue({ available: true, user: { id: 'ana', name: 'ana' } });
  syncNow.mockClear();
});
afterEach(() => { cleanup(); expect(heard.size).toBe(0); vi.useRealTimers(); vi.unstubAllGlobals(); });

it('syncs 3 seconds after opening, then every ten minutes, as ever', async () => {
  await open();
  await wait(2900);
  expect(syncNow).not.toHaveBeenCalled();
  await wait(100);
  expect(syncNow.mock.calls).toEqual([['ana']]);
  await wait(10 * 60_000);
  expect(syncNow).toHaveBeenCalledTimes(2);
});

it('a page hidden after an answer syncs at once (112); hidden with nothing new, it asks the server nothing', async () => {
  await open();
  await wait(3000);
  session.mockClear();
  for (let i = 0; i < 3; i++) { await show('hidden'); await show('visible'); }
  expect([session.mock.calls.length, syncNow.mock.calls.length]).toEqual([0, 1]);
  changed = true;
  await show('hidden');
  expect(syncNow.mock.calls).toEqual([['ana'], ['ana', true]]);
});

it('hiding again within a minute waits for that minute, and drops the wait when the page is back', async () => {
  await open();
  await wait(3000);
  syncNow.mockClear();
  changed = true;
  await show('hidden');
  await show('visible');
  changed = true;
  await show('hidden');
  await wait(59_000);
  expect(syncNow).toHaveBeenCalledTimes(1);
  await wait(1000);
  expect(syncNow).toHaveBeenCalledTimes(2);
  changed = true;
  await show('hidden');
  await show('visible');
  await wait(61_000);
  expect(syncNow).toHaveBeenCalledTimes(2);
});

it('hiding sends nothing while syncing is held, or signed out', async () => {
  hold = 'off';
  await open();
  await wait(3000);
  changed = true;
  await show('hidden');
  expect(syncNow).not.toHaveBeenCalled();
  cleanup();
  session.mockResolvedValue({ available: true, user: null });
  await open();
  session.mockClear();
  await show('visible');
  await show('hidden');
  expect(session).not.toHaveBeenCalled();
});

it('opened without a network, it asks again every minute and syncs once there is one, no reload (113)', async () => {
  session.mockResolvedValue({ available: false, user: null, unknown: true });
  await open();
  await wait(60_000);
  expect([session.mock.calls.length, syncNow.mock.calls.length]).toEqual([2, 0]);
  session.mockResolvedValue({ available: true, user: { id: 'ana', name: 'ana' } });
  await wait(60_000);
  expect(syncNow.mock.calls).toEqual([['ana']]);
});
