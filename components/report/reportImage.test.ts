import { expect, it } from 'vitest';
import { fold } from './reportImage';

it('folds a label at its spaces, a word wider than the line on a line of its own', () => {
  const width = (s: string) => s.length;
  expect(fold('Рейтинг в задачах сейчас (предварительно)', 24, width)).toEqual(['Рейтинг в задачах сейчас', '(предварительно)']);
  expect(fold('Patterns fixed', 24, width)).toEqual(['Patterns fixed']);
  expect(fold('a Grundreihenschwäche b', 10, width)).toEqual(['a', 'Grundreihenschwäche', 'b']);
});
