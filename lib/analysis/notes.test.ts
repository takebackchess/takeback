import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { grade, mateNote, moveNotes } from './notes';
import type { MoveRow } from '@/lib/types';

/** Replays SAN moves into rows; `loss` gives each move's win-chance drop, `cls` its stored class. */
function rows(sans: string[], loss = 5, cls: MoveRow['cls'] = 'good'): MoveRow[] {
  const c = new Chess();
  return sans.map((san, i) => {
    const fen = c.fen();
    const m = c.move(san);
    return { gameId: 'g', ply: i + 1, fen, san: m.san, uci: m.from + m.to + (m.promotion ?? ''), cls, winBefore: 50, winAfter: 50 - loss };
  });
}
const last = (sans: string[], loss = 5, cls?: MoveRow['cls']) => { const r = rows(sans, loss, cls); return moveNotes(r, r.length - 1); };

describe('move grades', () => {
  it('shows a small loss on a good move as imprecise, and leaves other classes alone', () => {
    const [m] = rows(['e4'], 5);
    expect(grade(m)).toBe('imprecise');
    expect(grade({ ...m, winAfter: 48 })).toBe('good');
    expect(grade({ ...m, cls: 'mistake' })).toBe('mistake');
  });
});

describe('plan notes', () => {
  it('flags an early queen sortie', () => expect(last(['e4', 'e5', 'Qh5'])).toContain('early_queen'));
  it('flags a knight on the rim', () => expect(last(['Na3'])).toContain('rim_knight'));
  it('flags the same piece moved twice before development', () => expect(last(['Nf3', 'e5', 'Ng5'])).toContain('same_piece'));
  it('flags a king walk that gives up castling', () => expect(last(['e4', 'e5', 'Ke2'])).toContain('castling_lost'));
  it('flags a pawn leaving a castled king', () => {
    expect(last(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd3', 'd6', 'c3', 'O-O', 'Nbd2', 'a6', 'Re1', 'Ba7', 'Nf1', 'h6', 'g4'])).toContain('king_cover');
  });
  it('keeps the opening rules of thumb quiet at the strong level, not the king cover', () => {
    const r = rows(['e4', 'e5', 'Qh5']);
    expect(moveNotes(r, 2, 'club')).toContain('early_queen');
    expect(moveNotes(r, 2, 'strong')).toEqual([]);
    const k = rows(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O', 'Nf6', 'd3', 'd6', 'c3', 'O-O', 'Nbd2', 'a6', 'Re1', 'Ba7', 'Nf1', 'h6', 'g4']);
    expect(moveNotes(k, k.length - 1, 'strong')).toContain('king_cover');
  });
  it('says nothing about a move the engine rates best or that cost nothing', () => {
    expect(last(['e4', 'e5', 'Qh5'], 5, 'best')).toEqual([]);
    expect(last(['e4', 'e5', 'Qh5'], 1)).toEqual([]);
  });
});

it('a move that allows or misses a mate in one is no good move', () => {
  const row = (fen: string, uci: string) => ({ fen, uci }) as MoveRow;
  const scholar = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
  expect(mateNote(row(scholar, 'a7a6'))).toBe('allows');
  expect(mateNote(row(scholar, 'g7g6'))).toBeUndefined();
  const open = scholar.replace(' b ', ' w ');
  expect(mateNote(row(open, 'b1c3'))).toBe('missed');
  expect(mateNote(row(open, 'h5f7'))).toBeUndefined();
});
