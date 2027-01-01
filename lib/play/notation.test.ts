import { describe, expect, it } from 'vitest';
import { localSan, pieceFromLocal, sanFromLocal, typedMove } from './notation';
import { toSan } from './game';
import { MESSAGES } from '@/lib/i18n/messages';
import { LOCALES } from '@/lib/i18n/config';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
// White: Ke1, Qd1, Ra1, Bc1, Ng1, pawn e2; black king h8
const OPEN = '7k/8/8/8/8/8/4P3/R1BQK1N1 w - - 0 1';
const read = (text: string, l: Parameters<typeof sanFromLocal>[1], fen = OPEN) => toSan(fen, sanFromLocal(text, l));

describe('localSan', () => {
  it('writes the piece letter the page language uses, and reads back as the same move', () => {
    expect(localSan('28...Bxd5+', 'de')).toBe('28...Lxd5+');
    expect(localSan('12. exd5', 'es')).toBe('12. exd5');
    for (const l of LOCALES) for (const san of ['Kf2', 'Qd4', 'Ra2', 'Bb2', 'Nf3']) expect(sanFromLocal(localSan(san, l), l)).toBe(san);
  });
});

// Text on the page is printed with figurines, which read English letters: a Spanish R left as typed came out as a rook (444).
describe('typedMove', () => {
  it('names the piece that was typed, and leaves what is no move alone', () => {
    expect(typedMove('Rc1', 'es')).toBe('Kc1');
    expect(typedMove('Txc1+', 'es')).toBe('Rxc1+');
    expect(typedMove('Sf3', 'de')).toBe('Nf3');
    expect(typedMove('Крf1', 'ru')).toBe('Kf1');
    expect(typedMove('Rc1', 'en')).toBe('Rc1');
    for (const s of ['Caballo', 'Rc9', 'e2e4', 'c8=D']) expect(typedMove(s, 'es')).toBe(s);
  });
});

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

  it('Russian: files, captures and castling typed on a Russian keyboard (224)', () => {
    const ru = (s: string) => sanFromLocal(s, 'ru');
    // every letter of these is Cyrillic, the capital С К Л Ф Кр still pieces
    for (const [typed, san] of [['е4', 'e4'], ['с4', 'c4'], ['а6', 'a6'], ['в4', 'b4'], ['б4', 'b4'], ['д4', 'd4'], ['ф4', 'f4'], ['г4', 'g4'], ['н4', 'h4'], ['Сс4', 'Bc4'], ['Кс3', 'Nc3'], ['Крс3', 'Kc3'],
      ['Кре2', 'Ke2'], ['Фе2', 'Qe2'], ['Лаe1', 'Rae1'], ['Квд7', 'Nbd7'], ['Л1е2', 'R1e2'], ['Схс6+', 'Bxc6+'], ['ехд5', 'exd5'], ['вха3', 'bxa3'], ['Квхд7', 'Nbxd7'], ['е2е4', 'e2e4'], ['в1с3', 'b1c3'],
      ['е8ф', 'e8q'], ['ехд8=Ф+', 'exd8=Q+'], ['е7е8с', 'e7e8b'], ['О-О', 'O-O'], ['о-о-о', 'O-O-O'], ['Kс3', 'Kc3'], ['Nf3', 'Nf3'], ['1. е4 е5 2. Кf3 Кс6', '1. e4 e5 2. Nf3 Nc6']]) expect(ru(typed), typed).toBe(san);
    expect(ru('вс4')).toBe('вc4'); // a pawn or a bishop: asked again, not guessed
    // small piece letters (234): never another move than the one typed
    for (const [typed, san] of [['сс4', 'Bc4'], ['фф3', 'Qf3'], ['сф4', 'Bf4'], ['фд4', 'Qd4'], ['схс6', 'Bxc6'], ['фхф7+', 'Qxf7+'], ['кс3', 'Nc3'], ['ле1', 'Re1'], ['кре2', 'Ke2'], ['схд5', 'cxd5'], ['фхе5', 'fxe5'],
      ['с2с4', 'c2c4'], ['Ксе2', 'Nce2'], ['1. е4 е5 2. кф3 кс6 3. сс4', '1. e4 e5 2. Nf3 Nc6 3. Bc4']]) expect(ru(typed), typed).toBe(san);
    for (const [typed, left] of [['сд5', 'сd5'], ['сб5', 'сb5'], ['фе5', 'фe5'], ['фг3', 'фg3']]) expect(ru(typed)).toBe(left);
    expect(read('сс4', 'ru', 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2')).toBe('Bc4');
    expect(read('сс4', 'ru', START)).toBeNull(); // no bishop can, and the pawn is not played instead
    expect(read('сд5', 'ru', 'rnbqkbnr/ppp2ppp/4p3/3p4/2P5/6P1/PP1PPPBP/RNBQK1NR w KQkq - 0 4')).toBeNull();
    expect(read('е4', 'ru', START)).toBe('e4');
    expect(read('е4', 'de', START)).toBeNull();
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
