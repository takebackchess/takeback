import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import type { MoveRow } from '@/lib/types';
import { movePlacement, fromFen, toBoardFen, pieceCount, randomPosition, nearest, realPosition, ownPosition, MemoryLoadError } from '@/lib/memory/positions';

function mulberry32(a: number) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const START = new Chess().fen();

describe('randomPosition', () => {
  for (const n of [2, 3, 8, 16, 31, 32]) {
    it(`is legal with ${n} pieces`, () => {
      for (let seed = 1; seed <= 20; seed++) {
        const fen = randomPosition(n, mulberry32(seed));
        const c = new Chess(fen);
        const p = fromFen(fen);
        expect(pieceCount(p)).toBe(n);
        expect(Object.entries(p).some(([sq, pc]) => (pc === 'P' || pc === 'p') && /[18]$/.test(sq))).toBe(false);
        const flipped = new Chess(fen.replace(' w ', ' b '));
        expect(flipped.isCheck()).toBe(false);
        expect(c.turn()).toBe('w');
      }
    });
  }
  it('n = 2 is only the kings', () => {
    expect(Object.values(fromFen(randomPosition(2, mulberry32(7)))).sort().join('')).toBe('Kk');
  });
});

describe('fromFen / toBoardFen', () => {
  it('round-trips the start position', () => {
    expect(toBoardFen(fromFen(START))).toBe(START.split(' ')[0]);
  });
});

describe('nearest', () => {
  it('picks the closest count, lower on a tie', () => {
    expect(nearest({ 4: ['a'], 8: ['b'] }, 6)).toEqual({ count: 4, items: ['a'] });
    expect(nearest({}, 6)).toBeNull();
  });
});

describe('realPosition', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('rejects with MemoryLoadError on 404, then recovers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(realPosition(6)).rejects.toBeInstanceOf(MemoryLoadError);
    const board = '4k3/8/8/8/8/8/8/4K3';
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ generated: 'x', source: 's', positions: { 4: ['4k3/8/8/8/8/8/PP6/4K3'], 8: [board] } }) })));
    expect(await realPosition(5, mulberry32(1))).toEqual({ fen: '4k3/8/8/8/8/8/PP6/4K3 w - - 0 1', count: 4 });
  });
});

describe('ownPosition', () => {
  beforeEach(() => db.moves.clear());
  const row = (ply: number, fen: string): MoveRow => ({ gameId: 'g', ply, fen, san: 'x', uci: 'x' });
  it('null when empty, nearest count otherwise', async () => {
    expect(await ownPosition(10)).toBeNull();
    await db.moves.bulkAdd([row(0, START), row(1, '4k3/8/8/8/8/8/8/4K3 b - - 0 1')]);
    expect(await ownPosition(30, mulberry32(1))).toEqual({ fen: START, count: 32 });
    expect(await ownPosition(3, mulberry32(1))).toEqual({ fen: '4k3/8/8/8/8/8/8/4K3 b - - 0 1', count: 2 });
  });
});

describe('movePlacement', () => {
  it('pawn diagonal beside an enemy pawn keeps the enemy pawn', () => {
    const p = fromFen('8/8/8/3pP3/8/8/8/8');
    expect(toBoardFen(movePlacement(p, 'e5', 'd6'))).toBe('8/8/3P4/3p4/8/8/8/8');
  });
  it('king two files keeps the rook in place', () => {
    const p = fromFen('8/8/8/8/8/8/8/4K2R');
    expect(toBoardFen(movePlacement(p, 'e1', 'g1'))).toBe('8/8/8/8/8/8/8/6KR');
  });
  it('moving onto a piece replaces it', () => {
    const p = fromFen('8/8/8/8/8/8/8/Rr6');
    expect(toBoardFen(movePlacement(p, 'a1', 'b1'))).toBe('8/8/8/8/8/8/8/1R6');
  });
});
