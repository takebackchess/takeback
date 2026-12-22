import { expect, it } from 'vitest';
import { GUIDES, loadGuide } from './guides';
import { loadNames, openingLabel } from './names';

it('names an opening in the reader\'s language, with no English beside it', async () => {
  const de = await loadNames('de'), ru = await loadNames('ru');
  expect(openingLabel("Queen's Gambit Declined", de)).toBe('Abgelehntes Damengambit');
  expect(openingLabel('Nimzo-Indian Defense', ru)).toBe('Защита Нимцовича');
  expect(openingLabel('B22', ru)).toBe('Сицилианская защита');
});

it('writes Defence in English, and keeps two ECO codes of one family apart', async () => {
  const en = await loadNames('en');
  expect(openingLabel('Nimzo-Indian Defense', en)).toBe('Nimzo-Indian Defence');
  expect(openingLabel('B22', en, ['B22', 'Sicilian Defense'])).toBe('Sicilian Defence (B22)');
  expect(openingLabel('Sicilian Defense', en, ['B22', 'Sicilian Defense'])).toBe('Sicilian Defence');
  expect(openingLabel('1. a3 e5', en)).toBe('1. a3 e5');
});

it('has the same openings in every language, named as the guides name them', async () => {
  const all = await Promise.all((['ru', 'de', 'es'] as const).map(async (l) => [l, await loadNames(l)] as const));
  for (const [l, names] of all) {
    expect(Object.keys(names)).toEqual(Object.keys(all[0][1]));
    for (const g of GUIDES) expect(names[g.families.at(-1)!]).toBe((await loadGuide(l, g.id)).name);
  }
});
