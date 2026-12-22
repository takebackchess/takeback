import { expect, it } from 'vitest';
import { MESSAGES } from '@/lib/i18n/messages';
import { JOKES, pickJoke, placeSeed } from './jokes';

it('pickJoke is deterministic and always in range', () => {
  expect(JOKES.length).toBeGreaterThanOrEqual(30);
  for (const seed of [0, 1, 31, 32, 20_407, -1, -33, 1e9]) {
    expect(pickJoke(seed)).toBe(pickJoke(seed));
    expect(JOKES).toContain(pickJoke(seed));
  }
  expect(pickJoke(0)).not.toBe(pickJoke(1));
  expect(placeSeed('404')).toBe(placeSeed('404'));
  expect(placeSeed('404')).not.toBe(placeSeed('import'));
});

it('every joke exists in every locale', () => {
  for (const l of ['en', 'ru', 'de', 'es'] as const)
    for (const k of JOKES) expect(MESSAGES[l][k], `${l} ${k}`).toBeTruthy();
});
