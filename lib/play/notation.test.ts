import { describe, expect, it } from 'vitest';
import { pieceFromLocal, sanFromLocal } from './notation';
import { toSan } from './game';
import { MESSAGES } from '@/lib/i18n/messages';
import { LOCALES } from '@/lib/i18n/config';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
// White: Ke1, Qd1, Ra1, Bc1, Ng1, pawn e2; black king h8
const OPEN = '7k/8/8/8/8/8/4P3/R1BQK1N1 w - - 0 1';
const read = (text: string, l: Parameters<typeof sanFromLocal>[1], fen = OPEN) => toSan(fen, sanFromLocal(text, l));

describe('sanFromLocal', () => {
  it('English reads English letters only', () => {
    expect(read('Nf3', 'en')).toBe('Nf3');
    expect(read('Sf3', 'en')).toBeNull();
  });

  it('German: K D T L S, and the English letters too', () => {
    expect(read('Sf3', 'de')).toBe('Nf3');
    expect(read('Tb1', 'de')).toBe('Rb1');
    expect(read('Ld2', 'de')).toBe('Bd2');
    expect(read('Dd2', 'de')).toBe('Qd2');
    expect(read('Kf2', 'de')).toBe('Kf2');
    expect(read('Rb1', 'de')).toBe('Rb1');
    expect(read('Qd2', 'de')).toBe('Qd2');
  });

  it('Russian: Кр Ф Л С К, and the English letters too', () => {
    expect(read('Кf3', 'ru')).toBe('Nf3');
    expect(read('Крf2', 'ru')).toBe('Kf2');
    expect(read('Фd2', 'ru')).toBe('Qd2');
    expect(read('Лb1', 'ru')).toBe('Rb1');
    expect(read('Сd2', 'ru')).toBe('Bd2');
    expect(read('Kf2', 'ru')).toBe('Kf2');
    expect(read('Nf3', 'ru')).toBe('Nf3');
  });

  it('Spanish: R D T A C, and English R is the king (Rey), never the rook', () => {
    expect(read('Cf3', 'es')).toBe('Nf3');
    expect(read('Tb1', 'es')).toBe('Rb1');
    expect(read('Ad2', 'es')).toBe('Bd2');
    expect(read('Dd2', 'es')).toBe('Qd2');
    expect(read('Rf2', 'es')).toBe('Kf2');
    expect(read('Rb1', 'es')).toBeNull(); // the king can't reach b1
    expect(read('Nf3', 'es')).toBe('Nf3');
    expect(read('Bd2', 'es')).toBe('Bd2');
    expect(read('Qd2', 'es')).toBe('Qd2');
  });

  it('pawn moves, captures, castling, promotion and UCI work in every locale', () => {
    for (const l of LOCALES) {
      expect(read('e4', l, START)).toBe('e4');
      expect(read('e2e4', l, START)).toBe('e4');
      expect(read('g1f3', l, START)).toBe('Nf3');
      expect(toSan('r3k3/8/8/8/8/8/8/4K2R w K - 0 1', sanFromLocal('O-O', l))).toBe('O-O');
    }
    expect(toSan('8/4P3/8/8/8/8/k7/7K w - - 0 1', sanFromLocal('e8=D', 'de'))).toBe('e8=Q');
    expect(toSan('8/4P3/8/8/8/8/k7/7K w - - 0 1', sanFromLocal('e8=C', 'es'))).toBe('e8=N');
  });

  it("each locale's screen-reader letters read back as K Q R B N", () => {
    for (const l of LOCALES) expect(sanFromLocal(MESSAGES[l]['puzzles.describe.letters'] ?? '', l)).toBe('K Q R B N');
  });
});

describe('pieceFromLocal', () => {
  it('keeps the case, which is the colour', () => {
    expect(pieceFromLocal('S', 'de')).toBe('N');
    expect(pieceFromLocal('s', 'de')).toBe('n');
    expect(pieceFromLocal('Кр', 'ru')).toBe('K');
    expect(pieceFromLocal('кр', 'ru')).toBe('k');
    expect(pieceFromLocal('R', 'es')).toBe('K');
    expect(pieceFromLocal('t', 'es')).toBe('r');
    expect(pieceFromLocal('N', 'es')).toBe('N');
    expect(pieceFromLocal('p', 'de')).toBe('p');
  });
});
