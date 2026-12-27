import { readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { cleanFeedback, pageOf } from '@/lib/feedback';

it('the page kept with a message opens and names nothing of the player (175)', () => {
  for (const [from, kept] of [
    ['/shared/aB3-x_9', '/shared/…'], ['/homework/aB3', '/homework/…'], ['/games/lichess%3Aabcd1234', '/games/…'], ['/de/games/x/y', '/de/games/…'],
    ['/Shared/aB3', '/Shared/…'], ['/comic/xyz', '/comic/…'], ['/shared/a\nb', '/shared/…'], ['/shared\u0000/aB3', '/shared/…'], ['/puzzles/theme?id=g:12#x', '/puzzles/theme'],
    ['/', '/'], ['/games', '/games'], ['/homework', '/homework'], ['/puzzles/homework', '/puzzles/homework'], ['/masters/lessons/opera', '/masters/lessons/opera'],
  ]) {
    expect(pageOf(kept)).toBe(kept); // cleaned in the link, the form and on the server: once is enough
    expect(cleanFeedback({ text: 'x', path: from })?.path, from).toBe(kept);
  }
  expect(cleanFeedback({ text: 'x' })?.path).toBeUndefined();
});

it('every page with a variable address is either public or cut by pageOf', () => {
  const open = ['blindfold/[level]', 'learn/[lesson]', 'masters/lessons/[id]', 'openings/[guide]', 'puzzles/[mode]', '[...missing]'];
  const pages = (readdirSync('app/[locale]', { recursive: true }) as string[]).map((p) => p.replaceAll('\\', '/')).filter((p) => /\]$/.test(p));
  expect(pages.length).toBeGreaterThan(open.length);
  for (const p of pages.filter((x) => !open.includes(x))) expect(pageOf(`/${p.replace(/\[.*\]/, 'secret')}`), p).not.toContain('secret');
});
