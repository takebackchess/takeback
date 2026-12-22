import { describe, expect, it } from 'vitest';
import { formatScore } from './score';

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
