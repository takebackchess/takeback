import { describe, expect, it } from 'vitest';
import { mistakeLine } from './mistakeLine';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const SCANDI = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 2';

describe('mistakeLine', () => {
  it('the engine line up to five plies, quiet moves included', () => {
    expect(mistakeLine(SCANDI, 'e4d5', ['exd5', 'Qxd5', 'Nc3', 'Qa5', 'd4', 'Nf6'])).toEqual(['e4d5', 'd8d5', 'b1c3', 'd5a5', 'd2d4']);
    expect(mistakeLine(START, 'e2e4', ['e4', 'e5', 'Nf3'])).toEqual(['e2e4', 'e7e5', 'g1f3']);
  });

  it('ends on your move: a trailing reply is dropped', () => {
    expect(mistakeLine(SCANDI, 'e4d5', ['exd5', 'Qxd5'])).toEqual(['e4d5']);
    expect(mistakeLine(SCANDI, 'e4d5', ['exd5', 'Qxd5', 'Nc3', 'Qa5'])).toEqual(['e4d5', 'd8d5', 'b1c3']);
  });

  it('a line ending in mate is kept whole', () => {
    expect(mistakeLine('6k1/5ppp/8/3p4/8/8/8/RR4K1 w - - 0 1', 'b1b7', ['Rb7', 'd4', 'Ra8#'])).toEqual(['b1b7', 'd5d4', 'a1a8']);
  });

  it('missing bestLine gives 1', () => {
    expect(mistakeLine(START, 'e2e4')).toEqual(['e2e4']);
    expect(mistakeLine(START, 'e2e4', [])).toEqual(['e2e4']);
  });

  it('promotion SAN converts with the promotion letter', () => {
    expect(mistakeLine('8/4P3/8/8/8/8/k7/4K3 w - - 0 1', 'e7e8n', ['e8=N'])).toEqual(['e7e8n']);
  });

  it('a line that disagrees with bestUci falls back to one move; an illegal move ends it', () => {
    expect(mistakeLine(SCANDI, 'b1c3', ['exd5', 'Qxd5', 'Nc3'])).toEqual(['b1c3']);
    expect(mistakeLine(SCANDI, 'e4d5', ['exd5', 'Qxd5', 'Ke3'])).toEqual(['e4d5']);
  });
});
