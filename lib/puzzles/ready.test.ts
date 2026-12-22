import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { dataVersion, db } from '@/lib/db';
import { clockWhy, gapsCount, hubCounts } from './ready';
import type { GameRow, MoveRow } from '@/lib/types';

const NOW = 1_800_000_000_000;
const QUIET = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const crit = (id: string) => ({ id, gameId: id.split(':')[0], ply: 20, fen: QUIET, bestUci: 'e1g1', gap: 30, found: false, date: 0 });
const game = (id: string, date: number, analysis = 'done'): GameRow =>
  ({ id, analysis, date, userColor: 'white', white: 'me', black: 'you', result: '1-0', pgn: '', critical: [crit(`${id}:20`)] }) as unknown as GameRow;

beforeEach(async () => {
  await Promise.all([db.games, db.moves, db.mistakes, db.settings, db.puzzleAttempts].map((t) => t.clear()));
});

it('counts from the newest analysed games, once, until the data changes', async () => {
  await db.games.bulkAdd([game('a', 1), game('b', 2), game('c', 3, 'pending')]);
  await db.moves.bulkAdd([20, 22].map((ply) => ({ gameId: 'a', ply, fen: QUIET, san: 'a3', uci: 'a2a3', winBefore: 50 }) as MoveRow));
  const first = hubCounts(NOW);
  expect(hubCounts(NOW + 1000)).toBe(first); // kept
  const c = await first;
  expect(c.threat).toEqual({ n: 0, why: 'importMore' }); // the positions it looks through (none here: no opponent move before yours)
  expect(c.clock).toEqual({ n: 0, why: 'noClock' }); // games there, but no clock times in them
  expect(c.endgames).toEqual({ n: 5, why: 'nothingDue' }); // today's new positions
  expect(c.repertoire!.why).toBe(c.repertoire!.n ? 'nothingDue' : 'importMore');
  expect(c.critical!.n).toBe(2);
  expect(c.judge).toEqual({ n: 2, why: 'importMore' });
  expect(c.defence).toEqual({ n: 0, why: 'importMore' });

  // an answer is a write: read again, and the solved moment drops out
  const v = dataVersion();
  await db.puzzleAttempts.add({ puzzleId: 'a:20', mode: 'critical', solved: true, timeMs: 1, at: NOW });
  expect(dataVersion()).toBeGreaterThan(v);
  const again = hubCounts(NOW + 2000);
  expect(again).not.toBe(first);
  expect((await again).critical).toEqual({ n: 1, why: 'importMore' });
  // and after a minute without writes
  expect(hubCounts(NOW + 2000 + 60_000)).not.toBe(again);
});

it('clock: no clock times in the games read, else worked through, else more games', () => {
  const m = (clockMs?: number) => ({ gameId: 'a', ply: 1, fen: QUIET, san: 'a3', uci: 'a2a3', clockMs }) as MoveRow;
  expect(clockWhy(3, [m(), m()], false)).toBe('noClock');
  expect(clockWhy(3, [m(), m(60_000)], false)).toBe('importMore');
  expect(clockWhy(3, [m(60_000)], true)).toBe('nothingDue');
  expect(clockWhy(0, [], false)).toBe('importMore');
});

it('gaps: none without lines; not checked while the explorer has not answered every position', () => {
  expect(gapsCount(0, 0, 0, 0)).toEqual({ n: 0, why: 'importMore' });
  expect(gapsCount(5, 0, 2, 4)).toEqual({ n: 0, why: 'unchecked' });
  expect(gapsCount(5, 0, 4, 4)).toEqual({ n: 0, why: 'noGaps' });
  expect(gapsCount(5, 3, 2, 4).n).toBe(3);
});
