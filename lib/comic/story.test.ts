import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { sceneSvg, spotOf } from './scene';
import { badEnding, mistakeStrip, newEnding } from './story';

const SCHOLAR = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3';
const SHILLING = 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4';
const BACK = '3r2k1/pp3ppp/8/4p3/8/2P5/PP3PPP/4R1K1 w - - 0 1';
const said = (p: { say?: { key: string; who: string } }[]) => p.map((x) => x.say && `${x.say.who} ${x.say.key}`);

describe('mistakeStrip', () => {
  it('a mate on a square only the king guards', () => {
    const s = mistakeStrip({ fen: SCHOLAR, uci: 'g8f6', line: ['h5f7'], time: '2 seconds' });
    expect(said(s)).toEqual(['f6 comic.say.chase', 'f7 comic.say.onlyKing', 'e8 comic.say.guarded.b']);
    expect(s[1].beams?.sort()).toEqual(['c4', 'h5']);
    expect(s[2].bang).toBe('mate');
  });
  it('a pawn that was not free: the fork, then the smothered king', () => {
    const s = mistakeStrip({ fen: SHILLING, uci: 'f3e5', line: ['d8g5', 'e5f7', 'g5g2', 'h1f1', 'g2e4', 'c4e2', 'd4f3'] });
    expect(said(s)).toEqual(['e5 comic.say.free.p', 'g5 comic.say.fork', 'e1 comic.say.blocked']);
    expect(Object.values(s[1].say!.vars!).sort()).toEqual(['e5', 'g2']);
  });
  it('the back row', () => {
    expect(said(mistakeStrip({ fen: BACK, uci: 'e1e5', line: ['d8d1', 'e5e1', 'd1e1'] }))).toEqual(['e5 comic.say.free.p', 'd1 comic.say.check', 'g1 comic.say.backrow']);
  });
  it('says nothing it cannot show', () => {
    const quiet = mistakeStrip({ fen: new Chess().fen(), uci: 'a2a3', line: ['g8f6'] });
    expect(quiet).toHaveLength(2);
    expect(quiet[1].say).toBeUndefined();
    expect(mistakeStrip({ fen: new Chess().fen(), uci: 'e2e5', line: [] })).toEqual([]);
  });
});

it('the new ending says what the move does', () => {
  const key = (fen: string, u: string, w?: string) => newEnding(fen, u, w)?.say?.key;
  expect(key(SCHOLAR, 'g7g6', 'f7')).toBe('comic.say.shoo');
  expect(key(SCHOLAR, 'd8e7', 'f7')).toBe('comic.say.cover');
  expect(key(SCHOLAR, 'g8h6', 'f7')).toBe('comic.say.cover');
  expect(key(SHILLING, 'e1g1', 'g5')).toBe('comic.say.home');
  expect(key(BACK, 'h2h3', 'e1')).toBe('comic.say.air');
  expect(key(BACK, 'a2a3', 'e1')).toMatch(/^comic\.say\.not/);
});

it('a wrong try is drawn only when its reply shows why', () => {
  expect(badEnding(SCHOLAR, 'a7a6', ['h5f7'])?.bang).toBe('mate');
  expect(badEnding(new Chess().fen(), 'a2a3', ['g8f6'])).toBeUndefined();
});

it('whoever speaks is inside the panel, seen from either side', () => {
  for (const s of [...mistakeStrip({ fen: SCHOLAR, uci: 'g8f6', line: ['h5f7'] }), ...mistakeStrip({ fen: SHILLING, uci: 'f3e5', line: ['d8g5', 'e5f7', 'g5g2', 'h1f1', 'g2e4', 'c4e2', 'd4f3'] })]) {
    for (const v of spotOf(s, s.say!.who)) { expect(v).toBeGreaterThan(0.08); expect(v).toBeLessThan(0.92); }
    expect(sceneSvg(s, 'x')).toMatch(/^<svg[\s\S]*<\/svg>$/);
  }
});

it('a wrong try whose reply attacks two pieces at once shows that reply', () => {
  const p = badEnding('r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'f3e5', ['d8g5']);
  expect(p?.say).toMatchObject({ key: 'comic.say.fork', who: 'g5' });
  expect(p?.tone).toBe('red');
});
