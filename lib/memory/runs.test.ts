import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { bestFor, loadAdaptive, loadSettings, realVsRandom, recordRun, saveAdaptive, saveSettings } from './runs';

beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); });

const run = (accuracy: number, at: number, source: 'real' | 'random' | 'own' = 'real', pieces = 8, seconds = 10) =>
  ({ pieces, seconds, source, accuracy, at });

describe('runs', () => {
  it('flags a new best only when it beats the old one', async () => {
    expect(await recordRun(run(70, 1))).toEqual({ first: true, newBest: false, best: 70 });
    expect(await recordRun(run(50, 2))).toEqual({ first: false, newBest: false, best: 70 });
    expect(await recordRun(run(80, 3))).toEqual({ first: false, newBest: true, best: 80 }); // a second, better run
  });

  it('bestFor ignores other settings', async () => {
    await recordRun(run(70, 1));
    await recordRun(run(99, 2, 'real', 8, 5));
    await recordRun(run(99, 3, 'random'));
    await recordRun(run(99, 4, 'real', 10));
    expect(await bestFor({ pieces: 8, seconds: 10, source: 'real' })).toBe(70);
    expect(await bestFor({ pieces: 6, seconds: 10, source: 'real' })).toBeUndefined();
  });

  it('realVsRandom averages the last 10 and hides thin samples', async () => {
    for (let i = 0; i < 12; i++) await recordRun(run(i < 2 ? 0 : 50, i));
    await recordRun(run(40, 100, 'random'));
    await recordRun(run(41, 101, 'random'));
    expect(await realVsRandom(8)).toEqual({ real: { avg: 50, n: 10 }, random: { avg: undefined, n: 2 } });
  });
});

describe('settings', () => {
  it('defaults, round-trips, and repairs bad fields', async () => {
    expect(await loadSettings()).toEqual({ pieces: 8, seconds: 10, source: 'real' });
    await saveSettings({ pieces: 12, seconds: 3, source: 'own' });
    expect(await loadSettings()).toEqual({ pieces: 12, seconds: 3, source: 'own' });
    await db.settings.put({ key: 'memorySettings', value: { pieces: 99, seconds: 3, source: 'x' } });
    expect(await loadSettings()).toEqual({ pieces: 8, seconds: 3, source: 'real' });
  });

  it('persists "Adjust automatically" alongside the setting', async () => {
    expect(await loadAdaptive()).toBe(true);
    await saveAdaptive(false);
    await saveSettings({ pieces: 6, seconds: 5, source: 'random' });
    expect(await loadAdaptive()).toBe(false);
    expect(await loadSettings()).toEqual({ pieces: 6, seconds: 5, source: 'random' });
  });
});
