import { describe, expect, it } from 'vitest';
import type { Tag } from '@/lib/analysis/tags';
import type { OpportunityRow } from '@/lib/types';
import { measured } from '@/lib/rates';
import { blindSpots } from './blindSpots';
import { opponentElo } from './opponentElo';

const row = (gameId: string, date: number, available: Tag[], missed: Tag[] = [], undated?: true): OpportunityRow =>
  ({ gameId, ply: 10, date, phase: 'middlegame', bad: missed.length > 0, available, missed, ...(undated && { undated }) });
// game ids in the selection half (what leaks rank on) and in the measurement half
const ids = Array.from({ length: 200 }, (_, i) => `g${i}`);
const S = ids.filter((id) => !measured(id)), M = ids.filter(measured);

describe('blindSpots', () => {
  it('ranks missed games per pattern, worst first, without provisional tags', () => {
    const rows = [
      row(S[0], 3, ['missed_fork', 'back_rank'], ['missed_fork']),
      row(S[0], 3, ['missed_fork'], ['missed_fork']), // the same game counts once
      row(S[1], 2, ['missed_fork', 'back_rank', 'wrong_trade'], ['missed_fork', 'back_rank', 'wrong_trade']),
      row(S[2], 1, ['back_rank', 'hung_piece']),
    ];
    expect(blindSpots(rows)).toEqual({ early: true, spots: [
      { tag: 'missed_fork', missed: 2, games: 2 },
      { tag: 'back_rank', missed: 1, games: 3 },
    ] });
  });
  it('reads only the newest 30 dated games and keeps the top n', () => {
    const rows = Array.from({ length: 40 }, (_, i) => row(S[i], i, ['hung_piece', 'missed_pin'], i < 10 ? ['missed_pin'] : ['hung_piece']));
    rows.push(row('undated', 100, ['missed_mate'], ['missed_mate'], true));
    // ranked on the newest 30, counted over all of them, as the profile counts
    expect(blindSpots(rows, 1)).toEqual({ early: false, spots: [{ tag: 'hung_piece', missed: 30, games: 40 }] });
  });
  it('once a pattern has enough games, names what the plan trains, not one seen in a game or two', () => {
    const rows = [...Array.from({ length: 12 }, (_, i) => row(S[i], i, ['missed_fork'], i < 3 ? ['missed_fork'] : [])), ...[0, 1, 2, 3].map((i) => row(S[i], i, ['back_rank'], ['back_rank']))];
    expect(blindSpots(rows).spots.map((s) => s.tag)).toEqual(['missed_fork']);
  });
  it('ranks on the selection half only, as the plan and the profile do', () => {
    const rows = [row(M[0], 5, ['missed_mate'], ['missed_mate']), row(M[1], 4, ['missed_mate'], ['missed_mate']), row(S[0], 1, ['hung_piece'], ['hung_piece'])];
    expect(blindSpots(rows)).toEqual({ early: true, spots: [{ tag: 'hung_piece', missed: 1, games: 1 }] });
  });
  it('is empty with no misses', () => {
    expect(blindSpots([row('a', 1, ['hung_piece'])]).spots).toEqual([]);
  });
});

describe('opponentElo', () => {
  const pgn = '[White "me"]\n[Black "them"]\n[WhiteElo "1850"]\n[BlackElo "1934"]\n\n1. e4 *';
  it("reads the other side's rating", () => {
    expect(opponentElo(pgn, 'white')).toBe(1934);
    expect(opponentElo(pgn, 'black')).toBe(1850);
  });
  it('is undefined when missing or not a number', () => {
    expect(opponentElo('[WhiteElo "?"]', 'black')).toBeUndefined();
    expect(opponentElo('[White "x"]', 'black')).toBeUndefined();
  });
});
