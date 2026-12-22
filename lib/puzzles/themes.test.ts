import { readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { BASIC, groupThemes } from './themes';

const all = readdirSync('public/puzzles').filter((x) => !x.endsWith('.json'));

test('every theme with puzzles is in the picker once, the basics first', () => {
  const groups = groupThemes(all);
  expect(groups[0]).toEqual(['basic', BASIC]);
  expect(groups.flatMap(([, list]) => list).sort()).toEqual(all.filter((k) => k !== 'mix').sort());
  expect(groupThemes(['mix', 'fork'])).toEqual([['basic', ['fork']]]); // a group with nothing in it has no head
});
