import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { hubCounts } from './ready';

vi.mock('@/lib/openings/repertoire', async (orig) => ({ ...(await orig<typeof import('@/lib/openings/repertoire')>()), loadRepertoire: () => Promise.reject(new Error('broken')) }));

it('a failed repertoire read leaves the other tiles their counts', async () => {
  const c = await hubCounts(Date.UTC(2026, 10, 13, 12));
  expect(c.repertoire).toBeUndefined();
  expect(c.gaps).toBeUndefined();
  expect(c.endgames).toBeUndefined();
  expect(c.threat).toBeDefined();
  expect(c.critical).toBeDefined();
});
