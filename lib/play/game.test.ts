import { describe, expect, it } from 'vitest';
import { createT } from '@/lib/i18n/t';
import { MESSAGES } from '@/lib/i18n/messages';
import { apply, fenParam, lastMove, moveNumber, newGame, pgn, resign, resultText, toSan, type GameState } from './game';

const en = createT('en', MESSAGES.en);
const play = (s: GameState, ...sans: string[]) => apply(s, ...sans);

describe('fenParam', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
  it('keeps a playable position and drops the rest', () => {
    expect(fenParam(` ${fen} `)).toBe(fen);
    expect(fenParam(null)).toBeNull();
    expect(fenParam('')).toBeNull();
    expect(fenParam('not a fen')).toBeNull();
    // the side not to move in check
    expect(fenParam('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1')).toBeNull();
    // checkmate: nothing to play
    expect(fenParam('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3')).toBeNull();
  });
  it('numbers moves from the start position', () => {
    const s = play(newGame('4k3/8/8/8/8/8/4P3/4K3 b - - 0 40'), 'Kd7', 'e4', 'Ke6');
    expect([0, 1, 2].map((i) => moveNumber(s, i))).toEqual(['40... ', '41. ', '']);
    expect([0, 1].map((i) => moveNumber(newGame(), i))).toEqual(['1. ', '']);
  });
});

describe('game', () => {
  it("gives the last move's squares, the king's for castling", () => {
    expect(lastMove(newGame())).toBeUndefined();
    expect(lastMove(play(newGame(), 'e4', 'e5'))).toEqual(['e7', 'e5']);
    expect(lastMove(play(newGame(), 'e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'O-O'))).toEqual(['e1', 'g1']);
    const k = newGame('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
    expect(lastMove(play(k, 'e4'))).toEqual(['e2', 'e4']);
  });

  it("fool's mate is checkmate, black wins", () => {
    const s = play(newGame(), 'f3', 'e5', 'g4', 'Qh4#');
    expect(s.status).toBe('checkmate');
    expect(s.winner).toBe('b');
    expect(resultText(s, 'w', en)).toBe('Checkmate. You lost.');
    expect(resultText(s, 'b', en)).toBe('Checkmate. You won.');
  });

  it('a stalemate line gives stalemate', () => {
    const t = apply(newGame('7k/8/6K1/8/8/8/8/5Q2 w - - 0 1'), 'Qf7');
    expect(t.status).toBe('stalemate');
    expect(resultText(t, 'w', en)).toBe('Stalemate. Draw.');
  });

  it('a repetition gives a threefold draw', () => {
    const s = play(newGame(), 'Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8');
    expect(s.status).toBe('draw');
    expect(s.reason).toBe('threefold repetition');
    expect(resultText(s, 'w', en)).toBe('Draw by threefold repetition.');
  });

  it('insufficient material ends the game', () => {
    const s = apply(newGame('k7/8/8/8/8/8/3p4/4K3 w - - 0 1'), 'Kxd2');
    expect(s).toMatchObject({ status: 'draw', reason: 'insufficient material' });
  });

  it('apply after the end returns the state unchanged', () => {
    const s = play(newGame(), 'f3', 'e5', 'g4', 'Qh4#');
    expect(apply(s, 'a3')).toBe(s);
    const r = resign(newGame(), 'w');
    expect(r).toMatchObject({ status: 'resigned', winner: 'b' });
    expect(apply(r, 'e4')).toBe(r);
    expect(resultText(r, 'w', en)).toBe('You resigned.');
  });

  it('toSan reads SAN or UCI and rejects illegal moves', () => {
    const fen = newGame().fen;
    expect(toSan(fen, 'e4')).toBe('e4');
    expect(toSan(fen, 'g1f3')).toBe('Nf3');
    expect(toSan(fen, 'e5')).toBeNull();
    expect(toSan(fen, 'zz')).toBeNull();
    const pawn = '8/4P3/8/8/8/8/k7/7K w - - 0 1';
    expect(toSan(pawn, 'e7e8n')).toBe('e8=N');
    expect(toSan(pawn, 'e8=q')).toBe('e8=Q');
    expect(toSan(pawn, 'e7e8')).toBeNull(); // never a silent knight
    expect(toSan(pawn, 'e8')).toBeNull();
  });

  it('pgn has the moves and the result', () => {
    const s = play(newGame(), 'f3', 'e5', 'g4', 'Qh4#');
    expect(pgn(s, 'You', 'Sprout')).toContain('1. f3 e5 2. g4 Qh4# 0-1');
  });

  it('copies no invisible direction marks, even in a name typed with them', () => {
    const name = String.fromCharCode(0x200f) + 'שחקן' + String.fromCharCode(0x2066, 0x2069);
    expect(pgn(play(newGame(), 'e4'), name, 'Sprout')).not.toMatch(/\p{Bidi_Control}/u);
  });
});

it('many moves at once end the game where one by one does, replaying it once (238)', () => {
  const shuffle = Array.from({ length: 6 }, () => ['Nf3', 'Nf6', 'Ng1', 'Ng8']).flat();
  for (const moves of [['f3', 'e5', 'g4', 'Qh4#', 'e4'], shuffle, ['e4', 'e5', 'Nf3']]) {
    expect(apply(newGame(), ...moves)).toEqual(moves.reduce((s, m) => apply(s, m), newGame()));
  }
  expect(() => apply(newGame(), 'e4', 'e4')).toThrow();
});
