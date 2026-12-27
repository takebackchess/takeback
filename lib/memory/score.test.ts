import { describe, it, expect } from 'vitest';
import { applyTyped, score, diffText, nextSetting, type Setting } from './score';
import type { Square } from 'chess.js';
import type { Placement } from './positions';
import { MESSAGES } from '@/lib/i18n/messages';
import { createT } from '@/lib/i18n/t';

const t = createT('en', MESSAGES.en);

describe('applyTyped', () => {
  it('places pieces', () => {
    const r = applyTyped({}, 'Nf3, nf6 e4 pe5');
    expect(r).toEqual({ ok: true, placement: { f3: 'N', f6: 'n', e4: 'P', e5: 'p' } });
  });
  it('clears without mutating', () => {
    const x = { f3: 'N' } as const;
    expect(applyTyped(x, '-f3')).toEqual({ ok: true, placement: {} });
    expect(x).toEqual({ f3: 'N' });
  });
  it('lists every bad token and changes nothing', () => {
    expect(applyTyped({}, 'Nf9 e4 Zf3')).toEqual({ ok: false, bad: ['Nf9', 'Zf3'] });
  });
  it('empty text returns equal placement', () => {
    const x = { a1: 'K' } as const;
    expect(applyTyped(x, '')).toEqual({ ok: true, placement: x });
  });
});

describe('score', () => {
  const target = { e1: 'K', e8: 'k', d4: 'N', f3: 'P' } as const;
  it('counts categories, sorted', () => {
    const d = score(target, { e1: 'K', e8: 'k', d4: 'B', h5: 'Q' });
    expect(d.correct).toEqual(['e1', 'e8']);
    expect(d.wrongPiece).toEqual([{ square: 'd4', want: 'N', got: 'B' }]);
    expect(d.missing).toEqual([{ square: 'f3', want: 'P' }]);
    expect(d.extra).toEqual([{ square: 'h5', got: 'Q' }]);
    expect(d.accuracy).toBe(40);
  });
  it('sorts file then rank', () => {
    expect(score({}, { b1: 'P', a2: 'P', a1: 'P' }).extra.map((e) => e.square)).toEqual(['a1', 'a2', 'b1']);
  });
  it('empty and identical', () => {
    const e = score(target, {});
    expect(e.accuracy).toBe(0);
    expect(e.missing).toHaveLength(4);
    expect(score(target, target).accuracy).toBe(100);
    expect(score({}, {}).accuracy).toBe(100);
  });
});

describe('diffText', () => {
  it('words every category', () => {
    const d = score({ d4: 'N', f3: 'N', e5: 'p' }, { d4: 'B', h5: 'Q' });
    expect(diffText(d, t)).toBe(
      'Missing: black pawn e5, white knight f3. Wrong piece on d4: you put a white bishop, it was a white knight. Extra: white queen h5.',
    );
  });
  it('all correct', () => {
    expect(diffText(score({ a1: 'K' }, { a1: 'K' }), t)).toBe('Every piece is right.');
  });
});

describe('nextSetting', () => {
  const s = (pieces: number, seconds: Setting['seconds'] = 10): Setting => ({ pieces, seconds, source: 'own' });
  it('steps pieces', () => {
    expect(nextSetting(s(8), 90).pieces).toBe(10);
    expect(nextSetting(s(31), 90).pieces).toBe(32);
    expect(nextSetting(s(2), 59)).toEqual(s(2));
    expect(nextSetting(s(8), 59).pieces).toBe(6);
    expect(nextSetting(s(8), 75)).toEqual(s(8));
  });
  it('steps time at 32', () => {
    expect(nextSetting(s(32, 10), 95)).toEqual(s(32, 5));
    expect(nextSetting(s(32, 30), 95).seconds).toBe(10);
    expect(nextSetting(s(32, 5), 95).seconds).toBe(3);
    expect(nextSetting(s(32, 3), 95)).toEqual(s(32, 3));
    expect(nextSetting(s(32, 0), 95).seconds).toBe(30);
  });
});

describe('applyTyped edge cases', () => {
  it('a lone - is a bad token', () => {
    expect(applyTyped({}, '-')).toEqual({ ok: false, bad: ['-'] });
  });
  it('tolerates padded spaces and commas', () => {
    const r = applyTyped({}, '  Ke1   ,  ke8 ');
    expect(r).toEqual({ ok: true, placement: { e1: 'K', e8: 'k' } });
  });
  it("reads the page language's letters, the case still the colour", () => {
    expect(applyTyped({}, 'Sf3 sf6 Dd1 e4', 'de')).toEqual({ ok: true, placement: { f3: 'N', f6: 'n', d1: 'Q', e4: 'P' } });
    // the squares on a Russian keyboard too (224); a small с or ф before a square is Black's piece there
    expect(applyTyped({ e4: 'P' }, 'Кре1 кре8 сс4 фд8 а2 -е4', 'ru')).toEqual({ ok: true, placement: { e1: 'K', e8: 'k', c4: 'b', d8: 'q', a2: 'P' } });
    expect(applyTyped({}, 'Крe1 крe8 Кf3 Лa1', 'ru')).toEqual({ ok: true, placement: { e1: 'K', e8: 'k', f3: 'N', a1: 'R' } });
    expect(applyTyped({}, 'Re1 Cf3 ta8 Nb1', 'es')).toEqual({ ok: true, placement: { e1: 'K', f3: 'N', a8: 'r', b1: 'N' } });
    expect(applyTyped({}, 'Sf3', 'en')).toEqual({ ok: false, bad: ['Sf3'] });
  });
  it('accepts two white kings', () => {
    expect(applyTyped({}, 'Ke1 Ke2')).toEqual({ ok: true, placement: { e1: 'K', e2: 'K' } });
  });
  it('32 extras against an empty target gives accuracy 0, not NaN', () => {
    const ans: Placement = {};
    for (const f of 'abcdefgh') for (const r of '1234') ans[`${f}${r}` as Square] = 'P';
    expect(score({}, ans).accuracy).toBe(0);
  });
});
