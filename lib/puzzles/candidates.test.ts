import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import type { AttemptRow } from '@/lib/types';
import { candidateStats, judgeCandidates, moveKinds } from './candidates';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const kinds = (fen: string, uci: string) => moveKinds(new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4) }));

describe('moveKinds', () => {
  it('tags quiet, pawn and king moves', () => {
    expect(kinds(START, 'e2e4')).toEqual(['quiet', 'pawn']);
    expect(kinds(START, 'g1f3')).toEqual(['quiet']);
    expect(kinds('4k3/8/8/8/2B5/8/8/4K3 w - - 0 1', 'e1d1')).toEqual(['quiet', 'king']);
  });
  it('tells retreats and backward captures by the mover’s side', () => {
    expect(kinds('4k3/8/8/8/2B5/8/8/4K3 w - - 0 1', 'c4b3')).toEqual(['quiet', 'retreat']);
    expect(kinds('4k3/8/8/8/2B5/1p6/8/4K3 w - - 0 1', 'c4b3')).toEqual(['backCapture']);
    expect(kinds('4k3/8/8/3n4/8/8/8/4K3 b - - 0 1', 'd5b6')).toEqual(['quiet', 'retreat']);
  });
  it('a check is not quiet', () => {
    expect(kinds('4k3/4p3/8/8/8/8/8/4R1K1 w - - 0 1', 'e1e7')).toEqual(['capture', 'check']);
    expect(kinds('4k3/8/8/8/8/8/8/3QK3 w - - 0 1', 'd1d7')).toEqual(['check']);
  });
});

describe('judgeCandidates', () => {
  it('lists the good engine moves you left out, not the bad ones', () => {
    const lines = [{ uci: 'e2e4', score: { cp: 30 } }, { uci: 'd2d4', score: { cp: 28 } }, { uci: 'g1f3', score: { cp: 25 } }, { uci: 'a2a3', score: { cp: -200 } }];
    const r = judgeCandidates(START, ['d2d4', 'c2c4'], lines)!;
    expect(r.bestListed).toBe(false);
    expect(r.missed.map((m) => m.san)).toEqual(['e4', 'Nf3']);
    expect(r.missedKinds).toEqual(['quiet', 'pawn', 'quiet']);
  });
  it('scores from the side to move', () => {
    const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const r = judgeCandidates(fen, ['c7c5'], [{ uci: 'c7c5', score: { cp: -30 } }, { uci: 'e7e5', score: { cp: -35 } }, { uci: 'a7a6', score: { cp: 150 } }])!;
    expect(r.bestListed).toBe(true);
    expect(r.best).toBe('c5');
    expect(r.missed.map((m) => m.uci)).toEqual(['e7e5']);
  });
  it('says nothing without engine lines', () => {
    expect(judgeCandidates(START, ['e2e4'], [])).toBeUndefined();
  });
});

describe('candidateStats', () => {
  const a = (x: Partial<AttemptRow>): AttemptRow => ({ puzzleId: 'p', mode: 'rated', solved: true, timeMs: 1, at: 1, ...x });
  it('counts only attempts with a list, most missed kinds first', () => {
    const s = candidateStats([
      a({ cands: 3, bestListed: true, missedKinds: ['quiet'] }),
      a({ cands: 2, bestListed: false, missedKinds: ['retreat', 'quiet', 'nonsense'] }),
      a({ cands: 2 }), // engine down: listed, not judged
      a({ bestListed: false, missedKinds: ['check'] }), // no list: ignored
    ]);
    expect(s).toEqual({ n: 3, judged: 2, listed: 1, kinds: [['quiet', 2], ['retreat', 1]] });
  });
});
