import { describe, expect, it } from 'vitest';
import { BUCKETS, SIGNS, bucket, calibration, countPositions, evalText, grade, pickPositions, rangeOf, truthFor } from './judge';
import type { AttemptRow, GameRow, MoveRow } from '@/lib/types';

// your win % for an eval in centipawns (lib/analysis/classify.ts winPct)
const w = (cp: number) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);

describe('bucket and grade', () => {
  it('W17: cuts on the eval in pawns, with the usual signs', () => {
    const cps = [500, 181, 180, 100, 80, 79, 50, 30, 29, 0, -29, -30, -79, -80, -180, -181, -500];
    expect(cps.map((cp) => bucket(w(cp)))).toEqual([0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6]);
    expect(bucket(w(100))).toBe(1); // +1.0 (59%) is ±, no longer "equal"
    expect([bucket(100), bucket(0)]).toEqual([0, 6]); // mate either way
    expect(SIGNS[bucket(w(60))]).toBe('⩲');
  });
  it('shows each bucket\'s range and the eval', () => {
    expect(Array.from({ length: BUCKETS }, (_, b) => rangeOf(b))).toEqual(['> +1.8', '+0.8…+1.8', '+0.3…+0.8', '−0.3…+0.3', '−0.8…−0.3', '−1.8…−0.8', '< −1.8']);
    expect([evalText(w(471)), evalText(w(-60)), evalText(50), evalText(100), evalText(0)]).toEqual(['+4.7', '−0.6', '0.0', '#', '−#']);
  });
  it('+4.7: "winning" is exact, "better" one off, "slightly better" further off', () => {
    expect(grade(0, w(471))).toBe('exact');
    expect(grade(1, w(471))).toBe('close');
    expect(grade(2, w(471))).toBe('off');
  });
  it('counts the neighbouring bucket as exact within 0.15 pawns of the line between them', () => {
    expect(grade(1, w(190))).toBe('exact'); // +1.9 called ±
    expect(grade(0, w(170))).toBe('exact'); // +1.7 called +−
    expect(grade(0, w(164))).toBe('close');
    expect(grade(1, w(196))).toBe('close');
    expect(grade(4, w(-20))).toBe('exact'); // −0.2 called ⩱
    expect(grade(5, w(-20))).toBe('off'); // two buckets away, however near a line
    expect(truthFor(1, w(190))).toBe(1);
    expect(truthFor(2, w(190))).toBe(0);
  });
});

describe('calibration', () => {
  const a = (judged: number, truth: number, at: number, mode: AttemptRow['mode'] = 'judge'): AttemptRow =>
    ({ puzzleId: `p${at}`, mode, solved: judged === truth, timeMs: 0, at, judged, truth, signs: true });
  it('is empty with no answers', () => {
    expect(calibration([])).toEqual({ n: 0, exact: 0, within: 0, higher: 0, lower: 0 });
  });
  it('scores judge answers only', () => {
    const c = calibration([a(0, 0, 1), a(1, 2, 2), a(4, 1, 3), a(2, 3, 4), a(0, 4, 5, 'rated')]);
    expect(c).toEqual({ n: 4, exact: 25, within: 75, higher: 50, lower: 25 });
  });
  it('leaves out answers on the old five win % buckets', () => {
    expect(calibration([{ ...a(0, 0, 1), signs: undefined }, a(1, 0, 2)])).toMatchObject({ n: 1, exact: 0 });
  });
  it('looks at the last 50 answers', () => {
    const old = Array.from({ length: 10 }, (_, i) => a(4, 0, i));
    const recent = Array.from({ length: 50 }, (_, i) => a(0, 0, 100 + i));
    expect(calibration([...recent, ...old]).exact).toBe(100);
  });
});

describe('pickPositions', () => {
  const game = { id: 'g', userColor: 'white', critical: [{ id: 'g:20' }] } as unknown as GameRow;
  const quiet = 'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
  const check = 'rnbqk1nr/pppp1ppp/8/4p3/1b1PP3/8/PPP2PPP/RNBQKBNR w KQkq - 1 3';
  const black = quiet.replace(' w ', ' b ');
  const mv = (ply: number, fen: string, winBefore?: number): MoveRow => ({ gameId: 'g', ply, fen, san: 'a3', uci: 'a2a3', winBefore, bestUci: 'e1g1' });
  const moves = [mv(20, quiet, 55), mv(22, quiet, 70), mv(24, check, 50), mv(25, black, 40), mv(26, quiet), mv(4, quiet, 50), mv(28, quiet, 30)];

  it('keeps your own quiet positions with a win %, past the opening, not judged recently', () => {
    const got = pickPositions([game], moves, new Set(['g:28']));
    expect(got.map((p) => p.id).sort()).toEqual(['g:20', 'g:22']);
    expect(got.find((p) => p.id === 'g:20')).toMatchObject({ critical: true, win: 55, side: 'white', bestUci: 'e1g1' });
  });
  it('counts what it could draw, by the same rules, up to the cap', () => {
    expect(countPositions([game], moves, new Set(['g:28']))).toBe(2);
    expect(countPositions([game], moves, new Set())).toBe(3);
    expect(countPositions([game], moves, new Set(), 1)).toBe(1);
  });
  it('puts critical moments in first when the list is short', () => {
    expect(pickPositions([game], moves, new Set(), 1).map((p) => p.id)).toEqual(['g:20']);
  });
  it('takes about n/7 from each bucket, filling short ones from the others', () => {
    // 100 equal positions, 3 of each other bucket but winning, which has 1
    const wins = [...Array(100).fill(50), w(500), ...[120, 50, -50, -120, -500].flatMap((cp) => Array(3).fill(w(cp)))];
    const many = wins.map((x, i) => mv(12 + 2 * i, quiet, x));
    const got = pickPositions([game], many, new Set(), 20);
    const per = Array.from({ length: BUCKETS }, (_, b) => got.filter((p) => bucket(p.win) === b).length);
    expect(got).toHaveLength(20);
    expect(per).toEqual([1, 3, 3, 4, 3, 3, 3]);
  });
});
