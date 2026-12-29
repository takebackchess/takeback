import { describe, expect, it } from 'vitest';
import { localeHref, pickLocale, splitLocale } from './config';
import { formatters, plain } from './format';
import { MESSAGES } from './messages';
import { createT, isolated, ltr, splitRich, type MsgKey } from './t';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const ruGames = { games_one: '{count} партия', games_few: '{count} партии', games_many: '{count} партий', games_other: '{count} партии' };
const k = (s: string) => s as MsgKey;

describe('t', () => {
  it('interpolates', () => {
    expect(createT('en', { hi: 'Hello, {name}. {name}!' })(k('hi'), { name: 'Ana' })).toBe('Hello, Ana. Ana!');
    expect(createT('en', { hi: 'Keep {missing}' })(k('hi'), {})).toBe('Keep {missing}');
  });
  it('picks Russian plural forms', () => {
    const t = createT('ru', ruGames);
    expect([1, 2, 5, 11, 21].map((count) => t(k('games'), { count }))).toEqual(['1 партия', '2 партии', '5 партий', '11 партий', '21 партия']);
  });
  it('falls back to _other, then to English, then to the key', () => {
    expect(createT('ru', { x_other: '{count} x' })(k('x'), { count: 1 })).toBe('1 x');
    expect(createT('ru', {}, { y: 'English' })(k('y'))).toBe('English');
    expect(createT('ru', {})(k('z'))).toBe('z');
  });
  it('every locale has every English key', () => {
    const en = Object.keys(MESSAGES.en).sort();
    for (const l of ['ru', 'de', 'es'] as const) expect(Object.keys(MESSAGES[l]).sort(), l).toEqual(en);
  });
  it('splits rich text', () => {
    expect(splitRich('Read <link>the rules</link>, then <b>play</b>.')).toEqual(['Read ', ['link', 'the rules'], ', then ', ['b', 'play'], '.']);
    expect(splitRich('plain')).toEqual(['plain']);
  });
});

describe('locale config', () => {
  it('prefixes all but English', () => {
    expect(localeHref('en', '/puzzles')).toBe('/puzzles');
    expect(localeHref('ru', '/puzzles')).toBe('/ru/puzzles');
    expect(localeHref('ru', '/')).toBe('/ru');
    expect(localeHref('de', '/puzzles/theme?theme=fork')).toBe('/de/puzzles/theme?theme=fork');
    expect(localeHref('es', '#token-h')).toBe('#token-h');
    expect(localeHref('es', 'https://lichess.org')).toBe('https://lichess.org');
  });
  it('splits a pathname', () => {
    expect(splitLocale('/ru/puzzles')).toEqual(['ru', '/puzzles']);
    expect(splitLocale('/ru')).toEqual(['ru', '/']);
    expect(splitLocale('/puzzles')).toEqual(['en', '/puzzles']);
    expect(splitLocale('/en/puzzles')).toEqual(['en', '/puzzles']);
    expect(splitLocale('/en')).toEqual(['en', '/']);
    expect(splitLocale('/rules')).toEqual(['en', '/rules']);
  });
  it('picks the language for an unprefixed URL: Settings, else the browser, else English', () => {
    expect(pickLocale('de', 'ru,en;q=0.8')).toBe('de');
    expect(pickLocale('en', 'de')).toBe('en');
    expect(pickLocale('xx', 'es-MX,es;q=0.9')).toBe('es');
    expect(pickLocale(undefined, 'fr-FR,fr;q=0.9,de;q=0.7,ru;q=0.8')).toBe('ru');
    expect(pickLocale(undefined, 'de;q=0.5, RU-ru;q=0.5')).toBe('de'); // a tie keeps the header's order
    expect(pickLocale(undefined, 'de;q=0, en;q=0.1')).toBe('en');
    expect(pickLocale(undefined, 'fr, *;q=0.5')).toBe('en');
    expect(pickLocale(undefined, null)).toBe('en');
    expect(pickLocale(undefined, '')).toBe('en');
  });
});

describe('formatters.day', () => {
  it('puts the day first in English, like the other locales', () => {
    const d = new Date(2026, 9, 14);
    expect(formatters('en').day(d)).toBe('14 Oct 2026');
    expect(formatters('de').day(d)).toMatch(/^14\. Okt\.? 2026$/);
  });
});

describe('plain', () => {
  it('drops direction marks, for the clipboard', () => {
    expect(plain('\u200e-5% \u200e+5')).toBe('-5% +5');
  });
  it('isolates a value in a sentence as an element, not as marks', () => {
    expect(renderToStaticMarkup(createElement(Fragment, null, isolated(`טווח ${ltr('18%–45%')}.`)))).toBe('טווח <bdi dir="ltr">18%–45%</bdi>.');
  });
});

describe('formatters.fromNow', () => {
  it('says the nearest minute, hour or day ahead, in the locale', () => {
    const now = Date.UTC(2026, 10, 16, 12);
    expect(formatters('en').fromNow(now + 10 * 60_000, now)).toBe('in 10 minutes');
    expect(formatters('en').fromNow(now + 5_000, now)).toBe('in 1 minute');
    expect(formatters('en').fromNow(now + 3 * 3_600_000, now)).toBe('in 3 hours');
    expect(formatters('en').fromNow(now + 26 * 3_600_000, now)).toBe('tomorrow');
    expect(formatters('de').fromNow(now + 10 * 60_000, now)).toBe('in 10 Minuten');
  });
  it('counts a date without an hour in calendar days (415)', () => {
    const evening = new Date(2026, 11, 28, 20, 30).getTime(), day = (n: number) => new Date(2026, 11, 28 + n).getTime();
    expect(formatters('en').fromNow(day(1), evening)).toBe('tomorrow');
    expect(formatters('en').fromNow(day(2), evening)).toBe('in 2 days');
  });
});

it('a value with its own full stop does not double the one of the sentence', () => {
  const t = createT('ru', { a: 'Против {who}, {date}.', b: '{moves}...' });
  expect(t('a' as MsgKey, { who: 'x', date: '11 дек. 2026 г.' })).toBe('Против x, 11 дек. 2026 г.');
  expect(t('a' as MsgKey, { who: 'x.', date: 'вчера' })).toBe('Против x., вчера.');
  expect(t('b' as MsgKey, { moves: '1.' })).toBe('1....');
});
