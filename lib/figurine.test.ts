import { describe, expect, it } from 'vitest';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { splitMoves, splitPieces } from './figurine';
import { figurines } from '@/components/chess/San';
import { I18nProvider } from '@/components/i18n/I18nProvider';
import type { Locale } from '@/lib/i18n/config';

describe('splitPieces', () => {
  it('finds each SAN piece move: its letter, then the rest of the move', () => {
    expect(splitPieces('1. Nf3 d5 2. Bxg5+ Nbd7 3. O-O Qh4#')).toEqual(['1. ', 'N', 'f3', ' d5 2. ', 'B', 'xg5+', ' ', 'N', 'bd7', ' 3. O-O ', 'Q', 'h4#', '']);
    expect(splitPieces('12... R1e2')).toEqual(['12... ', 'R', '1e2', '']);
  });
  it('leaves pawn moves, promotions, evals and words alone', () => {
    for (const s of ['e4', 'exd8=Q+', '+1.5', '#3', 'Bad move', 'Kasparov', 'BNc3']) expect(splitPieces(s)).toEqual([s]);
  });
});

describe('splitMoves', () => {
  it('sets apart every kind of move, with its number, and a whole line as one run', () => {
    expect(splitMoves('אחרי exd5+ ו-e8=Q, O-O או Nf6')).toEqual(['אחרי ', 'exd5+', ' ו-', 'e8=Q', ', ', 'O-O', ' או ', 'Nf6', '']);
    expect(splitMoves('עזבתם ב-12...Nf6 (קובץ: 12... Nd7, 12... e5)')).toEqual(['עזבתם ב-', '12...Nf6', ' (קובץ: ', '12... Nd7', ', ', '12... e5', ')']);
    expect(splitMoves('קו: 1. e4 e5 2. Nf3 Nc6.')).toEqual(['קו: ', '1. e4 e5 2. Nf3 Nc6', '.']);
    expect(splitMoves('המאמן מפריך: Nf5? Qxg2!')).toEqual(['המאמן מפריך: ', 'Nf5? Qxg2!', '']);
    expect(splitMoves('e4!? או d4?!')).toEqual(['', 'e4!?', ' או ', 'd4?!', '']);
  });
  it('sets apart signed numbers, not hyphens inside words or results', () => {
    expect(splitMoves('(−12% סיכוי ניצחון)')).toEqual(['(', '−12%', ' סיכוי ניצחון)']);
    expect(splitMoves('Zug +1.5, −8 % Gewinnchance')).toEqual(['Zug ', '+1.5', ', ', '−8 %', ' Gewinnchance']);
    for (const s of ['1-0', 'כ-10', 'Kasparov', 'Bad move', 'BNc3', '2026-11-30']) expect(splitMoves(s)).toEqual([s]);
  });
});

describe('figurines', () => {
  const html = (s: string) => renderToStaticMarkup(createElement(Fragment, null, figurines(s)));
  it('isolates each move inside a Hebrew sentence left to right, as an element, with no invisible marks', () => {
    const out = html('במשחק: exd5+, אחר כך e8=Q, O-O ו-Nf6.');
    expect(out).toContain('<bdi dir="ltr">exd5+</bdi>');
    expect(out).toContain('<bdi dir="ltr">e8=Q</bdi>');
    expect(out).toContain('<bdi dir="ltr">O-O</bdi>');
    expect(out).toContain('<bdi dir="ltr"><span class="whitespace-nowrap"><span class="fig fig-N">N</span>f6</span></bdi>');
    expect([...out].filter((c) => [0x200e, 0x200f, 0x2066, 0x2067, 0x2068, 0x2069].includes(c.charCodeAt(0)))).toEqual([]);
  });
  it('holds the letter of the page language under the figurine', () => {
    const letters = (locale: Locale) => renderToStaticMarkup(createElement(I18nProvider, { locale, messages: {} } as Parameters<typeof I18nProvider>[0], figurines('Kf1 Qf1 Rf1 Bf1 Nf1')))
      .replace(/<[^>]+>/g, '');
    expect(letters('en')).toBe('Kf1 Qf1 Rf1 Bf1 Nf1');
    expect(letters('de')).toBe('Kf1 Df1 Tf1 Lf1 Sf1');
    expect(letters('es')).toBe('Rf1 Df1 Tf1 Af1 Cf1');
    expect(letters('ru')).toBe('Крf1 Фf1 Лf1 Сf1 Кf1');
  });
  it('keeps a numbered line in one isolate, so it reads in order', () => {
    expect(html('המסע 12... Nf6 13. Bxe5')).toBe('המסע <bdi dir="ltr">12... <span class="whitespace-nowrap"><span class="fig fig-N">N</span>f6</span> 13. <span class="whitespace-nowrap"><span class="fig fig-B">B</span>xe5</span></bdi>');
  });
});
