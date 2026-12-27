import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { setFlag } from '@/lib/settings';
import { gradeThreat, loadThreat, materialGain, nextThreat, nullMoveFen, nullSearch, THREAT_DEPTH, threatCandidates, threatOf, threatProgress, type ThreatCandidate } from './threat';
import type { Analysis } from '@/lib/engine/uci';
import type { AttemptRow, GameRow, MoveClass, MoveRow } from '@/lib/types';

const analyseFen = vi.hoisted(() => vi.fn());
vi.mock('@/lib/puzzles/refute', () => ({ analyseFen, alsoGood: vi.fn() }));

// 1.e4 e5 2.Qh5: Black to move
const AFTER_QH5 = 'rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2';

describe('nullMoveFen', () => {
  it('flips the side to move and clears the en-passant square', () => {
    expect(nullMoveFen('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2')).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2');
    expect(nullMoveFen(AFTER_QH5)).toBe('rnbqkbnr/pppp1ppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQkq - 1 2');
  });
  it('is undefined when the side to move is in check (passing would leave its king attacked)', () => {
    // 1.e4 f5 2.Qh5+: Black in check
    expect(nullMoveFen('rnbqkbnr/ppppp1pp/8/5p1Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2')).toBeUndefined();
  });
  it('is undefined for a FEN that is not a position', () => {
    expect(nullMoveFen('nonsense')).toBeUndefined();
    expect(nullMoveFen('8/8/8/8/8/8/8/8 w - - 0 1')).toBeUndefined();
  });
});

const game = (id: string, extra: Partial<GameRow> = {}): GameRow => ({
  id, source: 'pgn', white: 'a', black: 'b', userColor: 'black', result: '*', speed: 'blitz', date: 1, pgn: '', importedAt: 0, analysis: 'done', ...extra,
});
const row = (gameId: string, ply: number, fen: string, uci: string, over: Partial<MoveRow> = {}): MoveRow =>
  ({ gameId, ply, fen, san: uci, uci, winBefore: 50, cls: 'good' as MoveClass, ...over });
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';
const AFTER_E5 = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2';
// black (you) plays 1...e5 and 2...Nc6, with White's 2.Qh5 between
const g1 = (over: Partial<MoveRow> = {}) => [
  row('g', 1, START, 'e2e4'), row('g', 2, AFTER_E4, 'e7e5'), row('g', 3, AFTER_E5, 'd1h5'),
  row('g', 4, AFTER_QH5, 'b8c6', over), row('g', 5, 'x', 'h5f7'),
];

describe('threatCandidates', () => {
  it('takes your positions right after their move while the game is open; your errors first', () => {
    const got = threatCandidates([game('g'), game('h', { date: 5 })], [...g1({ cls: 'blunder' }), row('h', 1, START, 'e2e4'), row('h', 2, AFTER_E4, 'c7c5')]);
    expect(got.map((c) => c.id)).toEqual(['g:4', 'h:2', 'g:2']);
    expect(got[0]).toMatchObject({ lastMove: ['d1', 'h5'], lastSan: 'd1h5', error: true, played: 'b8c6', reply: 'h5f7', userColor: 'black' });
    expect(got[0].nullFen.split(' ')[1]).toBe('w');
  });
  it('skips decided games, skipped ids and a side to move in check', () => {
    expect(threatCandidates([game('g')], g1({ winBefore: 95 })).map((c) => c.id)).toEqual(['g:2']);
    expect(threatCandidates([game('g')], g1(), new Set(['g:4', 'g:2']))).toEqual([]);
    const check = [row('c', 1, START, 'e2e4'), row('c', 2, AFTER_E4, 'f7f5'), row('c', 3, 'x', 'd1h5'),
      row('c', 4, 'rnbqkbnr/ppppp1pp/8/5p1Q/4P3/8/PPPP1PPP/RNB1KBNR b KQkq - 1 2', 'g7g6')];
    expect(threatCandidates([game('c')], check).map((c) => c.id)).toEqual(['c:2']);
  });
});

// g:4, after 2.Qh5, where you then erred and White played Qxf7
const cand = (over: Partial<ThreatCandidate> = {}): ThreatCandidate => ({ ...threatCandidates([game('g')], g1({ cls: 'mistake' }))[0], ...over });
const an = (bestUci: string, cp: number, pv: string[] = [bestUci]): Analysis => ({ bestUci, score: { cp }, pv });

describe('threatOf', () => {
  it('counts a null-move line that gains the opponent at least 15 win %', () => {
    // you are at 50 %: White passing to +250 cp is ~71 %, a 21-point gain
    const t = threatOf(cand(), an('h5f7', 250, ['h5f7']));
    expect(t).toMatchObject({ uci: 'h5f7', san: 'Qxf7+', line: ['Qxf7+'], punished: true });
    expect(t!.gain).toBeGreaterThan(15);
  });
  it('drops a line that wins nothing, however large the swing: an even trade, or material given back (256)', () => {
    // 1.e4 d5, White to move again: exd5 Qxd5 is an even trade
    const trade = cand({ nullFen: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2' });
    expect(threatOf(trade, an('e4d5', 200, ['e4d5', 'd8d5']))).toBeUndefined(); // ~68 %: 18 points, nothing won
    expect(threatOf(trade, an('e4d5', 600, ['e4d5', 'd8d5']))).toBeUndefined(); // ~90 %, and still an even trade
    expect(threatOf(cand(), an('h5f7', 250, ['h5f7', 'e8f7']))).toBeUndefined(); // the queen for a pawn
    expect(threatOf(cand(), { bestUci: 'h5f7', score: { mate: 3 }, pv: ['h5f7', 'e8f7'] })).toBeDefined(); // mate wins
  });
  it('counts material once the line settles, exchanges whole', () => {
    expect(materialGain(AFTER_QH5.replace(' b ', ' w '), ['h5f7'])).toBe(1);
    expect(materialGain(AFTER_QH5.replace(' b ', ' w '), ['h5f7', 'e8f7'])).toBe(-8);
    expect(materialGain('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['e4d5', 'd8d5', 'b1c3', 'd5a5'])).toBe(0);
    // past four plies the line goes on only while it captures: dxc6 Nxc6 counted, the quiet Nf3 ends it
    expect(materialGain('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['e4d5', 'g8f6', 'b1c3', 'c7c6', 'd5c6', 'b8c6', 'g1f3', 'e7e5'])).toBe(1);
    expect(materialGain('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['e4d5', 'g8f6', 'b1c3', 'c7c6', 'd5c6'])).toBe(2);
  });
  it('drops a quiet position: a spare tempo is not a threat', () => {
    expect(threatOf(cand(), an('h5e5', 100))).toBeUndefined(); // ~59 %: 9 points
    expect(threatOf(cand(), { bestUci: null, score: { cp: 900 }, pv: [] })).toBeUndefined();
    expect(threatOf(cand(), { bestUci: 'h5f7', score: {}, pv: [] })).toBeUndefined();
  });
  it('reads mates and the side that passed; punished only when you erred and they then played it', () => {
    expect(threatOf(cand({ error: false }), { bestUci: 'h5f7', score: { mate: 2 }, pv: ['h5f7'] })!.punished).toBe(false);
    expect(threatOf(cand({ reply: 'g1f3' }), an('h5f7', 400))!.punished).toBe(false);
    // the opponent is Black here: a big White score is no threat for Black
    const black = cand({ nullFen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2' });
    expect(threatOf(black, an('d8h4', 400, ['d8h4', 'a2a3', 'h4e4']))).toBeUndefined();
    expect(threatOf(black, an('d8h4', -400, ['d8h4', 'a2a3', 'h4e4']))).toBeDefined();
  });
});

describe('nextThreat', () => {
  it('searches lazily up to the first real threat and says where to go on', async () => {
    const list = [cand({ id: 'a' }), cand({ id: 'b' }), cand({ id: 'c' })];
    const search = vi.fn().mockResolvedValueOnce(an('h5e5', 50)).mockResolvedValueOnce(an('h5f7', 400));
    const seen: number[] = [];
    const r = await nextThreat(list, 0, search, undefined, (n) => seen.push(n));
    expect(r.threat?.id).toBe('b');
    expect(r.next).toBe(2);
    expect(search).toHaveBeenCalledTimes(2);
    expect(seen).toEqual([1, 2]);
    expect(await nextThreat(list, 2, vi.fn().mockResolvedValue(an('h5e5', 0)))).toEqual({ next: 3 });
  });
  it('gives up after three engine failures in a row, and stops when aborted', async () => {
    const list = Array.from({ length: 5 }, (_, i) => cand({ id: String(i) }));
    await expect(nextThreat(list, 0, vi.fn().mockResolvedValue(undefined))).rejects.toThrow('engine');
    const ac = new AbortController();
    ac.abort();
    const search = vi.fn();
    expect(await nextThreat(list, 1, search, ac.signal)).toEqual({ next: 1 });
    expect(search).not.toHaveBeenCalled();
  });
});

describe('gradeThreat', () => {
  const t = threatOf(cand(), an('h5f7', 400))!;
  it('exact, another move as strong, or missed', async () => {
    const also = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false).mockResolvedValueOnce(undefined);
    expect(await gradeThreat(t, 'h5f7', also)).toBe('exact');
    expect(await gradeThreat(t, 'h5e5', also)).toBe('also');
    expect(also).toHaveBeenCalledWith(t.nullFen, 'h5e5', 'h5f7');
    expect(await gradeThreat(t, 'g1f3', also)).toBe('missed');
    expect(await gradeThreat(t, 'g1f3', also)).toBe('unknown'); // the engine could not say
    expect(await gradeThreat(t, undefined, also)).toBe('missed');
  });
});

describe('nullSearch and loadThreat', () => {
  beforeEach(async () => {
    await Promise.all([db.games, db.moves, db.settings, db.puzzleAttempts, db.evals].map((t) => t.clear()));
    analyseFen.mockReset();
  });

  it('keeps the search in the eval cache', async () => {
    analyseFen.mockResolvedValue(an('h5f7', 300));
    const fen = nullMoveFen(AFTER_QH5)!;
    expect(await nullSearch(fen)).toEqual(an('h5f7', 300));
    expect(await nullSearch(fen)).toEqual(an('h5f7', 300));
    expect(analyseFen).toHaveBeenCalledTimes(1);
    expect(analyseFen).toHaveBeenCalledWith(fen, THREAT_DEPTH);
    expect((await db.evals.get(fen))?.depth).toBe(THREAT_DEPTH);
    analyseFen.mockResolvedValue({ bestUci: null, score: {}, pv: [] });
    expect(await nullSearch(AFTER_QH5)).toBeUndefined();
    expect(await db.evals.get(AFTER_QH5)).toBeUndefined();
  });

  it('finds the threat with the disk full: the cache is only a cache', async () => {
    analyseFen.mockResolvedValue(an('h5f7', 300));
    const put = vi.spyOn(db.evals, 'put').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));
    expect(await nullSearch(nullMoveFen(AFTER_QH5)!)).toEqual(an('h5f7', 300));
    put.mockRestore();
  });

  it('skips held-back games, speeds out of stats and threats found in the last 30 days', async () => {
    const now = 100 * 864e5;
    await db.games.bulkPut([game('g'), game('bullet', { speed: 'bullet' }) /* out of stats by default */,
      game('held', { importedAt: Date.now() + 1000 }), game('pending', { analysis: 'pending' })]);
    await db.moves.bulkPut([...g1(), ...['bullet', 'held', 'pending'].flatMap((id) => g1().map((m) => ({ ...m, gameId: id })))]);
    await setFlag('selfReview', true);
    await db.puzzleAttempts.bulkAdd([
      { puzzleId: 'g:2', mode: 'threat', solved: true, timeMs: 1, at: now - 864e5 },
      { puzzleId: 'g:4', mode: 'threat', solved: false, timeMs: 1, at: now - 864e5 },
      { puzzleId: 'g:4', mode: 'clock', solved: true, timeMs: 1, at: now - 864e5 },
    ]);
    const { list, attempts } = await loadThreat(now);
    expect(list.map((c) => c.id)).toEqual(['g:4']);
    expect(attempts).toHaveLength(2);
  });
});

describe('threatProgress', () => {
  it('compares the found rate of the last 7 days with before', () => {
    const now = 30 * 864e5;
    const a = (solved: boolean, daysAgo: number, mode: AttemptRow['mode'] = 'threat'): AttemptRow => ({ puzzleId: 'x', mode, solved, timeMs: 1, at: now - daysAgo * 864e5 });
    expect(threatProgress([a(true, 1), a(false, 2), a(true, 3), a(false, 10), a(true, 1, 'clock')], now))
      .toEqual({ recent: { n: 3, foundPct: 67 }, before: { n: 1, foundPct: 0 } });
    expect(threatProgress([], now)).toEqual({ recent: { n: 0, foundPct: 0 }, before: { n: 0, foundPct: 0 } });
  });
});
