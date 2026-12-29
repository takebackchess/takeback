import { describe, expect, it } from 'vitest';
import type { GameRow, MoveRow } from '@/lib/types';
import { centreFits, centreOf, guideCentre, MIN_GAMES, roleFits, roleOf, TRY, type CentreFit } from './fit';
import { hint, made, taste, tasted, TASTE } from './find';
import { guide, GUIDES } from './guides';
import { readPicks, TRIO } from './picks';

const OPEN = 'r1bq1rk1/ppp2ppp/2n2n2/3p4/3P4/2N2N2/PPP2PPP/R1BQ1RK1'; // no pawn on the e file
const LOCKED = 'rnbq1rk1/pp3ppp/4p3/2ppP3/3P4/2P2N2/PP3PPP/RNBQ1RK1'; // d4-d5, e5-e6
const OTHER = 'r1bq1rk1/ppp2ppp/2np1n2/4p3/4P3/2NP1N2/PPP2PPP/R1BQ1RK1'; // e4-e5 alone
const row = (gameId: string, ply: number, board: string, cls: MoveRow['cls']) => ({ gameId, ply, fen: `${board} ${ply % 2 ? 'w' : 'b'} - - 0 ${20 + ply}`, san: '', uci: '', cls }) as MoveRow;

/** Games with 16 plies in `board` and 16 in OTHER. In every fourth game a side with `true` errs once more there. */
const games = (n: number, board: string, mine: boolean, theirs: boolean) => {
  const gs = Array.from({ length: n }, (_, i) => ({ id: `g${i}`, userColor: 'white' }) as GameRow);
  const moves = gs.flatMap((g, i) => Array.from({ length: 32 }, (_, k) => {
    const ply = 17 + k, here = k < 16, white = ply % 2 === 1;
    const bad = here ? (white ? mine : theirs) && k % 8 < 2 && i % 4 > 0 : k === 16 + (i % 4) * 2 || k === 17 + (i % 3) * 2;
    return row(g.id, ply, here ? board : OTHER, bad ? 'mistake' : 'best');
  }));
  return { gs, moves };
};
const verdict = (g: ReturnType<typeof games>, c: 'open' | 'locked') => centreFits(g.gs, g.moves).find((x) => x.centre === c)!.verdict;

describe('centres', () => {
  it('tells open, locked and other centres apart', () => {
    expect([OPEN, LOCKED, OTHER].map((b) => centreOf(`${b} w - - 0 20`))).toEqual(['open', 'locked', null]);
  });
  it('every suggestion leads to the centre it is made for', () => {
    for (const { centre, better, worse } of Object.values(TRY)) {
      expect(guideCentre(better)).toBe(centre);
      expect(guideCentre(worse)).not.toBe(centre);
    }
  });
  it('speaks up only when you do better or worse than your opponents there', () => {
    expect(verdict(games(24, OPEN, false, true), 'open')).toBe('better');
    expect(verdict(games(24, OPEN, true, false), 'open')).toBe('worse');
    expect(verdict(games(24, LOCKED, false, true), 'locked')).toBe('better');
    expect(verdict(games(24, OPEN, true, true), 'open')).toBe('even'); // hard for both: says nothing about you
    expect(verdict(games(MIN_GAMES - 1, OPEN, false, true), 'open')).toBe('few');
    expect(centreFits([], []).map((c) => c.verdict)).toEqual(['few', 'few']);
  });
});

describe('roles', () => {
  const game = (id: string, userColor: 'white' | 'black', moves: string) => ({ id, userColor, result: '1-0', pgn: `[Event "x"]\n\n${moves} 1-0` }) as GameRow;
  const fit = (verdict: CentreFit['verdict']) => [{ centre: 'open', verdict }, { centre: 'locked', verdict }] as CentreFit[];
  it('sorts games by what you had to answer', () => {
    expect(roleOf(game('a', 'white', '1. c4 e5'))).toBe('w');
    expect(roleOf(game('a', 'black', '1. e4 { [%clk 0:10:00] } 1... c5'))).toBe('e4');
    expect(roleOf(game('a', 'black', '1.d4 d5'))).toBe('d4');
    expect(roleOf(game('a', 'black', '1. c4 e5 2. e4'))).toBeUndefined();
    expect(roleOf({ userColor: 'white', pgn: '[FEN "8/8/8/8/8/8/8/8 w - - 0 1"]\n\n1. e4' })).toBeUndefined();
  });
  it('suggests nothing without a finding, and never what you play already', () => {
    const french = Array.from({ length: 6 }, (_, i) => game(`f${i}`, 'black', '1. e4 e6 2. d4 d5'));
    const of = (v: CentreFit['verdict']) => Object.fromEntries(roleFits(french, [], fit(v)).map((r) => [r.role, r]));
    expect(of('even').w).toMatchObject({ advice: 'few', now: undefined });
    expect(of('even').w.next).toBeUndefined();
    expect(of('better').w.next).toBe('scotch');
    expect(of('better').e4).toMatchObject({ advice: 'keep', now: { name: 'French Defense', games: 6 } });
    expect(of('better').e4.next).toBeUndefined();
    expect(of('worse').e4.next).toBe('caro-kann');
  });
});

describe('three to try', () => {
  it('has three guides of each colour, each long enough', () => {
    for (const side of ['w', 'b'] as const) for (const id of TRIO[side]) {
      const g = guide(id)!;
      expect(g.side).toBe(side);
      expect(g.line.length).toBeGreaterThanOrEqual(g.start + TASTE * 2);
    }
  });
  it('shows the next move on the line, and ends after your moves are answered', () => {
    for (const id of [...TRIO.w, ...TRIO.b]) {
      let g = taste(id), shown = 0;
      while (!tasted(g)) { if (hint(g)) shown++; g = { ...g, moves: [...g.moves, guide(id)!.line[g.moves.length]] }; }
      expect([id, shown, made(g)]).toEqual([id, TASTE, TASTE]);
    }
    const off = { ...taste('caro-kann'), moves: ['e4', 'c6', 'd4', 'a6', 'c4'] };
    expect(hint(off)).toBeUndefined();
  });
  it('drops what is no guide of the colour', () => {
    expect(readPicks({ w: 'london', b: 'london', seen: 1 })).toEqual({ w: 'london' });
    expect([undefined, 'x', { w: 3 }].map(readPicks)).toEqual([{}, {}, {}]);
    expect(GUIDES.every((g) => readPicks({ [g.side]: g.id })[g.side] === g.id)).toBe(true);
  });
});
