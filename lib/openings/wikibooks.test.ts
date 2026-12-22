import { expect, it } from 'vitest';
import { bookIntro, bookTitle } from './wikibooks';

it('names the book page by the moves played', () => {
  expect(bookTitle(['e4', 'c5', 'Nf3'])).toBe('Chess Opening Theory/1. e4/1...c5/2. Nf3');
  expect(bookTitle(['d4'])).toBe('Chess Opening Theory/1. d4');
});

it('keeps the first paragraphs as plain text, without headings, cut at a sentence', () => {
  const ex = '\n== 2. Nf3 ==\nWhite controls d4. The plan is d4.\n\n\n=== Release a bishop ===\nBlack must develop. ' + 'x'.repeat(700);
  expect(bookIntro(ex)).toBe('White controls d4. The plan is d4.');
  expect(bookIntro('One. Two. Three.', 8)).toBe('One.');
});
