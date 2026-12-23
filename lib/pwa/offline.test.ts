import { describe, expect, it } from 'vitest';
import { filesToFetch } from './offline';

const bands = (from: number, to: number) => Object.fromEntries(Array.from({ length: (to - from) / 100 + 1 }, (_, i) => [String(from + i * 100), 300]));
const index = { mix: bands(600, 2400), fork: bands(600, 2400), pin: bands(600, 2400) };
const mix = [1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800].map((b) => `/puzzles/mix/${b}.json`); // Storm and Race start 500 below
const fork = mix.slice(2).map((u) => u.replace('mix', 'fork'));

describe('filesToFetch', () => {
  it('takes the mix and each theme for the rating band and three bands either side, minus cached files', () => {
    expect(filesToFetch(index, 1500, ['fork'], new Set())).toEqual([...mix, ...fork]);
    expect(filesToFetch(index, 1550, ['fork'], new Set([mix[0], fork[6]]))).toEqual([...mix.slice(1), ...fork.slice(0, 6)]);
  });

  it('gives the mix only with no themes, and skips themes or bands the index lacks', () => {
    expect(filesToFetch(index, 1500, [], new Set())).toEqual(mix);
    expect(filesToFetch(index, 1500, ['nope'], new Set())).toEqual(mix);
    expect(filesToFetch(index, 700, [], new Set())).toEqual([600, 700, 800, 900, 1000].map((b) => `/puzzles/mix/${b}.json`));
  });
});
