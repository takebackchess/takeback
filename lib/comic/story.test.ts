import { Chess, type Square } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { sceneSvg, spotOf } from './scene';
import { badEnding, mistakeStrip, newEnding, sameEnding } from './story';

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
  it('points at the pawn an en passant takes, not at the empty square', () => {
    const [, look] = mistakeStrip({ fen: 'rq2k2r/pp2bpp1/4pn2/2Ppn3/N2N2p1/3B4/PPPB1P1P/R2Q2K1 w kq - 0 16', uci: 'f2f4', line: ['g4f3', 'a2a3', 'f3f2'] });
    expect(look).toMatchObject({ on: 'f4', beams: ['g4'], cap: { vars: { square: 'f4' } } });
    expect(look.say).toBeUndefined();
  });
  it('calls nothing free that is taken back, even from behind the piece that moved', () => {
    expect(said(mistakeStrip({ fen: 'r1qb1rk1/3b1ppp/p4n2/1p6/1n1N3B/PP3P1P/6P1/Qq2R1K1 b - - 0 21', uci: 'b1a1', line: ['e1a1'] }))[0]).toBe('a1 comic.say.take');
  });
  it('promises nothing from a square where the piece is won first', () => {
    const [, reply] = mistakeStrip({ fen: 'r4rk1/pp1b1ppp/3p1n2/2p5/2B1PN2/q4P2/P2NQ1PP/R4R1K w - - 0 17', uci: 'h1g1', line: ['b7b5'] });
    expect(reply.on).toBe('b5');
    expect(reply.say).toBeUndefined();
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

it('a wrong try has the same ending only when the same piece mates there, or takes the same piece there', () => {
  const old = mistakeStrip({ fen: SCHOLAR, uci: 'g8f6', line: ['h5f7'] }).at(-1)!;
  expect(sameEnding(badEnding(SCHOLAR, 'a7a6', ['h5f7'])!, old)).toBe(true);
  expect(sameEnding({ ...old, fen: old.fen.replace('Q', 'B') }, old)).toBe(false); // another piece mates
  expect(sameEnding(newEnding(SCHOLAR, 'g7g6')!, old)).toBe(false);
  const loss = { ...old, bang: 'loss' as const };
  expect(sameEnding(loss, loss)).toBe(true);
  expect(sameEnding({ ...loss, fen: loss.fen.replace('K1NR', 'K2R') }, loss)).toBe(false); // something else was lost
});
it('a wrong try whose reply attacks two pieces at once shows that reply', () => {
  const p = badEnding('r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4', 'f3e5', ['d8g5']);
  expect(p?.say).toMatchObject({ key: 'comic.say.fork', who: 'g5' });
  expect(p?.tone).toBe('red');
});

it('over many positions, no bubble claims what the board does not show', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n; // the same positions every run
  const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 99 };
  const heard: Record<string, number> = {};
  const check = (p: ReturnType<typeof newEnding>, best: boolean) => {
    if (!p?.say) return;
    const { key, who, vars } = p.say, c = new Chess(p.fen), id = `${key} by ${who} in ${p.fen}`, me = c.get(who as Square);
    heard[key] = (heard[key] ?? 0) + 1;
    expect(me, id).toBeTruthy();
    if (['comic.say.after', 'comic.say.fork', 'comic.say.shoo'].includes(key)) {
      // no one it could be taken by without loss
      for (const m of c.moves({ verbose: true }).filter((x) => x.to === who)) { expect(V[m.piece], id).toBeGreaterThan(V[me!.type]); expect(c.attackers(who as Square, me!.color).length, id).toBeGreaterThan(0); }
      for (const s of key === 'comic.say.shoo' ? [c.findPiece({ type: 'q', color: c.turn() })[0]] : Object.values(vars!)) {
        expect(c.get(s as Square)?.color, id).toBe(c.turn());
        expect(c.attackers(s as Square, me!.color), id).toContain(who);
      }
    }
    if (key === 'comic.say.check') expect(c.inCheck(), id).toBe(true);
    if (key === 'comic.say.cover') expect(c.get(vars!.square as Square)?.color, id).toBe(me!.color);
    if (best && c.inCheck() && !c.isCheckmate()) expect(key, id).toMatch(/say\.(check|got\d|home)$/);
  };
  for (let g = 0; g < 6; g++) {
    const c = new Chess();
    for (let i = 0; i < 60 && !c.isGameOver(); i++) {
      const fen = c.fen(), all = c.moves({ verbose: true }), a = all[rnd(all.length)];
      c.move(a);
      const replies = c.moves({ verbose: true }), b = replies.length ? replies[rnd(replies.length)] : undefined;
      check(newEnding(fen, a.lan, 'e5'), true);
      if (b) {
        const panel = mistakeStrip({ fen, uci: a.lan, line: [b.lan] })[1];
        check(panel, false);
        if (b.captured && panel?.fen === b.after && !new Chess(b.after).isCheckmate()) expect(panel.say?.key, `${a.san} ${b.san} in ${fen}`).toBe('comic.say.take');
      }
    }
  }
  for (const k of ['after', 'fork', 'shoo', 'check', 'take', 'cover']) expect(heard[`comic.say.${k}`], k).toBeGreaterThan(0);
}, 60_000);

it('a panel from a restored backup cannot put markup into the page', () => {
  const bad = '0)"/><img src=x onerror=alert(1)>' as never, svg = sceneSvg({ fen: `8/8/8/8/8/8/8/${bad} w`, me: bad, on: bad, tone: bad, tilt: bad, dx: bad, dy: bad, span: bad, aims: [[bad, bad]], ghost: bad }, 'x', (t) => [`var(--t-${t}-l)`, `var(--t-${t}-d)`]);
  expect(svg).not.toMatch(/<img|onerror/);
});
