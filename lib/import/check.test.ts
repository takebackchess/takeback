import { describe, expect, it } from 'vitest';
import { importProblem, validUsername } from '@/lib/import/check';

describe('import checks', () => {
  it('takes each site’s usernames: letters, digits, _ and -, within its length', () => {
    expect(validUsername('lichess', 'DrNykterstein')).toBe(true);
    expect(validUsername('lichess', 'ab')).toBe(true);
    expect(validUsername('chesscom', 'ab')).toBe(false);
    expect(validUsername('chesscom', 'hikaru_N-1')).toBe(true);
    expect(validUsername('chesscom', 'x'.repeat(26))).toBe(false);
    expect(validUsername('lichess', 'bad name!!')).toBe(false);
  });
  it('turns away a "Since" after "Until"', () => {
    expect(importProblem('lichess', 'bad name!!', '', '')).toBe('username');
    expect(importProblem('lichess', 'magnus', '2026-03-02', '2026-03-01')).toBe('range');
    expect(importProblem('chesscom', 'hikaru', '2026-03-01', '2026-03-01')).toBeNull();
    expect(importProblem('chesscom', 'hikaru', '2026-03-01', '')).toBeNull();
  });
});
