import { describe, expect, it } from 'vitest';
import { countable } from './motion';

describe('countable', () => {
  it('reads plain numbers and keeps their decimals', () => {
    expect(countable('42')).toEqual({ n: 42, dec: 0 });
    expect(countable('62.3')).toEqual({ n: 62.3, dec: 1 });
  });
  it('skips anything else', () => {
    for (const s of ['—', '3 / 7', '', '1,500', '-2']) expect(countable(s)).toBeUndefined();
  });
});
