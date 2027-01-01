import { describe, expect, it } from 'vitest';
import type { MoveRow } from '@/lib/types';
import { GLYPH } from '@/components/review/classes';
import { kindOf, KINDS, markOf, sacrifice, type Bad } from './mark';

// famous moves the books give two exclamation marks, and moves that only look like one
const GIVEN = [
  ["Morphy's Qb8+", '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16', 'b3b8'],
  ["Fischer's Na4", 'r2q1rk1/pp2ppbp/1np2np1/2Q3B1/3PP1b1/2N2N2/PP3PPP/3RKB1R b K - 6 11', 'b6a4'],
  ["Rubinstein's Rd2", '3r2k1/1b3ppp/pb2p3/1p2P3/1P2BPnP/P1r5/1B2Q2P/R4R1K b - - 0 23', 'd8d2'],
  ["Lasker's Qxh7+", 'rn3rk1/pbppq1pp/1p2pb2/4N2Q/3PN3/3B4/PPP2PPP/R3K2R w KQ - 6 11', 'h5h7'],
  ["Réti's Qd8+", 'rnb1kb1r/pp3ppp/2p5/4q3/4n3/3Q4/PPPB1PPP/2KR1BNR w kq - 0 9', 'd3d8'],
  ["Legal's Nxe5", 'rn1qkbnr/ppp2p1p/3p2p1/4p3/2B1P1b1/2N2N2/PPPP1PPP/R1BQK2R w KQkq - 0 5', 'f3e5'],
  ["Kasparov's Rd7", '7r/1R3p1p/6p1/1p6/2q5/5PP1/1Q1r3P/1K1k1B2 w - - 6 37', 'b7d7'],
];
const NOT = [
  ['a knight that was already lost takes a pawn', '3N2k1/pp4p1/7p/3q1p2/P2P3P/6P1/3R1P2/R5K1 w - - 0 31', 'd8b7'],
  ['an even exchange of knights', 'rnbqkb1r/pppp1ppp/8/4p3/4n3/3N4/PPPPPPPP/R1BQKBNR w KQkq - 0 1', 'd3e5'],
  ['a guarded piece attacked by its equal', 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3', 'f1b5'],
  ['a pawn given up', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'f2f4'],
  ['a new queen that is taken at once costs a pawn', '1r4k1/P7/8/8/8/8/8/6K1 w - - 0 1', 'a7a8q'],
];

describe('sacrifice', () => {
  it.each(GIVEN)('%s gives a piece', (_, fen, uci) => expect(sacrifice({ fen, uci })).toBeDefined());
  it.each(NOT)('%s is no sacrifice', (_, fen, uci) => expect(sacrifice({ fen, uci })).toBeUndefined());
  it('a pinned guard cannot take', () => expect(sacrifice({ fen: '4k3/4r3/8/8/8/8/8/B3R1K1 w - - 0 1', uci: 'a1g7' })).toBeUndefined());
});

const row = (over: Partial<MoveRow>) => ({ fen: GIVEN[0][1], uci: GIVEN[0][2], bestUci: GIVEN[0][2], cls: 'best', winBefore: 80, winAfter: 80, gap: 40, ...over }) as MoveRow;
describe('markOf', () => {
  it.each<[string, Partial<MoveRow>, string | undefined]>([
    ['a sacrifice that is needed', {}, 'brilliant'],
    ['won just as well without it', { winBefore: 97, winAfter: 97, gap: 7 }, 'best'],
    ['still worse after it', { winBefore: 49, winAfter: 49 }, 'great'],
    ['the next best move costs under twenty', { winBefore: 49, winAfter: 49, gap: 19.9 }, 'best'],
    ['the next best move costs twenty', { winBefore: 49, winAfter: 49, gap: 20 }, 'great'],
    ['the only move in a bad position', { winBefore: 40, winAfter: 40 }, 'great'],
    ['the only move in a lost one', { winBefore: 39, winAfter: 39 }, 'best'],
    ['the second best move not known', { gap: undefined }, 'best'],
    ['two points lost', { cls: 'good', bestUci: 'a1a2', winAfter: 78 }, 'good'],
    ['a little less than two', { cls: 'good', bestUci: 'a1a2', winAfter: 78.1, gap: undefined }, 'excellent'],
    ['four points lost is imprecise', { cls: 'good', bestUci: 'a1a2', winAfter: 76 }, undefined],
    ['a blunder', { cls: 'blunder', bestUci: 'a1a2', winAfter: 10 }, undefined],
    ['not analysed', { cls: undefined, winBefore: undefined, winAfter: undefined, gap: undefined }, undefined],
  ])('%s', (_, over, want) => expect(markOf(row(over))).toBe(want));
  it('taking straight back is not a great move', () => {
    const m = row({ winBefore: 49, winAfter: 49 });
    expect(markOf(m, row({ uci: 'a1' + m.uci.slice(2, 4) }))).toBe('best');
    expect(markOf(m, row({ uci: 'a1a2' }))).toBe('great');
  });
  it('one sign, one kind', () => {
    const signs = KINDS.map((k) => (k in GLYPH ? GLYPH[k as Bad] : k));
    expect(new Set(signs).size).toBe(KINDS.length);
  });
  it('kindOf names the bad moves too', () => {
    expect(kindOf(row({ cls: 'blunder', bestUci: 'a1a2', winAfter: 10 }))).toBe('blunder');
    expect(kindOf(row({ cls: 'good', bestUci: 'a1a2', winAfter: 76 }))).toBe('inaccuracy'); // a small loss has the same sign, so the same name
    expect(kindOf(row({ cls: 'missedWin', bestUci: 'a1a2', winAfter: 50 }))).toBe('blunder'); // as signOf signs it
    expect(kindOf(row({ cls: 'missedWin', bestUci: 'a1a2', winAfter: 50.1 }))).toBe('missedWin');
    expect(kindOf(row({}))).toBe('brilliant');
    expect(kindOf(row({ cls: undefined, winBefore: undefined, winAfter: undefined, gap: undefined }))).toBeUndefined();
  });
});
