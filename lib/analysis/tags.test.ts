import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { POSITIONAL, TAGS, TAG_DRILL, TAG_LABEL, TAG_TEXT, TAG_THEMES, concreteSan, detectTags, noPattern, parseInitialMs, timePeriods, type TagCtx } from './tags';

const base = (o: Partial<TagCtx>): TagCtx => ({
  fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 20',
  played: 'e1e2',
  bestPv: [],
  replyPv: [],
  winBefore: 70,
  winAfter: 30,
  cls: 'blunder',
  ...o,
});
// Throws if any move is illegal, so the fixtures are proven playable.
const legal = (fen: string, ...ucis: string[]) => {
  const c = new Chess(fen);
  for (const u of ucis) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
};

const FORK = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 20';
const DISC = 'k6r/8/8/8/3N4/8/1B6/4K3 w - - 0 20';
const PIN = '4k3/8/2n5/8/B7/8/8/4K3 w - - 0 20';
const SKEWER = '4k3/6r1/8/8/3q4/8/8/2B1K3 w - - 0 20';
const QUIET = 'r3k3/8/8/8/8/2N5/8/4K3 w - - 0 20';
const BACK = '6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 20';
const CAP = '4k3/8/8/3n4/8/8/3R4/4K3 w - - 0 20';
const HUNG = '4k3/8/8/3q4/8/8/3N4/4K3 w - - 0 20';
const HUNG_B = '4k3/3n4/8/8/3Q4/8/8/4K3 b - - 0 20';

const motif = (fen: string, best: string, bestPv: string[], tag: string, extra: Partial<TagCtx> = {}) => {
  legal(fen, ...bestPv);
  const r = detectTags(base({ fen, best, bestPv, ...extra }));
  expect(r.available).toContain(tag);
  expect(r.missed).toContain(tag);
  expect(detectTags(base({ fen, best, bestPv, ...extra, played: best })).missed).not.toContain(tag);
};

describe('detectTags motifs', () => {
  it('fork', () => motif(FORK, 'd5c7', ['d5c7', 'e8d7', 'c7a8'], 'missed_fork'));
  it('pin', () => motif(PIN, 'a4b5', ['a4b5', 'e8d8', 'b5c6'], 'missed_pin'));
  it('skewer', () => motif(SKEWER, 'c1b2', ['c1b2', 'd4a4', 'b2g7'], 'missed_skewer'));
  it('discovered', () => motif(DISC, 'd4e2', ['d4e2', 'a8b8', 'b2h8'], 'missed_discovered'));
  it('quiet move', () => motif(QUIET, 'c3b5', ['c3b5', 'e8d8', 'b5c7', 'd8c8', 'c7a8'], 'quiet_move_missed'));
  it('capture, with TAGGED gate', () => {
    motif(CAP, 'd2d5', ['d2d5'], 'missed_capture', { played: 'e1f1', cls: 'mistake' });
    const r = detectTags(base({ fen: CAP, best: 'd2d5', bestPv: ['d2d5'], played: 'e1f1', cls: 'inaccuracy' }));
    expect(r.available).toContain('missed_capture');
    expect(r.missed).toEqual([]);
  });
  it('a loose piece taken with another man is not one left untaken (257)', () => {
    const r = detectTags(base({ fen: '4k3/8/8/3n4/8/1B6/3R4/4K3 w - - 0 20', best: 'd2d5', bestPv: ['d2d5'], played: 'b3d5', cls: 'mistake' }));
    expect([r.available.includes('missed_capture'), r.missed.includes('missed_capture')]).toEqual([true, false]);
  });
  it('taking a knight is no discovered attack because it opens a line to a guarded pawn (255)', () => {
    const r = detectTags(base({ fen: 'r2q1rk1/pppb1ppp/2n1pn2/3pP3/5B2/2PBP3/PP3PPP/RN1QK2R w KQ - 0 9', best: 'e5f6', bestPv: ['e5f6', 'd8f6'], played: 'e1g1', cls: 'blunder' }));
    expect(r.available).not.toContain('missed_discovered');
  });
  it('no best move means no motif tags', () => {
    expect(detectTags(base({ fen: FORK, bestPv: ['d5c7', 'e8d7', 'c7a8'] })).available).not.toContain('missed_fork');
  });
});

describe('detectTags mate', () => {
  it('missed_mate uses white POV for both colours', () => {
    const run = (fen: string, mate: number, scoreAfter = { cp: 0 } as TagCtx['scoreAfter']) =>
      detectTags(base({ fen, scoreBefore: { mate }, scoreAfter }));
    const BLACK = '6k1/8/8/8/8/8/5PPP/r3K3 b - - 0 20';
    expect(run(BACK, 1).missed).toContain('missed_mate');
    expect(run(BLACK, -1).missed).toContain('missed_mate');
    expect(run(BACK, -1).available).not.toContain('missed_mate');
    const kept = run(BACK, 2, { mate: 1 });
    expect(kept.available).toContain('missed_mate');
    expect(kept.missed).not.toContain('missed_mate');
  });
  it('back_rank from the best line', () => {
    legal(BACK, 'a1a8');
    expect(detectTags(base({ fen: BACK, best: 'a1a8', bestPv: ['a1a8'] })).missed).toContain('back_rank');
  });
  it('back_rank best-line half needs a valid best and played !== best', () => {
    const noBest = detectTags(base({ fen: BACK, bestPv: ['a1a8'] }));
    expect(noBest.available).not.toContain('back_rank');
    const same = detectTags(base({ fen: BACK, best: 'a1a8', bestPv: ['a1a8'], played: 'a1a8' }));
    expect(same.available).toContain('back_rank');
    expect(same.missed).not.toContain('back_rank');
  });
  it('no back_rank for a mate that does not come along the rank', () => {
    const fen = 'rq3rk1/ppp1R3/7p/3b1p2/3N4/5P2/PP5P/R2Q3K w - - 0 24', pv = ['d1g1', 'g8h8', 'g1g7']; // Qg7#: the king stands on its first rank, the queen does not
    legal(fen, ...pv);
    expect(detectTags(base({ fen, best: 'd1g1', bestPv: pv })).available).not.toContain('back_rank');
  });
  it('back_rank when the reply mates the mover on its first rank', () => {
    const fen = '1r4k1/8/8/8/8/8/5PPP/6K1 w - - 0 20';
    legal(fen, 'g1h1', 'b8b1');
    const r = detectTags(base({ fen, played: 'g1h1', replyPv: ['b8b1'] }));
    expect(r.missed).toEqual(expect.arrayContaining(['back_rank', 'allowed_tactic']));
    expect(r.missed).not.toContain('hung_piece');
  });
});

describe('hung_piece and allowed_tactic', () => {
  it('white mover', () => {
    legal(HUNG, 'd2e4', 'd5e4');
    const r = detectTags(base({ fen: HUNG, played: 'd2e4', replyPv: ['d5e4'] }));
    expect(r.missed).toEqual(expect.arrayContaining(['hung_piece', 'allowed_tactic']));
  });
  it('black mover (mirror)', () => {
    legal(HUNG_B, 'd7e5', 'd4e5');
    const r = detectTags(base({ fen: HUNG_B, played: 'd7e5', replyPv: ['d4e5'] }));
    expect(r.missed).toEqual(expect.arrayContaining(['hung_piece', 'allowed_tactic']));
  });
  it('even trade (Bxc6 dxc6) is neither hung nor an allowed tactic', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4';
    legal(fen, 'b5c6', 'd7c6');
    const r = detectTags(base({ fen, played: 'b5c6', replyPv: ['d7c6'], cls: 'mistake' }));
    expect(r.missed).not.toContain('hung_piece');
    expect(r.missed).not.toContain('allowed_tactic');
  });
  it('no line: available, not missed; inaccuracy: not missed', () => {
    const r = detectTags(base({ fen: HUNG, played: 'd2e4', replyPv: [] }));
    expect(r.available).toEqual(expect.arrayContaining(['hung_piece', 'allowed_tactic']));
    expect(r.missed).toEqual(['endgame_technique']); // situational only
    const i = detectTags(base({ fen: HUNG, played: 'd2e4', replyPv: ['d5e4'], cls: 'inaccuracy' }));
    expect(i.missed).toEqual([]);
  });
});

describe('situational tags', () => {
  it('parseInitialMs', () => {
    expect(parseInitialMs('180+2')).toBe(180000);
    expect(parseInitialMs('180+0')).toBe(180000);
    expect(parseInitialMs('600')).toBe(600000);
    expect(parseInitialMs('1/259200')).toBeUndefined();
    expect(parseInitialMs('-')).toBeUndefined();
    expect(parseInitialMs(undefined)).toBeUndefined();
    // FIDE: the first period's time
    expect(parseInitialMs('40/5400+30:1800+30')).toBe(5_400_000);
    expect(parseInitialMs('40/7200:20/3600:900+30')).toBe(7_200_000);
    expect(parseInitialMs('5400:40/1800')).toBeUndefined(); // only the last period may run to the end
  });
  it('timePeriods', () => {
    expect(timePeriods('40/5400+30:1800+30')).toEqual([{ moves: 40, ms: 5_400_000, incMs: 30_000 }, { ms: 1_800_000, incMs: 30_000 }]);
    expect(timePeriods('180+2')).toEqual([{ ms: 180_000, incMs: 2000 }]);
    expect(timePeriods('?')).toBeUndefined();
  });
  it('time trouble', () => {
    const t = (o: Partial<TagCtx>) => detectTags(base(o)).available.includes('time_trouble');
    expect(t({ initialMs: 180000, clockBeforeMs: 17000 })).toBe(true);
    expect(t({ initialMs: 180000, clockBeforeMs: 19000 })).toBe(false);
    expect(t({ clockBeforeMs: 1000 })).toBe(false);
    // 3+2: 18s + 2x2s
    expect(t({ initialMs: 180000, incrementMs: 2000, clockBeforeMs: 21000 })).toBe(true);
    expect(t({ initialMs: 180000, incrementMs: 2000, clockBeforeMs: 23000 })).toBe(false);
  });
  it('win% ranges', () => {
    const a = (winBefore: number) => detectTags(base({ winBefore })).available;
    expect(a(85)).toContain('conversion');
    expect(a(84.9)).not.toContain('conversion');
    expect(a(5)).toContain('defence');
    expect(a(35)).toContain('defence');
    expect(a(4)).not.toContain('defence');
    expect(a(50)).not.toContain('defence'); // an equal position is not defence
  });
  it('conversion is missed only when the position leaves winning', () => {
    const m = (o: Partial<TagCtx>) => detectTags(base({ winBefore: 95, cls: 'inaccuracy', errors: new Set(['inaccuracy', 'mistake', 'blunder', 'missedWin']), ...o }));
    expect(m({ winAfter: 81 }).missed).not.toContain('conversion'); // +8 to +4: a safe simplification, still winning
    expect(m({ winAfter: 81 }).available).toContain('conversion');
    expect(m({ winAfter: 70 }).missed).toContain('conversion');
    expect(m({ winAfter: 80, cls: 'missedWin' }).missed).toContain('conversion');
  });
  it('phase tags', () => {
    expect(detectTags(base({ fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 5' })).missed).toContain('opening_error');
    expect(detectTags(base({})).missed).toContain('endgame_technique');
  });
  it('opening_error only when no tactical tag was missed', () => {
    const fen = '4k3/8/8/3q4/8/8/3N4/4K3 w - - 0 5';
    legal(fen, 'd2e4', 'd5e4');
    const r = detectTags(base({ fen, played: 'd2e4', replyPv: ['d5e4'] }));
    expect(r.missed).toContain('hung_piece');
    expect(r.missed).not.toContain('opening_error');
    expect(r.available).toContain('opening_error');
  });
  it('opening_error only when the missed move was no concrete tactic, whatever the move number', () => {
    // move 5, the best move takes a pawn: no motif tag fits, but it was a tactic, not an opening problem
    const fen = '4k3/8/8/3p4/8/8/3R4/4K3 w - - 0 5';
    legal(fen, 'd2d5');
    expect(detectTags(base({ fen, best: 'd2d5', bestPv: ['d2d5'] })).missed).not.toContain('opening_error');
    // a quiet best move that wins nothing: an opening error
    expect(detectTags(base({ fen, best: 'e1f2', bestPv: ['e1f2'] })).missed).toContain('opening_error');
    expect(concreteSan(fen, ['Rxd5'])).toBe(true);
    expect(concreteSan(fen, ['Kf2'])).toBe(false);
    expect(concreteSan(fen, ['Qh5'])).toBe(false); // an unplayable stored line is not evidence
    expect(concreteSan('not a fen', ['Rxd5'])).toBe(false); // a bad FEN (a restored backup) must not throw
  });
});

// Invented middlegames (move 20, 7+ pieces besides kings and pawns). White to move; a2a3 is a quiet move elsewhere.
const MID = (o: Partial<TagCtx>) => detectTags(base({ cls: 'mistake', winBefore: 50, winAfter: 35, played: 'a2a3', ...o }));
const BREAK = 'r4rk1/pp2bppp/2np4/8/2P5/2N5/PP2BPPP/R4RK1 w - - 0 20'; // c4-c5 hits d6
const TRADE = 'r4rk1/pp2bppp/2n5/8/3N4/2P5/PP2BPPP/R4RK1 w - - 0 20'; // Nd4xc6 bxc6, or ...Nxd4 cxd4
const E4 = 'r4rk1/pp2bppp/2np4/8/4P3/2N5/PP2BPPP/R4RK1 w - - 0 20'; // ...d6-d5 hits e4
const OPEN = 'r4rk1/pp2bppp/2n5/8/4P3/2N5/PP2BPPP/R4RK1 w - - 0 20'; // the d-file is open
const HOLE = 'r4rk1/pp2bppp/2n5/4p3/8/1N6/PP2BPPP/R4RK1 w - - 0 20'; // d4: guarded by e5, no white c- or e-pawn
const BISHOP = 'r4rk1/pp2bppp/2n5/8/8/8/PP3PPP/R3BRK1 w - - 0 20'; // Be1 has 4 moves, 8 from c3

describe('positional tags', () => {
  it('pawn_break: the best move was a break', () => {
    legal(BREAK, 'c4c5'); legal(BREAK, 'a2a3');
    const r = MID({ fen: BREAK, best: 'c4c5', bestPv: ['c4c5'] });
    expect(r.missed).toEqual(['pawn_break']);
    expect(MID({ fen: BREAK, best: 'c4c5', bestPv: ['c4c5'], cls: 'good' }).available).toContain('pawn_break');
    expect(MID({ fen: BREAK, best: 'c4c5', bestPv: ['c4c5'], cls: 'good' }).missed).toEqual([]);
    expect(MID({ fen: BREAK, best: 'c4c5', bestPv: ['c4c5'], played: 'c4c5' }).missed).toEqual([]);
  });
  it('pawn_break: a premature break', () => {
    expect(MID({ fen: BREAK, best: 'a2a3', bestPv: ['a2a3'], played: 'c4c5' }).missed).toEqual(['pawn_break']);
    // not in the opening or with an engine line that wins material
    expect(MID({ fen: BREAK.replace(' 20', ' 8'), best: 'a2a3', bestPv: ['a2a3'], played: 'c4c5' }).missed).not.toContain('pawn_break');
  });
  it('wrong_trade: trading, allowing a trade, or skipping the best trade', () => {
    legal(TRADE, 'd4c6', 'b7c6'); legal(TRADE, 'a2a3', 'c6d4', 'c3d4');
    expect(MID({ fen: TRADE, played: 'd4c6', replyPv: ['b7c6'], best: 'h2h3', bestPv: ['h2h3', 'a7a6'] }).missed).toEqual(['wrong_trade']);
    expect(MID({ fen: TRADE, replyPv: ['c6d4', 'c3d4'], best: 'h2h3', bestPv: ['h2h3', 'a7a6'] }).missed).toEqual(['wrong_trade']);
    expect(MID({ fen: TRADE, best: 'd4c6', bestPv: ['d4c6', 'b7c6'] }).missed).toEqual(['wrong_trade']);
    // the best move allows the same trade: not what the played move changed
    expect(MID({ fen: TRADE, replyPv: ['c6d4', 'c3d4'], best: 'h2h3', bestPv: ['h2h3', 'c6d4'] }).missed).not.toContain('wrong_trade');
    // no recapture on that square: no trade
    expect(MID({ fen: TRADE, played: 'd4c6', replyPv: ['a7a6'], best: 'h2h3', bestPv: ['h2h3', 'a7a6'] }).missed).not.toContain('wrong_trade');
  });
  it('allowed_counterplay: a break or an outpost that the best move, played with the same reply, stopped', () => {
    legal(E4, 'a2a3', 'd6d5'); legal(E4, 'c3d5', 'a7a6'); legal(HOLE, 'a2a3', 'c6d4'); legal(HOLE, 'b3d4', 'a7a6');
    // Nd5 blocks the d-pawn, Nd4 takes the square: after them ...d5 / ...Nd4 is illegal or a capture
    expect(MID({ fen: E4, replyPv: ['d6d5'], best: 'c3d5', bestPv: ['c3d5', 'a7a6'] }).missed).toEqual(['allowed_counterplay']);
    expect(MID({ fen: HOLE, replyPv: ['c6d4'], best: 'b3d4', bestPv: ['b3d4', 'a7a6'] }).missed).toEqual(['allowed_counterplay']);
    // the same reply after the best move is still a break, an open file, an outpost: the played move didn't allow it
    const quiet = { best: 'h2h3', bestPv: ['h2h3', 'a7a6'] };
    legal(OPEN, 'a2a3', 'a8d8');
    expect(MID({ fen: E4, replyPv: ['d6d5'], ...quiet }).missed).toEqual([]);
    expect(MID({ fen: OPEN, replyPv: ['a8d8'], ...quiet }).missed).toEqual([]);
    expect(MID({ fen: HOLE, replyPv: ['c6d4'], ...quiet }).missed).toEqual([]);
    expect(MID({ fen: E4, replyPv: ['d6d5'], ...quiet, cls: 'good' }).available).toContain('allowed_counterplay');
    expect(MID({ fen: E4, replyPv: ['d6d5'], best: 'c3d5', bestPv: ['c3d5', 'd6d5'] }).missed).toEqual([]); // the engine's answer anyway
    // a best line of one move (rebuilt by the re-tag): the reply is still played after the best move
    expect(MID({ fen: E4, replyPv: ['d6d5'], best: 'c3d5', bestPv: ['c3d5'] }).missed).toEqual(['allowed_counterplay']);
    expect(MID({ fen: TRADE, replyPv: ['c6d4', 'c3d4'], best: 'h2h3', bestPv: ['h2h3'] }).missed).toEqual([]); // no answer to compare a trade with
    expect(MID({ fen: E4, replyPv: ['g8h8'], ...quiet }).missed).toEqual([]); // a quiet king move is no counterplay
    expect(MID({ fen: E4, replyPv: ['d6d5'], best: 'c3d5', bestPv: ['c3d5', 'a7a6'], cls: 'inaccuracy' }).missed).toEqual([]); // not an error at club level
  });
  it('allowed_counterplay: routine development is not counterplay, nor a chance', () => {
    const DEV = 'rn3rk1/pp2bppp/3p4/8/4P3/2N5/PP2BPPP/R4RK1 w - - 0 20'; // ...Nb8-c6 develops: 2 squares to 6
    legal(DEV, 'a2a3', 'b8c6'); legal(DEV, 'c3d5', 'a7a6');
    const r = MID({ fen: DEV, replyPv: ['b8c6'], best: 'c3d5', bestPv: ['c3d5', 'a7a6'] });
    expect(r.missed).not.toContain('allowed_counterplay');
    expect(r.available).not.toContain('allowed_counterplay');
    expect(MID({ fen: DEV, best: 'h2h3', bestPv: ['h2h3', 'a7a6'], cls: 'good' }).available).not.toContain('allowed_counterplay'); // not every move
  });
  it('one error misses at most one positional tag, by POSITIONAL order', () => {
    expect(POSITIONAL).toEqual(['wrong_trade', 'pawn_break', 'passive_piece', 'allowed_counterplay']);
    // c4-c5 was the break, and ...d6-d5 (hitting c4) is counterplay that c5 stops: both signals, one miss
    legal(BREAK, 'c4c5', 'a7a6'); legal(BREAK, 'a2a3', 'd6d5');
    const r = MID({ fen: BREAK, replyPv: ['d6d5'], best: 'c4c5', bestPv: ['c4c5', 'a7a6'] });
    expect(r.missed).toEqual(['pawn_break']);
    expect(r.available).toEqual(expect.arrayContaining(['pawn_break', 'allowed_counterplay'])); // chances stay per tag
  });
  it('a pawn-sized tactic is no positional error', () => {
    // the best line c5 then cxd6 wins the d-pawn: a tactic, so no pawn_break (the old two-pawn gate let it through)
    legal(BREAK, 'c4c5', 'g8h8', 'c5d6', 'e7f6');
    const r = MID({ fen: BREAK, best: 'c4c5', bestPv: ['c4c5', 'g8h8', 'c5d6', 'e7f6'] });
    expect(r.missed.filter((t) => (POSITIONAL as readonly string[]).includes(t))).toEqual([]);
    expect(r.available).not.toContain('pawn_break');
    // the premature c5 just drops the pawn to ...dxc5: not a positional error either
    legal(BREAK, 'c4c5', 'd6c5', 'h2h3');
    expect(MID({ fen: BREAK, best: 'a2a3', bestPv: ['a2a3'], played: 'c4c5', replyPv: ['d6c5', 'h2h3'] }).missed).not.toContain('pawn_break');
  });
  it('passive_piece: the best move frees a piece, the played one does not', () => {
    legal(BISHOP, 'e1c3'); legal(BISHOP, 'a1d1');
    const best = { best: 'e1c3', bestPv: ['e1c3'] };
    expect(MID({ fen: BISHOP, ...best }).missed).toEqual(['passive_piece']);
    expect(MID({ fen: BISHOP, ...best, played: 'a1d1' }).missed).toEqual([]); // the played move frees a piece too
    expect(MID({ fen: BISHOP, ...best, played: 'e1d2' }).missed).toEqual([]); // the same piece, a different square
    expect(MID({ fen: BISHOP, ...best, cls: 'good' }).available).toContain('passive_piece');
  });
  it('no positional tag over a tactic', () => {
    // the reply wins the knight: allowed_tactic, not counterplay
    const loose = TRADE.replace('2P5', '8');
    legal(loose, 'a2a3', 'c6d4');
    const r = MID({ fen: loose, replyPv: ['c6d4'], best: 'h2h3', bestPv: ['h2h3', 'a7a6'] });
    expect(r.missed).toContain('allowed_tactic');
    expect(r.missed.filter((t) => ['wrong_trade', 'pawn_break', 'allowed_counterplay', 'passive_piece'].includes(t))).toEqual([]);
  });
  it('noPattern: only situational tags, or none', () => {
    expect(noPattern([])).toBe(true);
    expect(noPattern(['defence', 'time_trouble'])).toBe(true);
    expect(noPattern(['defence', 'pawn_break'])).toBe(false);
    expect(noPattern(['hung_piece'])).toBe(false);
  });
});

describe('maps', () => {
  it('positional tags train in the positional exercises', () => {
    for (const t of ['wrong_trade', 'pawn_break', 'allowed_counterplay', 'passive_piece'] as const) expect(TAG_DRILL[t]).toBe('positional');
  });
  it('cover every tag', () => {
    expect(TAG_THEMES.missed_fork).toEqual(['fork']);
    for (const t of TAGS) {
      expect(TAG_LABEL[t]).toBeTruthy();
      expect(TAG_TEXT[t]).toBeTruthy();
      expect(TAG_THEMES[t]).toBeDefined();
    }
  });
});
