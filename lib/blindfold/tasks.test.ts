import { describe, expect, it } from 'vitest';
import { Chess, type Square } from 'chess.js';
import { mulberry32 } from '@/lib/bot/levels';
import { nextAid, type AidState } from './aids';
import { LESSONS } from './lessons';
import { STAGES, type DrillSlug } from './stages';
import { chessOf, knightRoute, makeRound, MATES, mirror, OPENINGS, ROUND, SQUARES, squareColour, walk, xy, type Task } from './tasks';

const DRILLS = STAGES.map((s) => s.slug).filter((s): s is DrillSlug => !['puzzles', 'endings', 'games'].includes(s));
const rounds = (slug: DrillSlug, n = 40) => Array.from({ length: n }, (_, seed) => makeRound(slug, mulberry32(seed + 1)));
const all = (slug: DrillSlug, kind: Task['kind']) => rounds(slug).flat().filter((t) => t.kind.startsWith(kind));
// where a lone piece may go, by chess.js rather than by our own geometry
const reach = (t: Task, sq: string) => {
  const c = chessOf(t.pieces);
  const { color } = c.get(sq as Square)!;
  return SQUARES.filter((s) => s !== sq && c.attackers(s as Square, color).includes(sq as Square));
};

it.each(DRILLS)('%s: ten answerable questions, the same for the same seed', (slug) => {
  for (const round of rounds(slug)) {
    expect(round).toHaveLength(ROUND);
    for (const t of round) {
      expect(t.answers.length).toBeGreaterThan(0);
      if (t.options) {
        expect(new Set(t.options).size).toBe(t.options.length);
        expect(t.options.filter((o) => t.answers.includes(o))).toHaveLength(1);
      }
      for (const s of [...t.marks, ...t.lines.flat(), ...Object.keys(t.pieces)]) expect(SQUARES).toContain(s);
    }
  }
  expect(makeRound(slug, mulberry32(5))).toEqual(makeRound(slug, mulberry32(5)));
});

describe('the board', () => {
  it('colours', () => {
    expect(['a1', 'h1', 'e4', 'd4'].map(squareColour)).toEqual(['dark', 'light', 'light', 'dark']);
    for (const t of all('board', 'colour')) expect(t.answers).toEqual([new Chess().squareColor(t.vars.sq as Square)]);
  });
});

describe('lines', () => {
  it('a bishop passes the right square and none of the others', () => {
    for (const t of all('lines', 'pass')) {
      const side = t.vars.file === 'h' ? 1 : -1;
      const ahead = reach(t, t.vars.from).filter((s) => Math.sign(xy(s)[0] - xy(t.vars.from)[0]) === side);
      expect(t.options!.filter((o) => ahead.includes(o))).toEqual(t.answers);
      expect(new Set(t.options!.map(squareColour)).size).toBe(1); // the colour gives nothing away
    }
  });
  it('two diagonals meet on the one square they share', () => {
    const between = (a: string, b: string) => {
      const [f, r] = xy(a), [g, s] = xy(b);
      return SQUARES.filter((q) => { const [x, y] = xy(q); return Math.abs(x - f) === Math.abs(y - r) && Math.abs(x - g) === Math.abs(y - s) && (x - f) * (x - g) <= 0; });
    };
    for (const t of all('lines', 'cross')) {
      const { a, b, c, d } = t.vars;
      expect(between(a, b).filter((s) => between(c, d).includes(s))).toEqual(t.answers);
    }
  });
  it('rook and bishop both reach exactly the accepted squares', () => {
    for (const t of all('lines', 'both'))
      expect(reach(t, t.vars.rook).filter((s) => reach(t, t.vars.bishop).includes(s)).toSorted()).toEqual(t.answers.toSorted());
  });
});

describe('the knight', () => {
  it('knightRoute', () => {
    expect(knightRoute('a1', 'h8')).toHaveLength(7);
    expect(knightRoute('g1', 'e5')).toEqual(['g1', 'f3', 'e5']);
    expect(knightRoute('g1', 'e5', ['f3'])).toHaveLength(5);
  });
  it('the route is legal, avoids the pawns, and nothing shorter exists', () => {
    for (const t of all('knight', 'route')) {
      const own = (s: string) => t.pieces[s] === 'wp';
      let front = [t.vars.a], n = 0;
      while (!front.includes(t.vars.b)) {
        front = [...new Set(front.flatMap((s) => reach({ ...t, pieces: { [s]: 'wn' } }, s)))].filter((s) => !own(s));
        n++;
      }
      expect(t.answers).toEqual([String(n)]);
      const way = t.lines[0];
      expect(way).toHaveLength(n + 1);
      way.slice(1).forEach((s, i) => { expect(reach({ ...t, pieces: { [way[i]]: 'wn' } }, way[i])).toContain(s); expect(own(s)).toBe(false); });
    }
    // the blocked ones really are longer than they look
    expect(all('knight', 'route').some((t) => t.answers[0] === '4' && knightRoute(t.vars.a, t.vars.b)!.length === 3)).toBe(true);
  });
  it('a fork square attacks king and rook', () => {
    for (const t of all('knight', 'fork'))
      expect(SQUARES.filter((s) => { const r = reach({ ...t, pieces: { [s]: 'wn' } }, s); return r.includes(t.vars.king) && r.includes(t.vars.rook); }).toSorted()).toEqual(t.answers.toSorted());
  });
});

describe('hold the pieces', () => {
  it('grows from 3 to 5 to 8; the answer is the only attack there is, and larger positions are legal', () => {
    for (const round of rounds('pieces')) {
      expect(round.map((t) => Object.keys(t.pieces).length)).toEqual([3, 3, 3, 5, 5, 5, 8, 8, 8, 8]);
      for (const t of round) {
        const c = chessOf(t.pieces);
        const of = (man: string) => Object.keys(t.pieces).find((s) => t.pieces[s] === man)!;
        const asked = t.kind.endsWith('w') ? 'w' : 'b';
        const hits = t.options!.filter((o) => o !== 'none' && (t.kind.startsWith('attacker')
          ? c.attackers(of(t.man!) as Square, asked).includes(of(o) as Square)
          : c.attackers(of(o) as Square, t.man![0] as 'w' | 'b').includes(of(t.man!) as Square)));
        expect(hits.length ? hits : ['none']).toEqual(t.answers);
        expect(t.man![0]).not.toBe(asked);
        if (Object.keys(t.pieces).length > 3) for (const turn of ['w', 'b']) expect(new Chess(c.fen().replace(/ [wb] .*/, ` ${turn} - - 0 1`)).isCheck()).toBe(false);
      }
    }
  });
});

describe('follow the moves', () => {
  it('every opening is legal at every length asked, and has a question', () => {
    for (const line of OPENINGS) for (const n of [4, 6, 8]) {
      const { chess, men } = walk(line.slice(0, n));
      expect(chess.history()).toEqual(line.slice(0, n));
      for (const m of men) { const p = chess.get(m.path.at(-1) as Square); expect(p && p.color + p.type).toBe(m.man); }
      const moved = men.filter((m) => m.path.length > 1);
      // shorter lines may hold only pawn moves, two a side: those are played on by a move
      if (n === 8) expect(moved.some((m) => moved.filter((x) => x.man === m.man).length === 1)).toBe(true);
    }
  });
  it('walk follows castling and en passant', () => {
    const { men } = walk('e4 e5 Nf3 Nc6 Bc4 Bc5 O-O'.split(' '));
    expect(men.find((m) => m.path[0] === 'h1')!.path).toEqual(['h1', 'f1']);
    const ep = walk('e4 a6 e5 d5 exd6'.split(' '));
    expect(ep.men.some((m) => m.path[0] === 'd7')).toBe(false);
    expect(ep.men).toHaveLength(31);
  });
  it('the answer holds on the board after the moves', () => {
    for (const t of rounds('moves').flat()) {
      const c = new Chess();
      let to = '';
      for (const m of t.moves!) to = c.move(m).to;
      if (t.kind === 'where') { const p = c.get(t.answers[0] as Square)!; expect(p.color + p.type).toBe(t.man); }
      else {
        const { color } = c.get(to as Square)!;
        const hit = SQUARES.filter((s) => { const p = c.get(s as Square); return p && p.color !== color && c.attackers(s as Square, color).includes(to as Square); }).map((s) => { const p = c.get(s as Square)!; return p.color + p.type; });
        expect(hit).toEqual(t.answers);
      }
    }
    expect(new Set(rounds('moves').flat().map((t) => t.kind))).toEqual(new Set(['where', 'hits']));
  });
});

describe('mate by ear', () => {
  it.each(MATES)('%s is a legal position with a mate in one, mirrored too', (placement) => {
    for (const p of [placement, mirror(placement)]) {
      const c = new Chess(`${p} w - - 0 1`);
      expect(c.moves().filter((m) => m.endsWith('#')).length).toBeGreaterThan(0);
      expect(new Chess(`${p} b - - 0 1`).isCheck()).toBe(false); // else Black would already have been in check
    }
  });
});

it('aids: two right in a row take one away, a miss brings one back, within the ends', () => {
  const run = (s: AidState, answers: string) => [...answers].reduce((a, x) => nextAid(a, x === '+'), s);
  const start: AidState = { aid: 3, streak: 0 };
  expect(run(start, '+').aid).toBe(3);
  expect(run(start, '++').aid).toBe(2);
  expect(run(start, '+-+')).toEqual({ aid: 3, streak: 1 }); // not in a row
  expect(run(start, '++++++').aid).toBe(0);
  expect(run(start, '++++++++').aid).toBe(0);
  expect(run(start, '++++++-').aid).toBe(1);
  expect(run(start, '--').aid).toBe(3);
});

it('lessons: every square is on the board and every stroke is one a piece can make', () => {
  for (const steps of Object.values(LESSONS)) for (const s of steps) {
    for (const q of [...(s.marks ?? []), ...Object.keys(s.pieces ?? {})]) expect(SQUARES).toContain(q);
    for (const l of s.lines ?? []) l.slice(1).forEach((b, i) => {
      const [f, r] = xy(l[i]), [g, t] = xy(b), d = [Math.abs(f - g), Math.abs(r - t)];
      expect(d[0] === d[1] || d.includes(0) || d[0] * d[1] === 2).toBe(true);
    });
  }
});
