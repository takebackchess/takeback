import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { bestGuess, clampMate, engineCp, points, recordGuess } from './guess';

describe('guess scoring', () => {
  it('points', () => {
    expect(points(50, 50)).toBe(10);
    expect(points(0, 30)).toBe(8);
    expect(points(-500, 300)).toBe(0);
    expect(points(1000, 1000)).toBe(10);
    expect(points(300, 50)).toBe(10); // better than the master
  });
  it('clampMate', () => {
    expect(clampMate({ mate: 3 })).toBe(1000);
    expect(clampMate({ mate: -2 })).toBe(-1000);
    expect(clampMate({ cp: 42 })).toBe(42);
    expect(clampMate({ cp: 2500 })).toBe(1000);
  });
  it('mate inputs do not crash and score sensibly', () => {
    expect(points(clampMate({ mate: 1 }), clampMate({ mate: 2 }))).toBe(10);
    expect(points(clampMate({ cp: 0 }), clampMate({ mate: 1 }))).toBe(0);
  });
});

describe('guess records', () => {
  it('keeps every attempt and returns the best share', async () => {
    expect(await bestGuess('opera')).toBeUndefined();
    await recordGuess('opera', 50, 90);
    await recordGuess('opera', 40, 50);
    await recordGuess('opera', 0, 0); // finished before any guess
    await recordGuess('immortal', 90, 90);
    expect(await bestGuess('opera')).toMatchObject({ score: 40, max: 50 });
  });
});

describe('engineCp', () => {
  const replies = (...scores: object[]) => { let i = 0; return async () => ({ score: scores[i++] }); };
  it('retries an empty score once, and never scores "no answer" as 0 cp', async () => {
    expect(await engineCp(replies({ cp: 40 }))).toBe(40);
    expect(await engineCp(replies({}, { mate: -2 }))).toBe(-1000);
    await expect(engineCp(replies({}, {}, { cp: 0 }))).rejects.toThrow('engine returned no evaluation');
  });
});
