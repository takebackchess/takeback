import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { clampSpeeds, getStatSpeeds, setStatSpeeds } from '@/lib/settings';
import { countedOpportunities, gameSpeed, retag } from './stats';
import { computeRates } from '@/lib/profile';
import type { GameRow, OpportunityRow } from '@/lib/types';

const game = (id: string, speed?: string) => ({ id, speed, source: 'lichess', white: 'a', black: 'b', userColor: 'white', result: '1-0',
  date: 0, pgn: '', importedAt: 0, analysis: 'done' }) as GameRow;
const opp = (gameId: string) => ({ gameId, ply: 1, date: 0, phase: 'middlegame', bad: false, available: [], missed: [] }) as OpportunityRow;
const ids = async () => (await countedOpportunities()).map((o) => o.gameId).sort();

beforeEach(async () => {
  await Promise.all([db.settings.clear(), db.games.clear(), db.opportunities.clear()]);
  await db.games.bulkPut([game('bu', 'bullet'), game('ub', 'ultraBullet'), game('bl', 'blitz'), game('d', 'daily'), game('pgn')]);
  await db.opportunities.bulkPut(['bu', 'ub', 'bl', 'd', 'pgn', 'orphan'].map(opp));
});

it('a fresh database leaves out bullet and correspondence; games without a speed always count', async () => {
  const games = await db.games.toArray();
  await db.games.clear();
  expect(await getStatSpeeds()).toEqual(['blitz', 'rapid', 'classical']); // first read, no games: stored
  await db.games.bulkPut(games);
  expect(await ids()).toEqual(['bl', 'orphan', 'pgn']);
  await setStatSpeeds(['blitz', 'correspondence']); // a player's own choice stays
  expect(await ids()).toEqual(['bl', 'd', 'orphan', 'pgn']);
});

it('a database that already has games keeps counting correspondence when the player never chose, stored once', async () => {
  expect(await ids()).toEqual(['bl', 'd', 'orphan', 'pgn']);
  expect((await db.settings.get('statSpeeds'))?.value).toEqual(['blitz', 'rapid', 'classical', 'correspondence']);
  await db.games.clear();
  expect(await getStatSpeeds()).toEqual(['blitz', 'rapid', 'classical', 'correspondence']); // decided for good
});

it('follows the setting', async () => {
  await setStatSpeeds(['bullet']);
  expect(await ids()).toEqual(['bu', 'orphan', 'pgn', 'ub']);
  await setStatSpeeds(['bullet', 'blitz', 'rapid', 'classical', 'correspondence']);
  expect(await ids()).toHaveLength(6);
});

it("the profile's own speeds leave out games of unknown speed, without changing the setting", async () => {
  expect((await countedOpportunities(['correspondence'])).map((o) => o.gameId).sort()).toEqual(['d', 'orphan']);
  expect(await getStatSpeeds()).toEqual(['blitz', 'rapid', 'classical', 'correspondence']); // games already there
});

it('reads a PGN game speed from its TimeControl', () => {
  const tc = (timeControl?: string, speed?: string) => gameSpeed({ source: 'pgn', timeControl, speed });
  expect([tc('60'), tc('180+2'), tc('600+5'), tc('1800'), tc('5400+30')]).toEqual(['bullet', 'blitz', 'rapid', 'classical', 'classical']);
  expect(tc('40/5400+30:1800+30')).toBe('classical'); // FIDE-style periods
  expect([tc('3+2'), tc('15+10'), tc('45+15')]).toEqual(['blitz', 'rapid', 'classical']); // written in minutes
  expect([tc('90+30'), tc('60+1'), tc('120+1')]).toEqual(['classical', 'bullet', 'bullet']); // minutes, though the base is over 60
  expect(gameSpeed({ source: 'lichess', timeControl: '60+15' })).toBe('rapid'); // a real 1+15
  expect(tc('1/259200')).toBe('correspondence'); // a daily game
  expect([tc('-'), tc('?'), tc()]).toEqual([undefined, undefined, undefined]);
  expect(tc('5400', 'blitz')).toBe('blitz'); // the site's own speed wins
});

it('a PGN game counts by its TimeControl: in the setting, and under a filter only when known', async () => {
  const { countsInStats } = await import('./stats');
  const pgn = (timeControl?: string) => ({ timeControl });
  const all = await countsInStats(), blitz = await countsInStats(['blitz']);
  expect([all(pgn('60')), all(pgn('5400+30')), all(pgn())]).toEqual([false, true, true]); // bullet is left out by default
  expect([blitz(pgn('180+2')), blitz(pgn('40/5400+30:1800+30')), blitz(pgn())]).toEqual([true, false, false]);
});

it('validates stored values', async () => {
  expect(clampSpeeds('blitz')).toEqual(['blitz', 'rapid', 'classical']);
  expect(clampSpeeds(['rapid', 'nope', 'bullet'])).toEqual(['bullet', 'rapid']);
  await db.settings.put({ key: 'statSpeeds', value: 42 });
  expect(await getStatSpeeds()).toEqual(['blitz', 'rapid', 'classical']);
});

it('one check for whole games, for counts and tables', async () => {
  const { countsInStats } = await import('./stats');
  const counts = await countsInStats();
  expect([game('bu', 'bullet'), game('bl', 'blitz'), game('pgn')].map(counts)).toEqual([false, true, true]);
});

it('re-judges an opening error stored by the older rule from the stored engine line of its move', async () => {
  const fen = '4k3/8/8/3p4/8/8/3R4/4K3 w - - 0 5';
  const move = (ply: number, bestLine: string[]) => ({ gameId: 'g', ply, fen, san: 'Ke2', uci: 'e1e2', bestUci: 'x', bestLine });
  await db.moves.bulkPut([move(1, ['Rxd5']), move(3, ['Kf2'])]);
  const stored = (ply: number) => ({ gameId: 'g', ply, date: 0, phase: 'opening', bad: true, available: ['opening_error'], missed: ['opening_error'] }) as OpportunityRow;
  const out = await retag([stored(1), stored(3), stored(5)]); // ply 5 has no stored move: left as it was
  expect(out.map((o) => o.missed)).toEqual([[], ['opening_error'], ['opening_error']]);
});

it('one error definition: inaccuracy misses count only when every counted game was analysed at the strong level', async () => {
  await Promise.all([db.games.clear(), db.opportunities.clear(), db.moves.clear()]);
  const strong = (id: string) => ({ ...game(id), errorsFrom: 'inaccuracy' as const });
  const row = (gameId: string, cls?: 'inaccuracy' | 'mistake') =>
    ({ ...opp(gameId), bad: true, available: ['allowed_tactic'], missed: ['allowed_tactic'], ...(cls && { cls }) }) as OpportunityRow;
  await db.games.bulkPut([game('club'), strong('s1'), strong('s2')]);
  // s2's row predates rows keeping their class: its move row says it was an inaccuracy
  await db.opportunities.bulkPut([row('club', 'mistake'), row('s1', 'inaccuracy'), row('s2')]);
  await db.moves.put({ gameId: 's2', ply: 1, fen: '', san: 'e4', uci: 'e2e4', cls: 'inaccuracy' });
  const misses = async () => Object.fromEntries((await countedOpportunities()).map((o) => [o.gameId, o.bad ? o.missed.length : -1]));
  // a club game in the set: the mistake level for all, so the strong games' inaccuracies are no misses
  expect(await misses()).toEqual({ club: 1, s1: -1, s2: -1 });
  expect(computeRates(await countedOpportunities()).allowed_tactic).toEqual({ missed: 1, available: 3 });
  // only strong games left: their inaccuracies count
  await db.games.delete('club');
  await db.opportunities.delete(['club', 1]);
  expect(await misses()).toEqual({ s1: 1, s2: 1 });
});
