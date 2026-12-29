import 'fake-indexeddb/auto';
import { beforeEach, expect, it } from 'vitest';
import { db } from '@/lib/db';
import { dayFirst, dueTotal, loadDue, loadQueue, mixQueue, oncePerPosition, sureRate, sureWrong, type DueItem } from './due';
import type { AttemptRow, CardRow, GameRow, MistakeRow, MoveRow } from '@/lib/types';
import { saveBook } from '@/lib/openings/repertoire';
import { dayKey } from './day';
import { setTournament } from './tournament';

const NOW = 1_800_000_000_000;
const DAY = 24 * 3600 * 1000;
const mistake = (ply: number, fen: string): MistakeRow =>
  ({ id: `g1:${ply}`, gameId: 'g1', ply, fen, playedUci: 'a2a3', tags: ['conversion'], winDrop: 30, phase: 'endgame', cls: 'mistake' }) as MistakeRow;
const FEN_A = '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1';
const FEN_B = '8/8/8/3k4/8/8/3P4/3K4 w - - 0 1';

beforeEach(async () => {
  await Promise.all([db.games, db.mistakes, db.moves, db.cards, db.settings, db.puzzleAttempts].map((t) => t.clear()));
});

it('counts what each mode has waiting, skipping playouts not yet due', async () => {
  await db.games.bulkAdd([
    { id: 'g1', analysis: 'error', date: 0 } as GameRow,
    { id: 'g2', analysis: 'pending', date: 0 } as GameRow,
  ]);
  await db.mistakes.bulkAdd([mistake(10, FEN_A), mistake(20, FEN_B)]);
  await db.moves.bulkAdd([10, 20].map((ply) => ({ gameId: 'g1', ply, winBefore: 95 }) as MoveRow));
  await db.cards.bulkAdd([
    { id: 'g1:10', mistakeId: 'g1:10', due: NOW - DAY, fsrs: { due: NOW - DAY, reps: 3 } } as CardRow,
    { id: 'g1:20', mistakeId: 'g1:20', due: NOW + DAY, fsrs: { due: NOW + DAY, reps: 3 } } as CardRow,
  ]);
  await db.settings.put({ key: 'playout:g1:10', value: { due: NOW + DAY } }); // g1:20 never played: due
  await db.settings.bulkPut([{ key: 'endgame:opp-1', value: { due: NOW - DAY } }, { key: 'endgame:opp-2', value: { due: NOW + DAY } }]); // one due

  expect(await loadDue(NOW)).toEqual({ cards: 1, lines: 0, playouts: 1, critical: 0, missed: 0, drills: 0, endgames: 1, pending: 1 });
});

it("keeps the menu's total until a write or a minute", async () => {
  const first = dueTotal(NOW);
  expect(dueTotal(NOW + 1000)).toBe(first);
  expect(await first).toBe(0);
  await db.cards.add({ id: 'g1:10', mistakeId: 'g1:10', due: NOW - DAY, fsrs: { due: NOW - DAY, reps: 3 } } as CardRow);
  await db.mistakes.add(mistake(10, FEN_A));
  const after = dueTotal(NOW + 2000);
  expect(after).not.toBe(first);
  expect(await after).toBe(1);
  expect(dueTotal(NOW + 2000 + 60_000)).not.toBe(after);
});

it('mixes the kinds into one queue by due time, alternating where the times tie', () => {
  const item = (kind: 'cards' | 'critical' | 'lines', id: string, at: number) => ({ kind, id, at }) as DueItem;
  const q = mixQueue([
    [item('cards', 'c1', 5), item('cards', 'c2', NOW)],
    [item('critical', 'k1', NOW), item('critical', 'k2', NOW)],
    [item('lines', 'l1', 1), item('lines', 'l2', NOW)],
  ]);
  expect(q.map((i) => i.id)).toEqual(['l1', 'c1', 'k1', 'c2', 'k2', 'l2']);
});

it('queues what loadDue counts, by due time', async () => {
  await db.games.add({ id: 'g1', analysis: 'error', date: 0 } as GameRow);
  await db.mistakes.bulkAdd([mistake(10, FEN_A), mistake(20, FEN_B)]);
  await db.moves.bulkAdd([10, 20].map((ply) => ({ gameId: 'g1', ply, winBefore: 95 }) as MoveRow));
  await db.cards.add({ id: 'g1:10', mistakeId: 'g1:10', due: NOW - DAY, fsrs: { due: NOW - DAY, reps: 3 } } as CardRow);
  await db.settings.bulkPut([{ key: 'playout:g1:10', value: { due: NOW + DAY } }, { key: 'endgame:opp-1', value: { due: NOW - 2 * DAY } }]);
  const q = await loadQueue(NOW);
  expect(q.map((i) => `${i.kind}:${i.id}`)).toEqual(['endgames:opp-1', 'cards:g1:10', 'playouts:g1:20']);
  const due = await loadDue(NOW);
  expect(q).toHaveLength(due.cards + due.lines + due.playouts + due.critical + due.endgames);
});

it('is all zero on an empty database', async () => {
  expect(await loadDue(NOW)).toEqual({ cards: 0, lines: 0, playouts: 0, critical: 0, missed: 0, drills: 0, endgames: 0, pending: 0 });
});

it('V10: with a tournament coming, the queue and its badge leave the repertoire lines to their own plan row', async () => {
  await saveBook({ name: 'Mine', color: 'white', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 *' }, 1000);
  const later = NOW + 10 * 60_000; // past the badge's cached total
  const lines = (await loadDue(later)).lines;
  expect(lines).toBeGreaterThan(0);
  expect((await loadQueue(later)).filter((i) => i.kind === 'lines')).toHaveLength(lines);
  expect(await dueTotal(later)).toBe(lines);
  await setTournament({ start: dayKey(NOW + 5 * DAY), days: 1, name: '' });
  expect(await loadQueue(later)).toEqual([]);
  expect(await dueTotal(later)).toBe(0);
  expect((await loadDue(later)).lines).toBe(lines); // the plan's repertoire row still counts them
});

const card = (id: string, fen: string, winDrop = 10, tags: string[] = []) => ({ kind: 'cards', id, at: 0, mistake: { id, fen, winDrop, tags } }) as unknown as DueItem;
const moment = (id: string, fen: string, gap = 20) => ({ kind: 'critical', id, at: 0, critical: { id, fen, gap, found: false } }) as unknown as DueItem;

it('asks a position once: the first list keeps it, and a card answered today holds back its critical moment', () => {
  const once = oncePerPosition([[card('a', FEN_A), card('twin', FEN_A.replace('0 1', '7 40'))], [moment('a', FEN_A), moment('b', FEN_B)]]);
  expect(once.flat().map((i) => `${i.kind}:${i.id}`)).toEqual(['cards:a', 'critical:b']);
  expect(oncePerPosition([[], [moment('b', FEN_B)]], new Set([FEN_B.split(' ', 4).join(' ')])).flat()).toEqual([]);
});

it('with more due than a day holds, takes the kinds in turn, trained patterns and costly mistakes first', () => {
  const q = dayFirst([[card('cheap', 'a', 5), card('dear', 'b', 60), card('target', 'c', 10, ['missed_fork'])], [moment('small', 'd', 16), moment('big', 'e', 40)]], ['missed_fork']);
  expect(q.map((i) => i.id)).toEqual(['target', 'big', 'dear', 'small', 'cheap']);
});

it('with more due than the day holds, what was tried before comes first, the longest waiting ahead', () => {
  const card = (id: string, at: number, winDrop: number, more: Partial<DueItem> = {}) => ({ kind: 'cards', id, at, mistake: { ...mistake(1, 'x'), tags: [], winDrop }, ...more }) as DueItem;
  const q = dayFirst([[card('new-dear', 1, 90), card('late', 9, 80, { tried: true }), card('oldest', 2, 5, { tried: true })], [card('old', 5, 1, { tried: true }), card('sure', 8, 1, { tried: true, sure: true })]], []);
  expect(q.map((x) => x.id)).toEqual(['sure', 'oldest', 'old', 'late', 'new-dear']);
});

it('a drill position missed with no mistake card brings its drill into the queue the next day', async () => {
  const fen = 'r1bq1rk1/1pp2pp1/p1np1n1p/2b1p3/P1B1P3/2PP4/1P3PPP/RNBQR1K1 w - - 0 9';
  await db.games.add({ id: 'g1', analysis: 'done', date: 1, userColor: 'white', speed: 'blitz' } as GameRow);
  await db.moves.add({ gameId: 'g1', ply: 17, fen, san: 'b4', uci: 'b2b4', score: { cp: -450 }, winBefore: 30, winAfter: 17, bestUci: 'b1d2' } as MoveRow);
  await db.puzzleAttempts.add({ puzzleId: 'g1:17', mode: 'defence', solved: false, timeMs: 1, at: NOW });
  expect((await loadQueue(NOW)).filter((i) => i.kind === 'drills')).toEqual([]);
  expect((await loadQueue(NOW + DAY)).filter((i) => i.kind === 'drills')).toMatchObject([{ id: 'defence', n: 1 }]);
  expect((await loadDue(NOW + DAY)).drills).toBe(1);
});

it('a wrong answer you were sure of comes back first, in a short queue and a long one, until it is answered again', async () => {
  const try_ = (puzzleId: string, solved: boolean, at: number, sure?: true) => ({ puzzleId, mode: 'mistakes', solved, timeMs: 1, at, ...(sure && { sure }) }) as AttemptRow;
  const tries = [try_('a', false, 1, true), try_('b', false, 1, true), try_('b', true, 2), try_('c', true, 1, true), try_('d', false, 1)];
  expect(sureWrong(tries)).toEqual(new Set(['a']));
  expect(sureRate(tries)).toEqual({ right: 1, of: 3 });
  const item = (id: string, at: number, sure?: true) => ({ kind: 'cards', id, at, mistake: mistake(1, id), ...(sure && { sure }) }) as DueItem;
  expect(mixQueue([[item('early', 1), item('firm', 9, true)]]).map((i) => i.id)).toEqual(['firm', 'early']);
  expect(dayFirst([[{ ...item('target', 1), mistake: { ...mistake(1, 'x'), tags: ['missed_fork'], winDrop: 90 } } as DueItem, item('firm', 9, true)]], ['missed_fork']).map((i) => i.id)).toEqual(['firm', 'target']);
  // the queue itself: two cards due, the later one failed while sure
  const card = (ply: number, due: number): CardRow => ({ id: `g1:${ply}`, mistakeId: `g1:${ply}`, due, fsrs: { due, reps: 1 } }) as CardRow;
  await db.games.put({ id: 'g1', analysis: 'done' } as GameRow);
  await db.mistakes.bulkPut([mistake(1, FEN_A), mistake(2, FEN_B)]);
  await db.cards.bulkPut([card(1, NOW - 2 * DAY), card(2, NOW - DAY)]);
  expect((await loadQueue(NOW)).map((i) => i.id)).toEqual(['g1:1', 'g1:2']);
  await db.puzzleAttempts.add(try_('g1:2', false, NOW - DAY, true));
  expect((await loadQueue(NOW)).map((i) => [i.id, i.sure])).toEqual([['g1:2', true], ['g1:1', undefined]]);
});

const CRIT = (ply: number, fen: string) => ({ id: `g1:${ply}`, gameId: 'g1', ply, fen, bestUci: 'e2e4', gap: 30, found: true, date: 1 });

it('139: a missed critical moment comes back ahead of the ones never tried, from the day after its answer', async () => {
  const now = new Date(2026, 11, 28, 12).getTime(), missed = new Date(2026, 11, 24, 18).getTime();
  await db.games.add({ id: 'g1', analysis: 'done', date: 1, critical: [CRIT(3, FEN_A), CRIT(5, FEN_B)] } as unknown as GameRow);
  await db.puzzleAttempts.add({ puzzleId: 'g1:5', mode: 'critical', solved: false, timeMs: 1, at: missed });
  const q = await loadQueue(now);
  expect(q.map((i) => [i.id, i.tried, i.at])).toEqual([['g1:5', true, new Date(2026, 11, 25).getTime()], ['g1:3', undefined, now]]);
  expect(dayFirst([q.slice().reverse()], [])[0].id).toBe('g1:5');
  expect((await loadQueue(missed + 60_000)).map((i) => i.id)).toEqual(['g1:3']); // not again the same day
});

it('140: just before a tournament and on its days, no play-out or critical moment never played before', async () => {
  const now = new Date(2026, 11, 28, 12).getTime();
  await db.games.add({ id: 'g1', analysis: 'done', date: 1, critical: [CRIT(3, FEN_A), CRIT(5, FEN_B)] } as unknown as GameRow);
  await db.puzzleAttempts.add({ puzzleId: 'g1:5', mode: 'critical', solved: false, timeMs: 1, at: now - 4 * DAY });
  const fens = ['8/8/8/4k3/8/8/5P2/4K3 w - - 0 1', '8/8/8/4k3/8/8/6P1/4K3 w - - 0 1'];
  await db.mistakes.bulkAdd([mistake(30, fens[0]), mistake(40, fens[1])]); // no best move: no cards of their own
  await db.moves.bulkAdd([30, 40].map((ply, i) => ({ gameId: 'g1', ply, fen: fens[i], winBefore: 95 }) as MoveRow)); // past the opening
  await db.settings.put({ key: 'playout:g1:30', value: { due: now - DAY } });
  expect((await loadQueue(now)).map((i) => i.id).sort()).toEqual(['g1:3', 'g1:30', 'g1:40', 'g1:5']);
  await setTournament({ start: dayKey(now), days: 1, name: '' });
  expect((await loadQueue(now)).map((i) => i.id).sort()).toEqual(['g1:30', 'g1:5']);
  expect(await loadDue(now)).toMatchObject({ playouts: 1, critical: 1 });
});
