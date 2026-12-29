import type { GameRow, GameSource } from '@/lib/types';
import { opponentElo } from '@/lib/home/opponentElo';
import { statSpeed, type Speed } from '@/lib/settings';

const FROM = 10, SET = 20; // under ten games chance alone moves the number by more than 110 points
const LATELY = 100; // the newest games that say which site and speed you play now

/** The rating whose expected score against these opponents is the score made (the tournament "performance rating"). All
 *  won or all lost has no such rating, so half a point counts the other way. */
export function performance(games: { opp: number; points: number }[]): number {
  const n = games.length, made = games.reduce((a, g) => a + g.points, 0), score = Math.min(n - 0.5, Math.max(0.5, made));
  let lo = -4000, hi = 8000;
  while (hi - lo > 0.01) {
    const r = (lo + hi) / 2;
    if (games.reduce((a, g) => a + 1 / (1 + 10 ** ((g.opp - r) / 400)), 0) < score) lo = r; else hi = r;
  }
  return Math.round(hi);
}

export interface PlayedLike { source: Exclude<GameSource, 'pgn'>; speed: Speed; games: number; like: number; own: number; before: number[] }

/** What your newest games say you played like, on the one site and at the one speed you play most lately (ratings of two
 *  sites or speeds don't compare), and the same for each full twenty before them, newest first. */
export function playedLike(all: GameRow[]): PlayedLike | undefined {
  const rated = all.flatMap((g) => {
    const speed = statSpeed(g.speed), opp = opponentElo(g.pgn, g.userColor);
    if (g.source === 'pgn' || !speed || !opp || !g.rating || g.result === '*') return [];
    const points = g.result === '1/2-1/2' ? 0.5 : (g.result === '1-0') === (g.userColor === 'white') ? 1 : 0;
    return [{ source: g.source, speed, opp, points, own: g.rating, date: g.date }];
  }).sort((a, b) => b.date - a.date);
  const sets = new Map<string, typeof rated>();
  for (const g of rated) { const k = `${g.source} ${g.speed}`, s = sets.get(k); if (s) s.push(g); else sets.set(k, [g]); }
  const lately = (s: typeof rated) => { const since = rated[LATELY - 1]?.date ?? -Infinity; return s.filter((g) => g.date >= since).length; };
  const mine = [...sets.values()].filter((s) => s.length >= FROM).sort((a, b) => lately(b) - lately(a) || b[0].date - a[0].date)[0];
  if (!mine) return undefined;
  const { source, speed, own } = mine[0];
  const before = [];
  for (let i = SET; i + SET <= mine.length; i += SET) before.push(performance(mine.slice(i, i + SET)));
  return { source, speed, own, games: Math.min(SET, mine.length), like: performance(mine.slice(0, SET)), before };
}
