import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { asQueen, toSan } from '@/lib/play/game';
import { sanFromLocal } from '@/lib/play/notation';
import { createSession } from './session';
import type { AttemptRow } from '@/lib/types';
import { depthSplit, fenPly, moveNo, lineMoves, lineSteps, lineTokens, offLine, sameMove, tryMove, winCost, costs } from './line';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('offLine: a move off the stored line, as the engine weighs it', () => {
  it('as good solves, counting the move; worse is a miss', () => {
    expect(offLine(true, true)).toBe(1);
    expect(offLine(true, false)).toBe(1);
    expect(offLine(false, true)).toBeNull();
    expect(offLine(false, false)).toBeNull();
  });

  it('an engine that cannot say: no verdict on the first move, solved up to there (move not counted) after it', () => {
    expect(offLine(undefined, true)).toBeUndefined();
    expect(offLine(undefined, false)).toBe(0);
  });
});

describe('typed lines', () => {
  it('splits a line and drops move numbers', () => {
    expect(lineMoves(' Nf3 e4  Qa4 ')).toEqual(['Nf3', 'e4', 'Qa4']);
    expect(lineMoves('1. e4 e5 2.Nf3 2...Nc6')).toEqual(['e4', 'e5', 'Nf3', 'Nc6']);
    expect(lineMoves('')).toEqual([]);
  });

  it('compares a typed move with the real one, in SAN or UCI', () => {
    expect(sameMove(AFTER_E4, 'e5', 'e7e5')).toBe(true);
    expect(sameMove(AFTER_E4, 'e7e5', 'e7e5')).toBe(true);
    expect(sameMove(AFTER_E4, 'e6', 'e7e5')).toBe(false);
    expect(sameMove(AFTER_E4, 'Zz9', 'e7e5')).toBe(false);
    expect(sameMove(START, 'e5', 'e7e5')).toBe(false); // not legal for the side to move
  });
});

describe('depthSplit', () => {
  const NOW = 100 * 86_400_000;
  const a = (at: number, depth?: number, of?: number) => ({ puzzleId: 'x', mode: 'rated', solved: depth === of, timeMs: 1, at, depth, of }) as AttemptRow;
  it('sums lines of two or more moves, the last 30 days against before', () => {
    const s = depthSplit([a(NOW, 1, 3), a(NOW - 86_400_000, 2, 2), a(NOW - 40 * 86_400_000, 0, 2), a(NOW, 1, 1), a(NOW)], NOW);
    expect(s).toEqual({ recent: { depth: 3, of: 5, n: 2 }, before: { depth: 0, of: 2, n: 1 } });
  });
});

describe('lineMoves, loose input', () => {
  it('drops move numbers in every form and results, and reads e8q as e8=Q', () => {
    expect(lineMoves('12… Nf6 13 Nf3 1-0')).toEqual(['Nf6', 'Nf3']);
    expect(lineMoves('1.e4 e5 2... Nc6 *')).toEqual(['e4', 'e5', 'Nc6']);
    expect(lineMoves('e8q e7e8q')).toEqual(['e8=Q', 'e7e8q']);
  });
});

describe('moves as people write them', () => {
  it('a number apart from its dots, e.p., ++ and evaluation signs are no moves of their own (122, 124)', () => {
    expect(lineMoves('1. ... Nxd5 2. exd6 e.p. Qh4++ ± 3. ♘f3')).toEqual(['Nxd5', 'exd6', 'Qh4+', 'Nf3']);
    expect(lineMoves('1. …Nxd5 ... e4')).toEqual(['Nxd5', 'e4']);
    expect(tryMove(new Chess('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1'), 'exd6 e.p.')?.san).toBe('exd6');
  });
  it('the king onto its own rook castles; no other piece does, and only when it may (123)', () => {
    const san = (fen: string, s: string) => tryMove(new Chess(fen), s)?.san;
    expect(san('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'e1h1')).toBe('O-O');
    expect(san('r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1', 'e8a8')).toBe('O-O-O');
    expect(san('r3k2r/8/8/8/8/8/8/R3K2R w - - 0 1', 'e1h1')).toBeUndefined();
    expect(san('4k3/8/8/8/8/8/K7/4R2N w - - 0 1', 'e1h1')).toBeUndefined();
    expect(createSession('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', ['e1g1']).play('e1h1').kind).toBe('solved');
  });
  it('a move is numbered as its board says, a set-up start with Black to move included (116)', () => {
    expect([START, AFTER_E4, '4k3/8/7p/8/8/8/8/3RK3 b - - 0 40', '4k3/8/7p/8/8/8/8/3RK3 w - - 0 41'].map(moveNo)).toEqual(['1.', '1...', '40...', '41.']);
    expect([START, AFTER_E4].map(fenPly)).toEqual([1, 2]);
  });
});

describe('a result line to step through', () => {
  it('reads SAN or UCI, stops at an illegal move, and numbers from the position', () => {
    const steps = lineSteps(AFTER_E4, ['e7e5', 'Nf3', 'Ke9', 'Nc6']);
    expect(steps.map((s) => s.san)).toEqual(['e5', 'Nf3']);
    expect(steps[0].last).toEqual(['e7', 'e5']);
    expect(lineTokens(AFTER_E4, steps)).toEqual(['1... e5', '2. Nf3']);
    expect(lineTokens(START, lineSteps(START, ['e4', 'e5', 'Nf3']))).toEqual(['1. e4', 'e5', '2. Nf3']);
  });
  it('the game move costs what the analysis says it lost', () => {
    expect(winCost({ winBefore: 30, winAfter: 17 })).toBe(13);
    expect(winCost({ winBefore: 30, winAfter: 31 })).toBe(0);
    expect(winCost({ winBefore: 30 })).toBeUndefined();
  });
  it('a cost under 1 point is the eval noise, not said (it would read "cost 1%")', () => {
    expect([0, 0.6, 0.99, undefined].map(costs)).toEqual([false, false, false, false]);
    expect([1, 13].map(costs)).toEqual([true, true]);
  });
});

describe('a typed promotion', () => {
  const fen = '3r3k/4P3/8/8/8/8/8/4K3 w - - 0 1';
  const san = (s: string) => tryMove(new Chess(fen), s)?.san;
  it('is never read as a knight when its piece is missing', () => {
    for (const s of ['e8', 'e7e8', 'e7-e8', 'exd8', 'e7xd8']) {
      expect(san(s), s).toBeUndefined();
      expect(asQueen(fen, s), s).toMatch(/^(e8|exd8)=Q\+$/); // what "Which piece?" gives as the example
    }
    expect(asQueen(fen, 'Kf1')).toBeNull();
    expect(createSession(fen, ['e7e8q']).play('e7e8')).toEqual({ kind: 'wrong' });
  });
  it('takes its piece in any spelling, in the puzzle box and the move box alike', () => {
    for (const s of ['e8q', 'e8Q', 'e8=q', 'e8=Q', 'e7e8q', 'e7-e8q', 'e7e8=q', sanFromLocal('e7e8d', 'de'), sanFromLocal('e8=D', 'de'), sanFromLocal('e8ф', 'ru'), sanFromLocal('e7e8d', 'es')]) {
      expect(san(s), s).toBe('e8=Q+');
      expect(toSan(fen, s), s).toBe('e8=Q+');
      expect(createSession(fen, ['e7e8q']).play(s).kind, s).toBe('solved');
    }
    expect(san(sanFromLocal('exd8s', 'de'))).toBe('exd8=N');
    expect(san(sanFromLocal('e8=t', 'es'))).toBe('e8=R+');
    expect(sanFromLocal('e8r', 'es')).toBe('e8r'); // the English rook: no one promotes to a king
  });
});
