import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { JUDGEMENTS, type LedgerRow } from '@/lib/mastery';
import { DRILLS, type ThinkingRow } from '@/lib/thinking';
import { measured } from '@/lib/rates';
import type { OpportunityRow } from '@/lib/types';
import { buildSnapshot, cleanSnapshot, DRILL_NAMES, JUDGES, LEVEL_NAMES, SPEED_NAMES } from './snapshot';
import { LEVELS, SPEEDS } from '@/lib/settings';
import { cleanHomework, COMMENT_MAX, homeworkBranch, homeworkNotes, MAX_SET_VAR_MOVES, parseHomeworkPgn } from './homework';
import { db } from '@/lib/db';
import { addHomework, getHomework, listHomework, nextAfter, nextIndex, recordHomework, recordShown, removeHomework, solvedLine, summary, type HomeworkSet } from './sets';
import { MESSAGES } from '@/lib/i18n/messages';
import type { Locale } from '@/lib/i18n/config';
import { createT } from '@/lib/i18n/t';

// an id in the selection half (lib/rates.ts measured), which the leaks are ranked on
const sel = (id: string) => { let s = id; for (let k = 0; measured(s); k++) s = `${id}~${k}`; return s; };
const opp = (gameId: string, available: OpportunityRow['available'], missed: OpportunityRow['missed'], bad = false): OpportunityRow =>
  ({ gameId, ply: 12, date: 0, phase: 'middlegame', bad, available, missed });

describe('profile snapshot', () => {
  it('keeps copies of the judgement and drill lists', () => {
    expect([...JUDGES]).toEqual([...JUDGEMENTS, 'rating']); // 'rating': links made before games alone decided
    expect([...DRILL_NAMES]).toEqual([...DRILLS]);
    expect([...LEVEL_NAMES]).toEqual(LEVELS);
    expect([...SPEED_NAMES]).toEqual([...SPEEDS]);
  });

  it('W16: says what it measures: the level, the speeds counted and the dates of the games covered', () => {
    const opps = [opp('a', [], []), { ...opp('b', [], []), date: 5000 }, { ...opp('c', [], []), date: 9e12, undated: true as const }, { ...opp('d', [], []), date: 2000 }];
    const s = buildSnapshot({ games: 3, opps, ledger: [], thinking: [], homework: [], minChances: 10, level: 'strong', speeds: ['blitz', 'rapid'] });
    expect(s).toMatchObject({ level: 'strong', speeds: ['blitz', 'rapid'], dates: { from: 0, to: 5000 } }); // the undated game left out
    expect(cleanSnapshot(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(cleanSnapshot({ ...s, level: 'master' })).toBeNull();
    expect(cleanSnapshot({ ...s, speeds: ['blitz', 'hyper'] })).toBeNull();
    expect(cleanSnapshot({ ...s, dates: { from: 9, to: 1 } })).toBeNull();
    const old = { ...s, level: undefined, speeds: undefined, dates: undefined };
    expect(cleanSnapshot(old)).toEqual(old); // a link from before (toEqual: an undefined field is a missing one)
  });

  it('W14: homework results carry the due day and a mark per position, checked against the counts', () => {
    const base = buildSnapshot({ games: 1, opps: [], ledger: [], thinking: [], homework: [], minChances: 10 });
    const id = 'AbCdEfGhIjKlMnOpQrStUv';
    const h = { id, title: 'Week 2', due: '2026-12-07', total: 5, firstTry: 1, solved: 2, marks: 'flsx-' };
    const { id: _id, ...shown } = h; void _id;
    expect(cleanSnapshot({ ...base, homework: [h] })?.homework).toEqual([shown]); // the id opens the set: nobody with the profile may have it
    expect(cleanSnapshot({ ...base, homework: [{ title: 'Old', total: 3, firstTry: 1, solved: 2 }] })?.homework).toEqual([{ title: 'Old', total: 3, firstTry: 1, solved: 2 }]);
    for (const bad of [{ marks: 'ffsx-' }, { marks: 'flsx' }, { marks: 'flsq-' }, { id: '../x' }, { due: '2026-13-01' }])
      expect(cleanSnapshot({ ...base, homework: [{ ...h, ...bad }] })).toBeNull();
    // a set whose id isn't a link's is left out of a new snapshot, not the whole snapshot refused
    expect(buildSnapshot({ games: 1, opps: [], ledger: [], thinking: [], homework: [h, { ...h, id: 'local' }], minChances: 10 }).homework).toEqual([shown]);
  });

  it('holds figures only: no game ids, moves, PGN, opponents or username', () => {
    const opps = [
      ...Array.from({ length: 10 }, (_, i) => opp(sel(`lichess:Opp${i}`), ['missed_fork'], i < 4 ? ['missed_fork'] : [])),
      opp('lichess:xyz', ['hung_piece'], [], true),
    ];
    const ledger: LedgerRow[] = [{ tag: 'missed_fork', before: { missed: 4, available: 10 }, since: { missed: 1, available: 10 }, start: 5, work: 3, judgement: 'better' }];
    const thinking: ThinkingRow[] = [{ drill: 'threat', total: 8, recent: { n: 5, pct: 60 }, before: { n: 3, pct: 33 } }];
    const s = buildSnapshot({ games: 2, opps, ledger, thinking, homework: [{ title: 'Week 1', total: 3, firstTry: 1, solved: 2 }], name: '  Coach Ana ', minChances: 10 });
    expect(s).toEqual({
      name: 'Coach Ana',
      dates: { from: 0, to: 0 },
      stats: { games: 2, moves: 11, other: 1, errors: 1 },
      leaks: ['missed_fork'],
      perTen: [3.6], // 4 misses in the 11 games of the selection half
      rates: [{ tag: 'hung_piece', missed: 0, available: 1 }, { tag: 'missed_fork', missed: 4, available: 10 }],
      ledger: [{ tag: 'missed_fork', before: { missed: 4, available: 10 }, since: { missed: 1, available: 10 }, judgement: 'better' }],
      thinking: [{ drill: 'threat', total: 8, recent: { n: 5, pct: 60 }, before: { n: 3, pct: 33 } }],
      homework: [{ title: 'Week 1', total: 3, firstTry: 1, solved: 2 }],
    });
    const json = JSON.stringify(s);
    for (const x of ['lichess:', 'Opp', '"gameId"', '"ply"', '"start"', '"work"']) expect(json).not.toContain(x);
    expect(cleanSnapshot(JSON.parse(json))).toEqual(s);
  });

  it('cleaning keeps known fields only, and refuses unknown tags or bad numbers', () => {
    const s = buildSnapshot({ games: 1, opps: [], ledger: [], thinking: [], homework: [], minChances: 10 });
    const sent = { ...s, pgn: '[Event "x"] 1. e4', opponent: 'Magnus', username: 'ana', stats: { ...s.stats, white: 'Magnus' } };
    const kept = JSON.stringify(cleanSnapshot(sent));
    for (const x of ['pgn', 'Magnus', 'ana', 'e4']) expect(kept).not.toContain(x);
    expect(cleanSnapshot({ ...s, leaks: ['<script>'] })).toBeNull();
    expect(cleanSnapshot({ ...s, stats: { games: -1, moves: 0, other: 0 } })).toBeNull();
    expect(cleanSnapshot({ ...s, stats: { games: 1, moves: 0, other: 2, errors: 1 } })).toBeNull(); // more judgement errors than errors
    expect(cleanSnapshot({ ...s, stats: { games: 1, moves: 0, other: 2 } })?.stats).toEqual({ games: 1, moves: 0, other: 2 }); // a link from before U3
    expect(cleanSnapshot({ ...s, rates: [{ tag: 'missed_fork', missed: 5, available: 2 }] })).toBeNull();
    expect(cleanSnapshot('x')).toBeNull();
    // a link made before games alone decided may carry 'rating': still a valid link
    const old = { ...s, ledger: [{ tag: 'missed_fork', before: { missed: 4, available: 30 }, since: { missed: 1, available: 20 }, rating: 1400, judgement: 'rating' }] };
    expect(cleanSnapshot(old)?.ledger[0].judgement).toBe('rating');
  });

  it('ranks the leaks as the profile does: misses on the selection half only (lib/rates.ts leaks)', () => {
    // pins missed in 10 measurement-half games, forks in 3 selection-half ones: all games would put pins first
    const mes = (id: string) => { let x = id; for (let k = 0; !measured(x); k++) x = `${id}~${k}`; return x; };
    const opps = [
      ...Array.from({ length: 10 }, (_, i) => opp(mes(`m${i}`), ['missed_pin', 'missed_fork'], ['missed_pin'])),
      ...Array.from({ length: 10 }, (_, i) => opp(sel(`s${i}`), ['missed_pin', 'missed_fork'], i < 3 ? ['missed_fork'] : [])),
    ];
    const s = buildSnapshot({ games: 20, opps, ledger: [], thinking: [], homework: [], minChances: 10 });
    expect(s.leaks).toEqual(['missed_fork']);
    expect(s.perTen).toEqual([3]);
    expect(cleanSnapshot({ ...s, perTen: [3, 1] })).toBeNull();
    expect(cleanSnapshot({ ...s, perTen: [11] })).toBeNull();
  });

  it('V2: leaves the provisional positional patterns out of the leaks, but keeps their rates', () => {
    const opps = Array.from({ length: 10 }, (_, i) => opp(sel(`g${i}`), ['wrong_trade', 'missed_fork'], ['wrong_trade', ...(i < 2 ? ['missed_fork' as const] : [])]));
    const s = buildSnapshot({ games: 10, opps, ledger: [], thinking: [], homework: [], minChances: 10 });
    expect(s.leaks).toEqual(['missed_fork']);
    expect(s.rates.map((r) => r.tag)).toContain('wrong_trade');
  });
});

const PGN = `[Event "Homework"]
[SetUp "1"]
[FEN "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"]

1. Ra8# *

[FEN "r5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1"]
[SetUp "1"]

1... Ra1# *

[Event "No FEN"]

1. e4 e5 *

[FEN "6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1"]

1. Rb1 *`;

describe('homework', () => {
  it('splits games without a blank line between them, and tells a long solution from a bad one (160)', () => {
    const g = '[FEN "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"]\n\n1. Ra8# 1-0';
    expect(parseHomeworkPgn(`${g}\n${g}\n${g.replace('Ra8#', 'Ra9')}`)).toMatchObject({ positions: [{ solution: ['a1a8'] }, { solution: ['a1a8'] }], skipped: 1, long: 0 });
    const shuffle = (n: number) => Array.from({ length: n }, (_, i) => ['Kf1', 'Kf8', 'Kg1', 'Kg8'][i % 4]).join(' ');
    const long = (n: number) => parseHomeworkPgn(g.replace('1. Ra8# 1-0', `${shuffle(n)} *`));
    expect(long(40)).toMatchObject({ positions: [{}], skipped: 0, long: 0 });
    expect(long(42)).toEqual({ positions: [], skipped: 0, long: 1 });
  });
  it('reads each game with a [FEN] as a position and its line; skips the rest', () => {
    const { positions, skipped } = parseHomeworkPgn(PGN);
    expect(positions).toEqual([
      { fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', solution: ['a1a8'] },
      { fen: 'r5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1', solution: ['a8a1'] },
      { fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', solution: ['a1b1'] },
    ]);
    expect(skipped).toBe(1);
  });

  it('cleaning replays every line and checks the title and date', () => {
    const positions = parseHomeworkPgn(PGN).positions;
    expect(cleanHomework({ title: ' Mates ', due: '2026-12-07', positions, extra: 1 })).toEqual({ title: 'Mates', due: '2026-12-07', positions });
    expect(cleanHomework({ title: 'x', positions: [{ fen: positions[0].fen, solution: ['a1a7', 'g8h8', 'e1e2'] }] })).toBeNull();
    expect(cleanHomework({ title: 'x', positions: [{ fen: 'nonsense', solution: ['a1a8'] }] })).toBeNull();
    expect(cleanHomework({ title: 'x', due: 'soon', positions })).toBeNull();
    expect(cleanHomework({ title: 'x', due: '2026-02-31', positions })).toBeNull(); // no such day
    expect(cleanHomework({ title: 'x', positions: [] })).toBeNull();
  });

  it('a set added locally keeps first-try results, and adding it again keeps them', async () => {
    const hw = { title: 'Mates', positions: parseHomeworkPgn(PGN).positions };
    await addHomework('abc', hw, 1000);
    await recordHomework('abc', 0, false);
    await recordHomework('abc', 0, true);
    await recordHomework('abc', 1, true);
    await addHomework('abc', hw, 2000);
    const set = (await getHomework('abc'))!;
    expect(set.added).toBe(1000);
    expect(summary(set)).toEqual({ id: 'abc', title: 'Mates', total: 3, firstTry: 1, solved: 2, marks: 'lf-' });
    expect(nextIndex(set)).toBe(2);
    expect((await listHomework()).map((s) => s.id)).toEqual(['abc']);
  });

  it('W13: a shown solution is recorded as shown, never as solved, across reloads; shown positions aren\'t asked again', async () => {
    const hw = { title: 'Shown', due: '2026-12-07', positions: parseHomeworkPgn(PGN).positions };
    await addHomework('shown', hw, 1000);
    await recordHomework('shown', 0, false);
    await recordShown('shown', 0);
    await recordHomework('shown', 0, true); // replayed after a reload
    await recordHomework('shown', 1, true);
    await recordShown('shown', 1); // shown after solving: still solved
    const set = (await getHomework('shown'))!;
    expect(set.results).toEqual({ 0: { first: false, solved: false, shown: true }, 1: { first: true, solved: true } });
    expect(summary(set)).toEqual({ id: 'shown', title: 'Shown', due: '2026-12-07', total: 3, firstTry: 1, solved: 1, marks: 'sf-' });
    expect(nextIndex(set)).toBe(2);
    await removeHomework('shown');
  });

  it('W13: Next goes round the set to another open position, and to the end when there is none', () => {
    const positions = parseHomeworkPgn(PGN).positions;
    const set = (results: Record<number, { first: boolean; solved: boolean; shown?: true }>) => ({ id: 'n', added: 0, title: 'x', positions, results });
    expect(nextAfter(set({}), 0)).toBe(1);
    expect(nextAfter(set({}), 2)).toBe(0);
    expect(nextAfter(set({ 1: { first: false, solved: false, shown: true } }), 0)).toBe(2);
    expect(nextAfter(set({ 1: { first: true, solved: true }, 2: { first: false, solved: false, shown: true } }), 0)).toBeUndefined(); // only this one open
    expect(nextAfter({ ...set({}), positions: positions.slice(0, 1) }, 0)).toBeUndefined(); // a one-position set
  });

  it('a corrupt stored row is skipped, never thrown on; bad result entries are dropped; a set can be removed', async () => {
    const positions = parseHomeworkPgn(PGN).positions;
    await db.settings.bulkPut([
      { key: 'homework:null', value: null },
      { key: 'homework:noresults', value: { id: 'noresults', added: 1, title: 'x', positions } },
      { key: 'homework:nopositions', value: { id: 'nopositions', added: 1, title: 'x', results: {} } },
      { key: 'homework:illegal', value: { id: 'illegal', added: 1, title: 'x', results: {}, positions: [{ fen: positions[0].fen, solution: ['a1h8'] }] } },
      { key: 'homework:ok', value: { id: 'ok', added: 3000, title: 'Fine', positions, results: { 0: { first: true, solved: true }, 1: null, 9: { first: true, solved: true }, 2: 'x' } } },
    ]);
    expect((await listHomework()).map((s) => s.id)).toEqual(['ok', 'abc']);
    expect(await getHomework('null')).toBeUndefined();
    expect(await getHomework('noresults')).toBeUndefined();
    expect(summary((await getHomework('ok'))!)).toEqual({ id: 'ok', title: 'Fine', total: 3, firstTry: 1, solved: 1, marks: 'f--' });
    await recordHomework('null', 0, true); // no throw
    await removeHomework('ok');
    expect((await listHomework()).map((s) => s.id)).toEqual(['abc']);
  });
});

describe('homework variations and comments', () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const VARS = `[FEN "${START}"]

1. e4 {Take the centre.} (1. d4 {Also good.} 1... d5 2. c4) (1. f3? {Weakens the king.} 1... e5 2. g4?? Qh4#) 1... e5 (1... c5) 2. Nf3 {Develop.} (2. Bc4) *`;

  it('keeps the coach\'s tree: variations at your turns, marks and comments; the opponent\'s replies stay the line\'s', () => {
    const [p] = parseHomeworkPgn(VARS).positions;
    expect(p).toEqual({
      fen: START, solution: ['e2e4', 'e7e5', 'g1f3'], tree: [
        { m: 'e2e4', c: 'Take the centre.', k: [{ m: 'e7e5', k: [{ m: 'g1f3', c: 'Develop.' }, { m: 'f1c4' }] }] },
        { m: 'd2d4', c: 'Also good.', k: [{ m: 'd7d5', k: [{ m: 'c2c4' }] }] },
        { m: 'f2f3', g: '?', c: 'Weakens the king.', k: [{ m: 'e7e5', k: [{ m: 'g2g4', g: '??', k: [{ m: 'd8h4' }] }] }] },
      ],
    });
    expect(cleanHomework({ title: 'x', positions: [p] })).toEqual({ title: 'x', positions: [p] }); // the server keeps it
  });

  it('a refuted try is wrong, with the coach\'s refutation; another variation is a line to follow', () => {
    const [p] = parseHomeworkPgn(VARS).positions;
    expect(homeworkBranch(p, [], 'f2f3')).toEqual({ refuted: ['e7e5', 'g2g4', 'd8h4'], san: 'f3? e5 g4?? Qh4#' });
    expect(homeworkBranch(p, [], 'd2d4')).toEqual({ line: ['d2d4', 'd7d5', 'c2c4'] });
    expect(homeworkBranch(p, ['e2e4', 'e7e5'], 'f1c4')).toEqual({ line: ['f1c4'] });
    expect(homeworkBranch(p, [], 'g1f3')).toBeUndefined(); // not the coach's
    expect(homeworkBranch(p, ['e2e4', 'c7c5'], 'g1f3')).toBeUndefined(); // off the tree
    // ?! refutes too; !? doesn't
    const [q] = parseHomeworkPgn(`[FEN "${START}"]\n\n1. e4 (1. a3?! a5) (1. b4!? e5) *`).positions;
    expect(homeworkBranch(q, [], 'a2a3')).toEqual({ refuted: ['a7a5'], san: 'a3?! a5' });
    expect(homeworkBranch(q, [], 'b2b4')).toEqual({ line: ['b2b4', 'e7e5'] });
  });

  it('gives the comments of the moves just played, along the line taken', () => {
    const [p] = parseHomeworkPgn(VARS).positions;
    expect(homeworkNotes(p, ['e2e4', 'e7e5'], 2)).toEqual(['Take the centre.']);
    expect(homeworkNotes(p, ['e2e4', 'e7e5', 'g1f3'], 1)).toEqual(['Develop.']);
    expect(homeworkNotes(p, ['d2d4', 'd7d5'], 2)).toEqual(['Also good.']);
    expect(homeworkNotes(p, ['f2f3', 'e7e5', 'g2g4', 'd8h4'], 4)).toEqual(['Weakens the king.']);
    expect(homeworkNotes(p, ['e2e4', 'e7e5', 'g1f3'], 0)).toEqual([]);
  });

  it('homework from before trees: its accepted first moves end the position, each turn its own', () => {
    // Nf3 Nf6 Ng1 Ng8 comes back to the start: e4 is accepted at the first turn, d4 only at the third
    const old = { fen: START, solution: ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3'], alts: [['e2e4'], [], [], [], ['d2d4']] };
    expect(cleanHomework({ title: 'x', positions: [old] })?.positions[0]).toEqual(old);
    expect(homeworkBranch(old, [], 'e2e4')).toEqual({ line: ['e2e4'] });
    expect(homeworkBranch(old, [], 'd2d4')).toBeUndefined();
    expect(homeworkBranch(old, ['g1f3', 'g8f6', 'f3g1', 'f6g8'], 'd2d4')).toEqual({ line: ['d2d4'] });
    expect(homeworkBranch(old, ['g1f3', 'g8f6', 'f3g1', 'f6g8'], 'e2e4')).toBeUndefined();
  });

  it(`caps a set at ${MAX_SET_VAR_MOVES} moves off the solutions: the server refuses more, pasted PGN leaves the rest out`, () => {
    const vars = ['a3', 'a4', 'b3', 'b4', 'c3', 'c4', 'd3', 'd4'].map((x) => `(1. ${x} Nf6 2. h3 Ng8 3. h4)`).join(' ');
    const game = `[FEN "${START}"]\n\n1. e4 ${vars} *`; // 8 variations of 5 moves
    const n = MAX_SET_VAR_MOVES / 40;
    const read = parseHomeworkPgn(Array(n + 2).fill(game).join('\n\n')).positions;
    expect(read).toHaveLength(n + 2);
    expect(read.slice(n).every((p) => !p.tree)).toBe(true); // nothing left for them
    expect(cleanHomework({ title: 'x', positions: read })).not.toBeNull();
    expect(cleanHomework({ title: 'x', positions: [...read.slice(0, n), read[0]] })).toBeNull();
  });

  it('the server replays the tree', () => {
    const one = (tree: unknown) => cleanHomework({ title: 'x', positions: [{ fen: START, solution: ['e2e4'], tree }] })?.positions[0] ?? null;
    expect(one([{ m: 'e2e4' }, { m: 'd2d4', g: '?', c: `Bad ${String.fromCharCode(0x202e)}idea`, k: [{ m: 'd7d5' }] }]))
      .toEqual({ fen: START, solution: ['e2e4'], tree: [{ m: 'e2e4' }, { m: 'd2d4', g: '?', c: 'Bad idea', k: [{ m: 'd7d5' }] }] });
    expect(one([{ m: 'd2d4' }, { m: 'e2e4' }])).toBeNull(); // its line is not the solution
    expect(one([{ m: 'e2e4' }, { m: 'd2d5' }])).toBeNull(); // illegal
    expect(one([{ m: 'e2e4' }, { m: 'd2d4', k: [{ m: 'd2d4' }] }])).toBeNull(); // illegal after it
    expect(one([{ m: 'e2e4' }, { m: 'e2e4' }])).toBeNull(); // twice
    expect(one([{ m: 'e2e4' }, { m: 'd2d4', g: '<b>' }])).toBeNull(); // not a mark
    expect(one([{ m: 'e2e4' }, ...['a2a3', 'a2a4', 'b2b3', 'b2b4', 'c2c3', 'c2c4', 'd2d3', 'd2d4', 'f2f3'].map((m) => ({ m }))])).toBeNull(); // over MAX_ALTS
    expect(one([{ m: 'e2e4' }, { m: 'd2d4', k: 'd7d5' }])).toBeNull();
    expect(one([])).toBeNull();
  });
  it('the server replays alternatives and cleans comments to capped plain text', () => {
    const base = { fen: START, solution: ['e2e4'] };
    const one = (p: object) => cleanHomework({ title: 'x', positions: [{ ...base, ...p }] })?.positions[0] ?? null;
    expect(one({ alts: [['e2e5']] })).toBeNull(); // illegal
    expect(one({ alts: [['e2e4']] })).toBeNull(); // the move itself
    expect(one({ alts: [[], []] })).toBeNull(); // longer than the line
    expect(one({ alts: [['a2a3', 'a2a4', 'b2b3', 'b2b4', 'c2c3', 'c2c4', 'd2d3', 'd2d4', 'f2f3']] })).toBeNull(); // over MAX_ALTS
    expect(one({ alts: 'd2d4' })).toBeNull();
    expect(one({ alts: [[]] })).toEqual(base); // nothing to keep
    const ctl = String.fromCharCode(0, 7, 0x1b, 0x85, 0x202e, 0x2066);
    expect(one({ comment: `Mate ${ctl} next<script>` })).toEqual({ ...base, comment: 'Mate next<script>' }); // text, never markup
    expect(one({ comment: 'x'.repeat(COMMENT_MAX + 50) })?.comment).toHaveLength(COMMENT_MAX);
    expect(one({ comment: 42 })).toEqual(base);
    expect(one({ comment: ctl })).toEqual(base);
  });
});

describe('solvedLine, the result in words for the coach (459)', () => {
  const said = (marks: string, locale: Locale = 'en') => solvedLine({
    positions: [...marks].map(() => ({ fen: '', solution: [] })),
    results: Object.fromEntries([...marks].map((m, i) => [i, { first: m === 'f', solved: m === 'f' || m === 'l', ...(m === 's' ? { shown: true } : {}) }])),
  } as unknown as HomeworkSet, createT(locale, MESSAGES[locale]), locale);

  it('names the puzzles, one or several', () => {
    expect(said('fsfl')).toBe('Solved: puzzles 1, 3 and 4. Missed: puzzle 2.');
    expect(said('sfx')).toBe('Solved: puzzle 2. Missed: puzzles 1 and 3.');
    expect(said('ffff')).toBe('All solved.');
    expect(said('sx')).toBe('None solved.');
    expect(said('f')).toBe('Solved: puzzle 1.');
    expect(said('s')).toBe('Missed: puzzle 1.');
  });

  it('in every language, also for 21 puzzles', () => {
    expect(said('fsfl', 'de')).toBe('Gelöst: Aufgaben 1, 3 und 4. Nicht gelöst: Aufgabe 2.');
    expect(said('fsfl', 'es')).toBe('Resueltas: posiciones 1, 3 y 4. Fallada: posición 2.');
    expect(said('fsfl', 'ru')).toBe('Решены: задачи 1, 3 и 4. Не решена: задача 2.');
    expect(said('f'.repeat(21) + 's', 'ru')).toMatch(/^Решены: задачи 1, .* и 21\. Не решена: задача 22\.$/);
  });
});
