import { expect, it } from 'vitest';
import { statsUrl } from '@/lib/siteStats';

const at = (path: string) => statsUrl(`https://x.test${path}`).slice('https://x.test'.length);

it('sends the kind of page, never whose', () => {
  expect(['/games/lichess%3AabcD1234?ply=12', '/de/games/x', '/homework/h1', '/ru/shared/tok_en-1', '/es/comic/a.b/c'].map(at))
    .toEqual(['/games/[id]', '/de/games/[id]', '/homework/[id]', '/ru/shared/[id]', '/es/comic/[id]']);
});
it('drops the search and the hash, and keeps the public pages', () => {
  expect(['/', '/games?q=DrNykterstein', '/openings/play?fen=8/8#x', '/learn/forks', '/ru/puzzles/storm'].map(at))
    .toEqual(['/', '/games', '/openings/play', '/learn/forks', '/ru/puzzles/storm']);
});
