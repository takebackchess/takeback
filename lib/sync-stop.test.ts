import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// a fresh module each time: stopSync holds for the rest of its life, as it does for the page about to reload
beforeEach(() => vi.resetModules());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** A server that never answers `stuck`; the browser gives a request up only when it is aborted. */
const server = (stuck?: string) => {
  const sent: string[] = [];
  vi.stubGlobal('fetch', (_u: string, init: RequestInit) => new Promise((ok, no) => {
    const give = () => no(new DOMException('aborted', 'AbortError'));
    if (init.signal?.aborted) return give();
    sent.push(String(init.method));
    init.signal?.addEventListener('abort', give);
    if (init.method !== stuck) ok(Response.json(init.method === 'GET' ? null : { ok: true }));
  }));
  return sent;
};

for (const stuck of ['GET', 'PUT']) it(`stopSync gives up a ${stuck} that is never answered, and refuses new syncs`, async () => {
  const { stopSync, syncNow } = await import('./sync');
  const sent = server(stuck);
  const first = syncNow().catch((e: Error) => e);
  await vi.waitFor(() => expect(sent).toContain(stuck));
  await stopSync();
  expect(await first).toBeInstanceOf(Error);
  await expect(syncNow()).rejects.toThrow('stopped');
  expect(sent).toEqual(stuck === 'GET' ? ['GET'] : ['GET', 'PUT']);
}, 5000);

it('a sync stopped between its download and its upload uploads nothing', async () => {
  const { stopSync, syncNow } = await import('./sync');
  const sent = server();
  const first = syncNow().catch((e: Error) => e);
  await vi.waitFor(() => expect(sent).toEqual(['GET']));
  await stopSync();
  expect(await first).toBeInstanceOf(Error);
  expect(sent).toEqual(['GET']); // no copy of a database being deleted goes over the account's
}, 5000);

it('a request nothing ever answers ends by itself', async () => {
  const { REQUEST_MS, syncNow } = await import('./sync');
  vi.useFakeTimers({ toFake: ['setTimeout'] }); // fake-indexeddb needs the real setImmediate
  server('GET');
  const first = syncNow().catch((e: Error) => e);
  await vi.advanceTimersByTimeAsync(REQUEST_MS);
  expect(await first).toBeInstanceOf(Error);
}, 5000);
