import { describe, expect, it } from 'vitest';
import { attackMove, bestMove, deadDraw, hangs, judge, judgeReply, keeps, trivialWin, validStart, type Category, type Tb } from './rules';

describe('trivialWin', () => {
  it('a queen or rook against a bare king, or a queen up', () => {
    expect(trivialWin('8/8/8/8/8/2k5/8/K2Q4 b - - 0 1', 'w')).toBe(true);
    expect(trivialWin('8/8/8/8/8/2k5/8/K2R4 b - - 0 1', 'w')).toBe(true);
    expect(trivialWin('1K1k4/1Q6/8/8/8/8/r7/2R5 b - - 0 1', 'w')).toBe(true); // Q+R against R
    expect(trivialWin('8/8/8/8/8/2k5/8/KBB5 b - - 0 1', 'w')).toBe(false); // two bishops still have to mate
    expect(trivialWin('K7/1Q6/8/8/8/8/2kp4/8 b - - 0 1', 'w')).toBe(false); // the pawn is still there
    expect(trivialWin('8/8/8/8/8/2K5/8/k2q4 w - - 0 1', 'b')).toBe(true);
  });
});

describe('judge', () => {
  const won = '8/8/8/8/8/2k5/8/K2Q4 b - - 0 1';
  const kp = '8/8/8/4k3/8/4K3/4P3/8 b - - 0 1';
  it('a win goes on while the tablebase still calls it won, inside the limit', () => {
    expect(judge('win', 20, 'w', kp, 'playing', 'loss', 1)).toBe('play');
    expect(judge('win', 20, 'w', kp, 'playing', 'loss', 20)).toBe('failed'); // out of moves
  });
  it('a win fails on any other result or a draw by the rules', () => {
    expect(judge('win', 20, 'w', kp, 'playing', 'draw', 1)).toBe('failed');
    expect(judge('win', 20, 'w', kp, 'playing', 'cursed-win', 1)).toBe('failed');
    expect(judge('win', 20, 'w', kp, 'playing', 'maybe-loss', 1)).toBe('play'); // too close to call at the fifty-move boundary: benefit of the doubt
    expect(judge('win', 20, 'w', kp, 'draw', 'loss', 1)).toBe('failed'); // repetition: the tablebase can't see it
    expect(judge('win', 20, 'w', kp, 'stalemate', 'draw', 1)).toBe('failed');
  });
  it('a win succeeds on mate or a trivially won position', () => {
    expect(judge('win', 20, 'w', kp, 'checkmate', 'loss', 5)).toBe('won');
    expect(judge('win', 20, 'w', won, 'playing', 'loss', 5)).toBe('won');
    expect(judge('win', 5, 'w', won, 'playing', 'loss', 5)).toBe('won'); // on the last move counts
  });
  it('a draw fails only when they can win', () => {
    expect(judge('draw', 10, 'b', kp, 'playing', 'win', 1)).toBe('failed');
    expect(judge('draw', 10, 'b', kp, 'playing', 'maybe-win', 1)).toBe('failed');
    expect(judge('draw', 10, 'b', kp, 'playing', 'cursed-win', 1)).toBe('play'); // the fifty-move rule holds it
    expect(judge('draw', 10, 'b', kp, 'playing', 'draw', 1)).toBe('play');
  });
  it('a draw is held after the limit or when the game is drawn', () => {
    expect(judge('draw', 10, 'b', kp, 'playing', 'draw', 10)).toBe('held');
    expect(judge('draw', 10, 'b', kp, 'stalemate', 'draw', 3)).toBe('held');
    expect(judge('draw', 10, 'b', kp, 'draw', 'draw', 3)).toBe('held');
  });
  it('keeps matches judge', () => {
    expect(keeps('win', 'loss')).toBe(true);
    expect(keeps('win', 'blessed-loss')).toBe(false);
    expect(keeps('draw', 'blessed-loss')).toBe(true);
    expect(keeps('draw', 'syzygy-win')).toBe(false);
  });
});

describe('judgeReply', () => {
  it('a game the reply ends holds a draw and fails a win', () => {
    expect(judgeReply('win', 'playing')).toBe('play');
    expect(judgeReply('draw', 'playing')).toBe('play');
    expect(judgeReply('draw', 'draw')).toBe('held');
    expect(judgeReply('draw', 'stalemate')).toBe('held');
    expect(judgeReply('win', 'draw')).toBe('failed');
    expect(judgeReply('draw', 'checkmate')).toBe('failed');
  });
});

describe('bestMove and validStart', () => {
  it('takes the tablebase first move', () => {
    const tb: Tb = { category: 'loss', dtz: -3, dtm: null, checkmate: false, moves: [{ uci: 'e8d8', san: 'Kd8', category: 'win' }, { uci: 'e8f8', san: 'Kf8', category: 'win' }] };
    expect(bestMove(tb)?.san).toBe('Kd8');
    expect(bestMove({ ...tb, moves: [] })).toBeUndefined();
  });
  it('attacking a draw, plays the most testing drawing move: worst for you, then a pawn advance, then a check, then lowest DTZ', () => {
    const m = (san: string, category: Tb['moves'][number]['category'], zeroing = false, dtz: number | null = 0) => ({ uci: san, san, category, zeroing, dtz });
    const tb: Tb = { category: 'draw', dtz: 0, dtm: null, checkmate: false, moves: [m('Kd2', 'draw'), m('Rh8+', 'draw'), m('e6', 'draw', true), m('Kf2', 'win', true)] };
    expect(bestMove(tb, 'draw')?.san).toBe('e6'); // the push, not the losing capture nor the first drawing move
    expect(bestMove({ ...tb, moves: tb.moves.filter((x) => x.san !== 'e6') }, 'draw')?.san).toBe('Rh8+');
    expect(bestMove({ ...tb, moves: [m('Ka1', 'draw', false, null), m('Kb1', 'draw', false, -2)] }, 'draw')?.san).toBe('Kb1');
    expect(bestMove({ ...tb, moves: [m('Kf2', 'cursed-win'), m('Kd2', 'draw')] }, 'draw')?.san).toBe('Kd2');
  });
  it('defending your win, resists longest: DTM when the tablebase has it, else DTZ; winning, it wins fastest', () => {
    const m = (san: string, category: Category, dtm: number | null, dtz: number | null = null) => ({ uci: san, san, category, zeroing: false, dtz, dtm });
    const lost = (moves: Tb['moves']): Tb => ({ category: 'loss', dtz: -9, dtm: -19, checkmate: false, moves });
    // the tablebase's own first move need not be the longest mate (it ranks by DTZ): walking away from the pawn
    expect(bestMove(lost([m('Kf6', 'win', 11, 1), m('Ke7', 'win', 19, 1), m('Kd6', 'win', 15, 1)]), 'win')?.san).toBe('Ke7');
    expect(bestMove(lost([m('Kf6', 'win', null, 3), m('Ke7', 'win', null, 7), m('Kd6', 'win', null, 5)]), 'win')?.san).toBe('Ke7');
    // a drawing move, should you have let one in, comes first; a win for it, the fastest
    expect(bestMove(lost([m('Kf6', 'win', 11), m('Kd6', 'draw', null)]), 'win')?.san).toBe('Kd6');
    expect(bestMove(lost([m('Qa1', 'loss', -9, -9), m('Qb2+', 'loss', -3, -3), m('Qc3', 'loss', -5, -5)]), 'draw')?.san).toBe('Qb2+');
  });
  it('attacking a draw, keeps material and never ends the game when it can play on', () => {
    const m = (san: string, over: Partial<Tb['moves'][number]> = {}) => ({ uci: san, san, category: 'draw' as const, zeroing: false, dtz: 0, ...over });
    const draw = (moves: Tb['moves']): Tb => ({ category: 'draw', dtz: 0, dtm: null, checkmate: false, moves });
    // rook against knight: taking the knight next to its king (Kxd3 leaves bare kings) ends the test; a check doesn't
    expect(bestMove(draw([m('Rxd3', { zeroing: true }), m('Rd1+'), m('Kf2')]), 'draw')?.san).toBe('Rd1+');
    expect(bestMove(draw([m('Rxd3', { zeroing: true }), m('Kf2')]), 'draw')?.san).toBe('Kf2');
    // wrong bishop: the push that stalemates comes last, even though it's a pawn advance
    expect(bestMove(draw([m('a7', { zeroing: true, dead: true }), m('Kb6')]), 'draw')?.san).toBe('Kb6');
    expect(bestMove(draw([m('Bxa6', { zeroing: true, dead: true }), m('Kxa6', { zeroing: true })]), 'draw')?.san).toBe('Kxa6');
    // a category the app doesn't know ranks last, not first
    expect(bestMove(draw([m('Kb1', { category: 'odd' as Category }), m('Kb2')]), 'draw')?.san).toBe('Kb2');
  });
  it('rejects illegal, finished and crowded positions', () => {
    expect(validStart('8/8/8/8/8/8/8/8 w - - 0 1')).toBe(false);
    expect(validStart('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toBe(false); // stalemate
    expect(validStart('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1')).toBe(false);
    expect(validStart('k7/8/8/8/8/8/8/R6K w - - 0 1')).toBe(false); // the side not to move is in check
    expect(validStart('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')).toBe(true);
  });
});

describe('hangs', () => {
  it('a man the other side can take for free, or with a cheaper man', () => {
    const kp = '8/8/8/2k5/8/3P4/3K4/8 w - - 0 1'; // drawn: the pawn push d4+ throws it away
    expect(hangs(kp, 'd3d4')).toBe(true);
    expect(hangs(kp, 'd2e3')).toBe(false);
    expect(hangs(kp, 'd2c2')).toBe(false);
    expect(hangs('4k3/3r4/4K3/8/2B5/8/8/7R w - - 0 1', 'h1h7')).toBe(true);
    expect(hangs('4k3/3r4/4K3/8/2B5/8/8/7R w - - 0 1', 'c4b5')).toBe(false);
    expect(hangs('4k3/3r4/4K3/8/2B5/8/8/7R w - - 0 1', 'zz')).toBe(false); // not a move
  });
  it('attacking a draw, keeps the pawn rather than push it into a capture', () => {
    const m = (san: string, uci: string, zeroing = false) => ({ uci, san, category: 'draw' as const, zeroing, dtz: 0 });
    const tb: Tb = { fen: '8/8/8/2k5/8/3P4/3K4/8 w - - 0 1', category: 'draw', dtz: 0, dtm: null, checkmate: false,
      moves: [m('d4+', 'd3d4', true), m('Ke3', 'd2e3'), m('Kc2', 'd2c2')] };
    expect(bestMove(tb, 'draw')?.san).toBe('Ke3');
    expect(bestMove({ ...tb, fen: undefined }, 'draw')?.san).toBe('d4+'); // without the position it can't tell
  });
});

describe('deadDraw', () => {
  it('too little material, or a pawnless tablebase draw where the attacker has no more than you', () => {
    expect(deadDraw('8/8/3k4/8/8/3K4/8/8 w - - 0 1', 'b', 'draw')).toBe(true); // bare kings
    expect(deadDraw('3k4/7R/r7/4K3/8/8/8/8 w - - 0 1', 'b', 'draw')).toBe(true); // rook against rook
    expect(deadDraw('3k4/7R/r7/4K3/8/8/8/8 w - - 0 1', 'b', 'win')).toBe(false); // the tablebase still sees a win
    expect(deadDraw('3k4/7R/rn6/4K3/8/8/8/8 w - - 0 1', 'b', 'draw')).toBe(true); // their rook against your rook and knight
    expect(deadDraw('4k3/3r4/4K3/8/2B5/8/8/7R w - - 0 1', 'b', 'draw')).toBe(false); // rook and bishop against rook: still a test
    expect(deadDraw('3k4/7R/r2P4/4K3/8/8/8/8 w - - 0 1', 'b', 'draw')).toBe(false); // a pawn can still run
  });
  it('ends a draw drill as held', () => {
    expect(judge('draw', 15, 'b', '3k4/7R/r7/4K3/8/8/8/8 w - - 0 1', 'playing', 'draw', 7)).toBe('held');
  });
});

describe('attackMove', () => {
  const fen = '4k3/3r4/4K3/8/2B5/8/8/7R w - - 0 1'; // rook and bishop against rook, the attacker to move
  const m = (san: string, uci: string) => ({ uci, san, category: 'draw' as const, zeroing: false, dtz: 0 });
  const tb: Tb = { category: 'draw', dtz: 0, dtm: null, checkmate: false,
    moves: [m('Rh8+', 'h1h8'), m('Bb5', 'c4b5'), m('Rh7', 'h1h7'), m('Bb3', 'c4b3'), m('Rg1', 'h1g1')] };
  // the defender's drawing replies after each try: Rg1 leaves one, the rest leave three
  const replies = (f: string): Tb => {
    const rg1 = f.includes('/6R1 ');
    return { ...tb, moves: [m('Rd8', 'a1a1'), { ...m('Rd6+', 'a1a1'), category: rg1 ? 'win' : 'draw' }, { ...m('Kf8', 'a1a1'), category: rg1 ? 'win' : 'draw' }] };
  };
  it('asks about two quiet tries and the checks, one at a time, and plays the one leaving the fewest drawing replies', async () => {
    const asked: string[] = [];
    const ask = async (f: string) => { asked.push(f); return replies(f); };
    expect((await attackMove({ ...tb, moves: [m('Rh8+', 'h1h8'), m('Rg1', 'h1g1'), m('Bb5', 'c4b5')] }, fen, ask))?.san).toBe('Rg1');
    expect(asked).toHaveLength(3);
  });
  it('never asks about a try that leaves material hanging (Rh7 drops the rook to Rxh7)', async () => {
    const asked: string[] = [];
    const ask = async (f: string) => { asked.push(f); return { ...tb, moves: [m('Rd8', 'a1a1')] }; };
    expect((await attackMove({ ...tb, moves: [m('Rh7', 'h1h7'), m('Rh2', 'h1h2')] }, fen, ask))?.san).toBe('Rh2');
    expect(asked).toHaveLength(0);
  });
  it('defending your win, looks further too: on equal resistance, the try leaving you the fewest winning replies', async () => {
    const lost: Tb = { ...tb, category: 'loss', moves: [m('Ke8', 'a1a1'), m('Kd8', 'a1a1')].map((x) => ({ ...x, category: 'win' as const })) };
    const kp = '4k3/8/4K3/4P3/8/8/8/8 b - - 0 1';
    const ask = async (f: string): Promise<Tb> => ({ ...tb, moves: f.startsWith('3k4/') ? [{ ...m('Kd6', 'a1a1'), category: 'loss' }] : [{ ...m('Kd6', 'a1a1'), category: 'loss' }, { ...m('Kf6', 'a1a1'), category: 'loss' }] });
    expect((await attackMove({ ...lost, moves: [{ ...lost.moves[0], san: 'Kf8', uci: 'e8f8' }, { ...lost.moves[1], uci: 'e8d8' }] }, kp, ask, undefined, 'win'))?.san).toBe('Kd8');
  });
  it('a tie goes to the quiet move; any error falls back to the plain ranking', async () => {
    expect((await attackMove(tb, fen, async () => ({ ...tb, moves: [m('Rd8', 'a1a1')] })))?.san).toBe('Bb5');
    expect((await attackMove(tb, fen, async () => { throw new Error('offline'); }))?.san).toBe('Rh8+');
    expect(await attackMove({ ...tb, moves: [] }, fen, async () => tb)).toBeUndefined();
  });
  it('an aborted signal (the time budget, or leaving) stops asking and falls back to the plain ranking', async () => {
    const gone = new AbortController();
    gone.abort();
    let n = 0;
    expect((await attackMove(tb, fen, async () => { n++; return tb; }, gone.signal))?.san).toBe('Rh8+');
    expect(n).toBe(0);
    // aborted while a request is in flight: that request is cancelled with the signal it was given
    const late = new AbortController();
    const ask = (_: string, signal: AbortSignal) => new Promise<Tb>((_ok, fail) => signal.addEventListener('abort', () => fail(new Error('aborted'))));
    const pending = attackMove(tb, fen, ask, late.signal);
    late.abort();
    expect((await pending)?.san).toBe('Rh8+');
  });
  it('asks nothing when there is one try', async () => {
    let n = 0;
    expect((await attackMove({ ...tb, moves: [m('Rh8+', 'h1h8')] }, fen, async () => { n++; return tb; }))?.san).toBe('Rh8+');
    expect(n).toBe(0);
  });
});
