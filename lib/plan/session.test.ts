import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import type { DueItem } from './due';
import type { Part } from './run';
import { dropRun, loadRun, newRun, nextStep, saveRun, standIn, stepId } from './session';

const NOW = new Date(2026, 11, 29, 12).getTime(), DAY = 86_400_000;
const part = (kind: Part['kind'], more: Partial<Part> = {}): Part => ({ kind, why: { key: 'plan.why.level' }, ...more } as Part);
const card = (id: string, ...tags: string[]) => ({ kind: 'cards', id, at: 0, mistake: { id, tags } }) as unknown as DueItem;
const line = { kind: 'lines', id: 'l1', at: 0, line: {} } as unknown as DueItem;

beforeEach(async () => {
  await Promise.all(db.tables.map((t) => t.clear()));
  vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
});

describe('the next position of a part', () => {
  const session = { parts: [], queue: [card('a'), card('b', 'missed_fork'), line], tags: [] };
  const id = async (p: Part, seen: string[] = []) => { const s = await nextStep(p, session, new Set(seen), NOW); return s && stepId(s); };
  it('takes what is due of its own first, each once', async () => {
    expect(await id(part('mistakes'))).toBe('a');
    expect(await id(part('mistakes'), ['a'])).toBe('b');
    expect(await id(part('opening'))).toBe('l1');
    expect(await id(part('pattern', { tag: 'missed_fork' }))).toBe('b');
  });
  it('counts a puzzle that stands in for a mistake as what it is', () => {
    const puzzle = (mode: 'targeted' | 'rated') => ({ puzzle: { id: 'p' }, mode }) as unknown as Parameters<typeof standIn>[1];
    expect(standIn(part('mistakes'), { item: card('a') })).toBeUndefined();
    expect(standIn(part('mistakes'), puzzle('targeted'))).toBe('like');
    expect(standIn(part('mistakes'), puzzle('rated'))).toBe('level');
    expect(standIn(part('pattern'), puzzle('targeted'))).toBeUndefined();
    expect(standIn(part('pattern'), puzzle('rated'))).toBe('level');
    expect(standIn(part('think'), puzzle('rated'))).toBeUndefined();
  });
  it('without puzzles goes on with whatever else of yours is due, and says so when that is gone too', async () => {
    expect(await id(part('opening'), ['l1'])).toBe('a');
    await expect(id(part('opening'), ['l1', 'a', 'b'])).rejects.toThrow();
  });
  it('a memory round never runs out', async () => {
    expect(await id(part('memory'), ['memory'])).toBe('memory');
  });
});

describe('the session kept on the device', () => {
  const parts = [part('mistakes'), part('opening'), part('level'), part('memory'), part('think')];
  it('has as many parts as its minutes hold', () => {
    expect([5, 15, 30, 45, 60].map((m) => newRun(m as 5, parts, NOW).parts.length)).toEqual([1, 2, 3, 4, 5]);
  });
  it('comes back the same day, finished or not, and never on another', async () => {
    await saveRun({ ...newRun(15, parts, NOW), ms: 60_000 });
    expect((await loadRun(NOW + 1000))?.ms).toBe(60_000);
    expect(await loadRun(NOW + DAY)).toBeUndefined();
    const late = new Date(2027, 0, 12, 23, 50).getTime();
    await saveRun(newRun(15, parts, late));
    expect(await loadRun(late + 20 * 60_000)).toBeDefined(); // across midnight it goes on
    await dropRun();
    expect(await loadRun(NOW)).toBeUndefined();
  });
});
