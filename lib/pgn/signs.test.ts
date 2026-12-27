import { describe, expect, it } from 'vitest';
import { plainMoves } from './signs';

describe('plainMoves', () => {
  it('writes figurines, promotions, en passant and double checks as plain moves', () => {
    expect(plainMoves('♘f3 ♞ f6 ♕︎h5 ♙e4 e8=♕+')).toBe('Nf3 Nf6 Qh5 e4 e8=Q+');
    expect(plainMoves('bxa8(Q) bxa8/Q+ bxa8(N)#')).toBe('bxa8=Q bxa8=Q+ bxa8=N#');
    for (const s of ['exd6 e.p.', 'exd6 e.p', 'exd6e.p.', 'exd6 ep', 'exd6 (e.p.)', 'exd6 e. p.', 'e5xd6 E.P.']) expect(plainMoves(s), s).toMatch(/^e5?xd6$/);
    expect(plainMoves('exd6 e.p.+ exd6+ e.p. Qh4++')).toBe('exd6+ exd6+ Qh4+');
  });
  it('drops evaluation signs, on a move or beside it', () => {
    expect(plainMoves('Nf3± Qh5+- Nc3-+ e4= e5+/- d4□ O-O∞ e4!!! e5!?⩲').split(' ')).toEqual(['Nf3', 'Qh5+', 'Nc3', 'e4', 'e5+', 'd4', 'O-O', 'e4!!', 'e5!?']);
    expect(plainMoves('Nf3 ± Nf6 +- d4 = d5 +/−').split(/\s+/).filter(Boolean)).toEqual(['Nf3', 'Nf6', 'd4', 'd5']);
  });
  it('leaves everything a reader knows, and never makes another move of one it does not', () => {
    for (const s of ['1. e4 e5 2.Nf3 2...Nc6 12... Nf6', 'O-O-O+ 0-0-0 e2-e4 e7-e8=Q e7e8q e8Q', 'e4!? e5?! Qxf7#!! e4 $1 ! ?', '1-0 1/2-1/2 *', 'Ra1 (Nf3) (N f3) 1. e4 --',
      '\uFFFD f3', '\uE000f3', 'Sf3 Xb5 Nf3Nf6', 'e3 e4', 'Re3 ep']) expect(plainMoves(s), s).toBe(s);
  });
});
