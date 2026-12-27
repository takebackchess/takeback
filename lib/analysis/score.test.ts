import { describe, expect, it } from 'vitest';
import { formatScore, yourScore } from './score';

describe('formatScore', () => {
  it('shows pawns with a sign and mates with #', () => {
    expect(formatScore({ cp: 130 })).toBe('+1.3');
    expect(formatScore({ cp: -40 })).toBe('−0.4');
    expect(formatScore({ cp: 0 })).toBe('0.0');
    expect(formatScore({ cp: -4 })).toBe('0.0');
    expect(formatScore({ mate: 3 })).toBe('#3');
    expect(formatScore({ mate: -2 })).toBe('#−2');
  });
});

describe('yourScore', () => {
  it("counts from your side: a plus is good for you with either colour, mates too", () => {
    const t = ((_: string, v: { score: string }) => v.score) as unknown as Parameters<typeof yourScore>[2];
    const both = (s: Parameters<typeof yourScore>[0]) => [yourScore(s, 'white', t), yourScore(s, 'b', t)];
    expect(both({ cp: 550 })).toEqual(['+5.5', '−5.5']);
    expect(both({ cp: 0 })).toEqual(['0.0', '0.0']);
    expect(both({ mate: 3 })).toEqual(['#3', '#−3']);
    expect(both({ mate: -2 })).toEqual(['#−2', '#2']);
  });
});
