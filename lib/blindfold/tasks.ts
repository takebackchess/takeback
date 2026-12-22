import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';
import type { DrillSlug } from './stages';

/** Colour and piece, as in the message keys: "wn" is a white knight. */
export type Man = `${Color}${PieceSymbol}`;
export type Pieces = Record<string, Man>;

export type Task = {
  /** the question's message: blindfold.task.<kind> */
  kind: 'find' | 'name' | 'colour' | 'pass' | 'cross' | 'both' | 'route' | 'fork'
    | 'attacker.w' | 'attacker.b' | 'target.w' | 'target.b' | 'where' | 'hits' | 'mate';
  vars: Record<string, string>;
  /** the piece the question is about */
  man?: Man;
  /** two of its kind are left: the question means the one that moved */
  moved?: boolean;
  pieces: Pieces;
  /** squares the question points at */
  marks: string[];
  /** choices; without them the answer is a square, or in 'mate' a move */
  options?: string[];
  /** every accepted answer */
  answers: string[];
  /** strokes drawn with the answer, each through its squares in order */
  lines: string[][];
  /** the position is looked at first, then hidden */
  study?: boolean;
  /** SAN moves from the start position, given one at a time before the question */
  moves?: string[];
  fen?: string;
};

export const ROUND = 10;
export const PASS = 8;

type Rand = () => number;
const pick = <X>(rand: Rand, xs: readonly X[]): X => xs[Math.floor(rand() * xs.length)];
function shuffle<X>(rand: Rand, xs: readonly X[]): X[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** `make` until it gives something. */
function retry<X>(make: () => X | null): X {
  for (let i = 0; i < 5000; i++) {
    const x = make();
    if (x) return x;
  }
  throw new Error('blindfold: no task found');
}

// ---- geometry ----
const at = (f: number, r: number) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? 'abcdefgh'[f] + (r + 1) : null);
/** File and rank, 0 to 7. */
export const xy = (sq: string): [number, number] => [sq.charCodeAt(0) - 97, Number(sq[1]) - 1];
export const SQUARES = Array.from({ length: 64 }, (_, i) => at(i % 8, 7 - Math.floor(i / 8))!); // a8 … h1, as drawn
export const squareColour = (sq: string) => ((xy(sq)[0] + xy(sq)[1]) % 2 ? 'light' : 'dark');
const apart = (a: string, b: string) => Math.max(Math.abs(xy(a)[0] - xy(b)[0]), Math.abs(xy(a)[1] - xy(b)[1]));

/** The squares from `sq` (not included) to the edge, or up to and including the first of `stops`. */
export function ray(sq: string, df: number, dr: number, stops: string[] = []): string[] {
  const out: string[] = [];
  let [f, r] = xy(sq);
  for (let s = at((f += df), (r += dr)); s; s = at((f += df), (r += dr))) {
    out.push(s);
    if (stops.includes(s)) break;
  }
  return out;
}
const JUMPS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
export const knightRing = (sq: string) => JUMPS.map(([f, r]) => at(xy(sq)[0] + f, xy(sq)[1] + r)).filter((s) => s !== null);

/** A shortest knight's route from `a` to `b`, both included, that lands on none of `blocked`. */
export function knightRoute(a: string, b: string, blocked: string[] = []): string[] | null {
  const from = new Map<string, string>([[a, '']]);
  for (const s of from.keys()) { // a Map walks the keys added on the way: a queue
    if (s === b) {
      const route = [b];
      while (route[0] !== a) route.unshift(from.get(route[0])!);
      return route;
    }
    for (const n of knightRing(s)) if (!from.has(n) && !blocked.includes(n)) from.set(n, s);
  }
  return null;
}

// ---- 1: the empty board ----
const BOARD_KINDS = ['find', 'name', 'find', 'colour', 'find', 'name', 'find', 'colour', 'find', 'name'] as const;
function board(rand: Rand): Task[] {
  return shuffle(rand, SQUARES).slice(0, ROUND).map((sq, i) => {
    const kind = BOARD_KINDS[i];
    const base = { kind, vars: { sq }, pieces: {}, marks: [], answers: [sq], lines: [] };
    if (kind === 'colour') return { ...base, options: ['light', 'dark'], answers: [squareColour(sq)] };
    if (kind === 'find') return base;
    const near = SQUARES.filter((s) => s !== sq && apart(s, sq) <= 2);
    return { ...base, vars: {}, marks: [sq], options: shuffle(rand, [sq, ...shuffle(rand, near).slice(0, 3)]) };
  });
}

// ---- 2: lines and diagonals ----
function pass(rand: Rand): Task {
  return retry(() => {
    const from = pick(rand, SQUARES.filter((s) => s[1] === '1' || s[1] === '8'));
    const side = pick(rand, [1, -1]);
    const line = ray(from, side, from[1] === '1' ? 1 : -1);
    if (line.length < 3) return null;
    const right = pick(rand, line);
    // the same colour and right beside the line, so neither the colour nor the corner of the board gives it away
    const near = SQUARES.filter((s) => s !== from && !line.includes(s) && squareColour(s) === squareColour(from) && line.some((l) => apart(l, s) <= 2));
    return {
      kind: 'pass', vars: { from, file: side > 0 ? 'h' : 'a' }, pieces: { [from]: 'wb' }, marks: [],
      options: shuffle(rand, [right, ...shuffle(rand, near).slice(0, 3)]), answers: [right], lines: [[from, ...line]],
    };
  });
}
function cross(rand: Rand): Task {
  const sq = pick(rand, SQUARES.filter((s) => !/[ah]|[18]/.test(s)));
  const through = (dr: number) => [...ray(sq, -1, -dr).reverse(), sq, ...ray(sq, 1, dr)];
  const [up, down] = [through(1), through(-1)];
  return {
    kind: 'cross', vars: { a: up[0], b: up.at(-1)!, c: down[0], d: down.at(-1)! },
    pieces: {}, marks: [], answers: [sq], lines: [up, down],
  };
}
function both(rand: Rand): Task {
  return retry(() => {
    const [r, b] = shuffle(rand, SQUARES);
    const lines = (from: string, other: string, dirs: number[][]) => dirs.map(([f, d]) => ray(from, f, d, [other]));
    const rook = lines(r, b, [[1, 0], [-1, 0], [0, 1], [0, -1]]);
    const bishop = lines(b, r, [[1, 1], [1, -1], [-1, 1], [-1, -1]]);
    if (rook.flat().includes(b) || bishop.flat().includes(r)) return null; // one stands on the other's line
    const answers = rook.flat().filter((s) => bishop.flat().includes(s));
    if (answers.length < 1 || answers.length > 2) return null;
    const upTo = (from: string, ls: string[][], s: string) => { const l = ls.find((x) => x.includes(s))!; return [from, ...l.slice(0, l.indexOf(s) + 1)]; };
    return {
      kind: 'both', vars: { rook: r, bishop: b }, pieces: { [r]: 'wr', [b]: 'wb' }, marks: [], answers,
      lines: answers.flatMap((s) => [upTo(r, rook, s), upTo(b, bishop, s)]),
    };
  });
}

// ---- 3: the knight ----
/** With `detour` own pawns stand on every square of the short way, so the plain distance is the wrong answer. */
function route(rand: Rand, detour: boolean): Task {
  return retry(() => {
    const [a, b, ...rest] = shuffle(rand, SQUARES);
    const short = knightRoute(a, b)!.length - 1;
    let pawns: string[];
    if (detour) {
      if (short !== 2) return null;
      pawns = knightRing(a).filter((s) => knightRing(b).includes(s));
    } else pawns = rest.filter((s) => knightRing(a).includes(s) || knightRing(b).includes(s)).slice(0, 2);
    if (pawns.length > 3 || pawns.some((s) => s[1] === '1' || s[1] === '8')) return null;
    const way = knightRoute(a, b, pawns);
    const moves = way && way.length - 1;
    if (!way || !moves || moves < 2 || moves > 5) return null;
    return {
      kind: 'route', vars: { a, b, pawns: pawns.toSorted().join(', ') },
      pieces: { [a]: 'wn', ...Object.fromEntries(pawns.map((s) => [s, 'wp' as const])) },
      marks: [], options: ['2', '3', '4', '5'], answers: [String(moves)], lines: [way],
    };
  });
}
function fork(rand: Rand): Task {
  return retry(() => {
    const [king, rook] = shuffle(rand, SQUARES);
    const answers = knightRing(king).filter((s) => knightRing(rook).includes(s));
    if (!answers.length) return null;
    return {
      kind: 'fork', vars: { king, rook }, pieces: { [king]: 'bk', [rook]: 'br' }, marks: [],
      answers, lines: answers.map((s) => [king, s, rook]),
    };
  });
}

// ---- 4: hold the pieces ----
/** The enemy men that `sq` attacks. */
export function attacks(c: Chess, sq: Square): Square[] {
  const colour = c.get(sq)!.color;
  return (SQUARES as Square[]).filter((s) => { const p = c.get(s); return p && p.color !== colour && c.attackers(s, colour).includes(sq); });
}
export function chessOf(pieces: Pieces): Chess {
  const c = new Chess();
  c.clear();
  for (const [sq, man] of Object.entries(pieces)) c.put({ color: man[0] as Color, type: man[1] as PieceSymbol }, sq as Square);
  return c;
}
function relation(rand: Rand, count: number, none: boolean): Task {
  return retry(() => {
    const kings = count > 3;
    const men = (colour: Color, n: number): Man[] =>
      [...(kings ? ['k'] : []), ...shuffle(rand, ['q', 'r', 'b', 'n', 'p'])].slice(0, n).map((x) => `${colour}${x}` as Man);
    const asked = pick(rand, ['w', 'b'] as const), other = asked === 'w' ? 'b' : 'w';
    const all = [...men(asked, Math.ceil(count / 2)), ...men(other, Math.floor(count / 2))];
    const spots = shuffle(rand, SQUARES);
    const pieces: Pieces = Object.fromEntries(all.map((m, i) => [spots[i], m]));
    if (Object.entries(pieces).some(([s, m]) => m[1] === 'p' && (s[1] === '1' || s[1] === '8'))) return null;
    const c = chessOf(pieces);
    const spot = (m: Man) => spots[all.indexOf(m)] as Square;
    if (kings && (c.isAttacked(spot('wk'), 'b') || c.isAttacked(spot('bk'), 'w'))) return null;
    // every choice carries one colour, the asked one, and the piece in the question the other
    const man = pick(rand, all.filter((m) => m[0] === other && m[1] !== 'k'));
    const incoming = rand() < 0.5;
    const hits = incoming ? c.attackers(spot(man), asked) : attacks(c, spot(man));
    if (hits.length !== (none ? 0 : 1)) return null;
    const answer = none ? 'none' : all[spots.indexOf(hits[0])];
    return {
      kind: `${incoming ? 'attacker' : 'target'}.${asked}`, vars: {}, man, pieces, marks: [], study: true,
      options: [...all.filter((m) => m[0] === asked && (incoming || m[1] !== 'k')), 'none'],
      answers: [answer], lines: none ? [] : [[spot(man), hits[0]]],
    };
  });
}

// ---- 5: follow the moves ----
/** Main lines of common openings. */
export const OPENINGS = [
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6', 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6', 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6',
  'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6', 'e4 c5 Nf3 Nc6 Bb5 g6 Bxc6 dxc6',
  'e4 e6 d4 d5 Nc3 Bb4 e5 c5', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5', 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6',
  'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7', 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6', 'd4 Nf6 c4 e6 Nc3 Bb4 Qc2 d5',
  'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5', 'd4 d5 Nf3 Nf6 Bf4 e6 e3 Bd6', 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 Bb4',
].map((l) => l.split(' '));

type Walker = { man: Man; path: string[] };
/** Every piece left after `moves` with the squares it has stood on, castling and captures included. */
export function walk(moves: string[]): { chess: Chess; men: Walker[]; last?: Walker } {
  const chess = new Chess();
  let men: Walker[] = chess.board().flat().filter((p) => p !== null).map((p) => ({ man: `${p.color}${p.type}`, path: [p.square] }));
  const on = (s: string) => men.find((m) => m.path.at(-1) === s)!;
  let last: Walker | undefined;
  for (const san of moves) {
    const m = chess.move(san);
    if (m.captured) { const gone = on(m.isEnPassant() ? m.to[0] + m.from[1] : m.to); men = men.filter((x) => x !== gone); }
    last = on(m.from);
    last.path.push(m.to);
    if (m.promotion) last.man = `${m.color}${m.promotion}`;
    if (m.isKingsideCastle() || m.isQueensideCastle()) on((m.isKingsideCastle() ? 'h' : 'a') + m.from[1]).path.push((m.isKingsideCastle() ? 'f' : 'd') + m.from[1]);
  }
  return { chess, men, last };
}
export const piecesOf = (c: Chess): Pieces => Object.fromEntries(c.board().flat().filter((p) => p !== null).map((p) => [p.square, `${p.color}${p.type}` as Man]));

function follow(rand: Rand, line: string[], plies: number, hits: boolean): Task {
  const moves = line.slice(0, plies);
  const { chess, men, last } = walk(moves);
  const base = { vars: {}, pieces: piecesOf(chess), marks: [], moves };
  const from = last!.path.at(-1) as Square;
  const hit = attacks(chess, from);
  if (hits && hit.length === 1) {
    const p = chess.get(hit[0])!;
    const others = shuffle(rand, (['p', 'n', 'b', 'r', 'q'] as const).filter((x) => x !== p.type)).slice(0, 3);
    return { ...base, kind: 'hits', options: shuffle(rand, [p.type, ...others]).map((x) => `${p.color}${x}`), answers: [`${p.color}${p.type}`], lines: [[from, hit[0]]] };
  }
  // one that moved and is the only mover of its kind
  const moved = men.filter((m) => m.path.length > 1);
  const single = moved.filter((x) => moved.filter((y) => y.man === x.man).length === 1);
  if (!single.length) return follow(rand, line, plies + 1, hits); // only pawns so far, two a side: one more move
  const m = pick(rand, single);
  return { ...base, kind: 'where', man: m.man, moved: men.filter((x) => x.man === m.man).length > 1, answers: [m.path.at(-1)!], lines: [m.path] };
}

// ---- 6: mate by ear ----
/** White mates in one: the usual patterns, made for this page. */
export const MATES = [
  '6k1/5ppp/8/8/8/8/5PPP/4R1K1', '6rk/6pp/8/6N1/8/8/5PPP/6K1', '7k/R7/1R6/8/8/8/8/6K1', '6k1/5ppp/8/8/3Q4/2B5/5PPP/6K1',
  '5rk1/5pp1/8/6NQ/8/8/5PPP/6K1', '3k4/8/3K4/8/8/8/8/7R', '7k/R7/5N2/8/8/8/8/6K1', '3rkr2/8/7Q/8/8/8/5PPP/6K1',
  '3r2k1/5ppp/8/8/8/8/3Q1PPP/3R2K1', '2kr4/3p4/8/8/5B2/3B4/8/6K1', '7k/5K1p/6P1/8/8/8/8/8', '4k3/5p2/8/6B1/8/8/5PPP/3R2K1',
  'kr6/pp6/8/1N6/8/8/5PPP/6K1', 'k7/8/1K6/8/8/8/8/3Q4',
];
/** The position with its files swapped, a for h. */
export const mirror = (placement: string) => placement.split('/').map((r) => [...r].reverse().join('')).join('/');
function mate(rand: Rand, placement: string): Task {
  const fen = `${rand() < 0.5 ? mirror(placement) : placement} w - - 0 1`;
  const chess = new Chess(fen);
  const mates = chess.moves({ verbose: true }).filter((m) => m.san.endsWith('#'));
  return { kind: 'mate', vars: {}, fen, pieces: piecesOf(chess), marks: [], answers: mates.map((m) => m.san), lines: [[mates[0].from, mates[0].to]] };
}

/** One round of a stage: ROUND questions, easier ones first where the stage grows. */
export function makeRound(slug: DrillSlug, rand: Rand): Task[] {
  const each = (f: (i: number) => Task) => Array.from({ length: ROUND }, (_, i) => f(i));
  switch (slug) {
    case 'board': return board(rand);
    case 'lines': return each((i) => [pass, cross, both][i % 3](rand));
    case 'knight': return each((i) => (i % 2 ? fork(rand) : route(rand, i % 4 === 2)));
    // in two of the ten, no piece at all is the answer
    case 'pieces': return each((i) => relation(rand, i < 3 ? 3 : i < 6 ? 5 : 8, i === 4 || i === 8));
    case 'moves': return shuffle(rand, OPENINGS).slice(0, ROUND).map((l, i) => follow(rand, l, i < 3 ? 4 : i < 6 ? 6 : 8, i % 2 === 1));
    case 'mate': return shuffle(rand, MATES).slice(0, ROUND).map((m) => mate(rand, m));
  }
}
