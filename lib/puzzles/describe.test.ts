import { describe, expect, it } from 'vitest';
import { describePosition } from './describe';
import { MESSAGES } from '@/lib/i18n/messages';
import { createT } from '@/lib/i18n/t';

const en = createT('en', MESSAGES.en);

describe('describePosition', () => {
  it('lists the start position, kings first then Q R B N, pawns grouped', () => {
    expect(describePosition('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', en)).toBe(
      'White: Ke1, Qd1, Ra1, Rh1, Bc1, Bf1, Nb1, Ng1, pawns a2, b2, c2, d2, e2, f2, g2, h2. '
      + 'Black: Ke8, Qd8, Ra8, Rh8, Bc8, Bf8, Nb8, Ng8, pawns a7, b7, c7, d7, e7, f7, g7, h7. White to move.',
    );
  });

  it('describes a puzzle position with no pawns on one side', () => {
    expect(describePosition('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1', en)).toBe('White: Kg1, Ra1. Black: Kg8, pawns f7, g7, h7. Black to move.');
  });

  it('speaks the page language', () => {
    expect(describePosition('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1', createT('ru', MESSAGES.ru, MESSAGES.en))).toBe('Белые: Крg1, Лa1. Чёрные: Крg8, пешки f7, g7, h7. Ход чёрных.');
    expect(describePosition('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1', createT('de', MESSAGES.de, MESSAGES.en))).toBe('Weiß: Kg1, Ta1. Schwarz: Kg8, Bauern f7, g7, h7. Schwarz am Zug.');
    expect(describePosition('6k1/5ppp/8/8/8/8/8/R5K1 b - - 0 1', createT('es', MESSAGES.es, MESSAGES.en))).toBe('Blancas: Rg1, Ta1. Negras: Rg8, peones f7, g7, h7. Juegan las negras.');
  });
});
