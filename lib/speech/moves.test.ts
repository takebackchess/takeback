import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { moveWords, parseSpoken } from './moves';
import { MESSAGES } from '@/lib/i18n/messages';
import { createT } from '@/lib/i18n/t';

const en = createT('en', MESSAGES.en);

const START = new Chess().fen();
const fenAfter = (...sans: string[]) => {
  const c = new Chess();
  sans.forEach((s) => c.move(s));
  return c.fen();
};

describe('moveWords', () => {
  it.each([
    ['Nf3', 'Knight f3'],
    ['e4', 'e4'],
    ['exd5', 'Pawn from e takes d5'],
    ['O-O', 'Castles kingside'],
    ['O-O-O', 'Castles queenside'],
    ['Qe7+', 'Queen e7, check'],
    ['e8=Q#', 'e8 promotes to queen, checkmate'],
    ['Nbd2', 'Knight from b to d2'],
    ['N1d2', 'Knight from 1 to d2'],
    ['Nxd5', 'Knight takes d5'],
    ['exd8=Q', 'Pawn from e takes d8 promotes to queen'],
    ['O-O+', 'Castles kingside, check'],
  ])('%s -> %s', (san, words) => expect(moveWords(san, en)).toBe(words));
  it('speaks the page language, as the tablebase reply is read out', () => {
    const say = (l: 'de' | 'ru' | 'es', san: string) => moveWords(san, createT(l, MESSAGES[l]));
    expect(say('de', 'Nxe5')).toBe('Springer schlägt e5');
    expect(say('ru', 'Nxe5')).toBe('Конь бьёт e5');
    expect(say('es', 'Nxe5')).toBe('Caballo toma e5');
    expect(say('de', 'e8=Q+')).toBe('e8, Umwandlung in eine Dame, Schach');
    expect(say('ru', 'O-O-O#')).toBe('Длинная рокировка, мат');
  });
});

describe('parseSpoken', () => {
  it('parses plain moves and homophones', () => {
    expect(parseSpoken('knight f3', START)).toEqual({ ok: true, san: 'Nf3' });
    expect(parseSpoken('e4', START)).toEqual({ ok: true, san: 'e4' });
    expect(parseSpoken('e 4', START)).toEqual({ ok: true, san: 'e4' });
    expect(parseSpoken('Night F3', START)).toEqual({ ok: true, san: 'Nf3' });
  });
  it('rejects spoken numbers', () => {
    expect(parseSpoken('knight f three', START)).toEqual({ ok: false, reason: 'none' });
  });
  it('handles captures by file', () => {
    const fen = fenAfter('e4', 'd5');
    expect(parseSpoken('e takes d5', fen)).toEqual({ ok: true, san: 'exd5' });
  });
  it('handles castling', () => {
    const fen = fenAfter('e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5');
    expect(parseSpoken('castle kingside', fen)).toEqual({ ok: true, san: 'O-O' });
    expect(parseSpoken('long castle', fen)).toEqual({ ok: false, reason: 'none' });
  });
  it('reports ambiguity with sorted options', () => {
    const fen = fenAfter('Nf3', 'a6', 'd3', 'a5'); // knights on b1 and f3, d2 free
    expect(parseSpoken('knight d2', fen)).toEqual({
      ok: false,
      reason: 'ambiguous',
      options: ['Nbd2', 'Nfd2'],
    });
  });
  it('returns none for illegal moves', () => {
    expect(parseSpoken('queen h5', START)).toEqual({ ok: false, reason: 'none' });
  });
  it('treats promotion without a piece as ambiguous, with a piece as ok', () => {
    const fen = '8/4P3/8/8/8/8/k7/4K3 w - - 0 1';
    const r = parseSpoken('e8', fen);
    expect(r).toMatchObject({ ok: false, reason: 'ambiguous' });
    expect(parseSpoken('e8 promotes to queen', fen)).toEqual({ ok: true, san: 'e8=Q' });
  });
});
