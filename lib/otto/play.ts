import type { MsgKey } from '@/lib/i18n/t';
// What Otto's comic knows about a panel: its board, the moves inside the cut, Black's answer, and what is kept between days.
import { Chess, type Move, type Square } from 'chess.js';
import { WEEK, type OttoPanel } from './story';
import { readFirst, type First } from './first';

export type Piece = { id: number; k: string; sq: string; gone?: boolean }; // k: `wP`
export const DAYS = WEEK.length;

export const piecesOf = (p: OttoPanel): Piece[] => p.pos.split(' ').map((x, id) => ({ id, k: x.slice(0, 2), sq: x.slice(2) }));

export function boardOf(p: OttoPanel): Chess {
  const c = new Chess();
  c.clear();
  for (const { k, sq } of piecesOf(p)) c.put({ color: k[0] as 'w' | 'b', type: k[1].toLowerCase() as Move['piece'] }, sq as Square);
  return new Chess(`${c.fen().split(' ')[0]} w - - 0 1`);
}

/** Column and row of a square in the cut, from the top left. */
export const spot = (at: string, sq: string): [number, number] => [sq.charCodeAt(0) - at.charCodeAt(0), 4 - (+sq[1] - +at[1])];
/** The cut's 25 squares, row by row from the top. */
export const cut = (at: string) => Array.from({ length: 25 }, (_, i) => String.fromCharCode(at.charCodeAt(0) + (i % 5)) + (+at[1] + 4 - Math.floor(i / 5)));

/** Where each white piece may go without leaving the picture. */
export function movesOf(p: OttoPanel): Record<string, string[]> {
  const inside = new Set(cut(p.at)), out: Record<string, string[]> = {};
  for (const m of boardOf(p).moves({ verbose: true })) if (inside.has(m.to) && !out[m.from]?.includes(m.to)) (out[m.from] ??= []).push(m.to);
  return out;
}

/** Where each white piece may be put down here: also the squares that leave the king attacked, so that they can be tried and
 *  answered (339). Only with that king in the picture: elsewhere nobody could see why. */
export function reachOf(p: OttoPanel): Record<string, string[]> {
  const out = movesOf(p), c = boardOf(p), king = c.findPiece({ type: 'k', color: 'w' })[0], inside = new Set(cut(p.at));
  if (!inside.has(king)) return out;
  const add = (from: string, to: string) => { if (inside.has(to) && !out[from]?.includes(to)) (out[from] ??= []).push(to); };
  for (const s of inside) if (s !== king && Math.abs(s.charCodeAt(0) - king.charCodeAt(0)) < 2 && Math.abs(+s[1] - +king[1]) < 2 && c.get(s as Square)?.color !== 'w') add(king, s);
  c.remove(king);
  for (const m of new Chess(c.fen(), { skipValidation: true }).moves({ verbose: true })) if (m.to !== king) add(m.from, m.to);
  return out;
}

/** The pieces after a move; a pawn on the last row is a queen. */
export const moved = (all: Piece[], uci: string): Piece[] => {
  const [from, to] = [uci.slice(0, 2), uci.slice(2, 4)];
  return all.map((x) => (x.gone ? x : x.sq === to ? { ...x, gone: true } : x.sq === from ? { ...x, sq: to, k: x.k === 'wP' && to[1] === '8' ? 'wQ' : x.k } : x));
};

const WORTH: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
/** What Black eats after a wrong move, when eating pays: the piece's worth, less the eater's if White can take back. */
export function replyTo(p: OttoPanel, uci: string): Move | undefined {
  const c = boardOf(p);
  c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: 'q' });
  let best: Move | undefined, most = 0;
  for (const m of c.moves({ verbose: true })) {
    if (!m.captured) continue;
    c.move(m);
    const back = c.moves({ verbose: true }).some((x) => x.to === m.to);
    c.undo();
    const v = WORTH[m.captured] - (back ? WORTH[m.piece] : 0);
    if (v > most) [best, most] = [m, v];
  }
  return best;
}

export const mates = (p: OttoPanel) => { const c = boardOf(p); c.move({ from: p.best.slice(0, 2), to: p.best.slice(2), promotion: 'q' }); return c.isCheckmate(); };

/** A panel's place in the week: [day, panel], both from 0. */
export type Place = [number, number];
/** `days`: the pages drawn, with the day they were drawn on and the panels that took more than one try. `back`: what comes back on a later
 *  day. `now`: the page being drawn: its panels, the one it stands at, and the missed ones.
 *  `first`: the short game on the first page, and the mistake out of it. */
export type OttoBook = { days: { at: string; missed: number[] }[]; back: Place[]; at?: string; now?: { q: Place[]; n: number; missed: number[] }; first?: First };
/** The first page has two panels of the story, then the game and the player's own mistake, numbered after the story's five. */
export const GAME = 5, OWN = 6;
export const FIRST: Place[] = [[0, 0], [0, 1], [0, GAME], [0, OWN]];
export const EMPTY: OttoBook = { days: [], back: [] };

const isPlace = (v: unknown): v is Place => Array.isArray(v) && v.length === 2 && (!!WEEK[v[0]]?.[v[1]] || v[0] === 0 && (v[1] === GAME || v[1] === OWN));
const ints = (v: unknown, below: number) => (Array.isArray(v) ? [...new Set(v.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < below))] : []);
/** What is stored may come from a backup file: anything that does not fit is dropped. */
export function readBook(v: unknown): OttoBook {
  if (!v || typeof v !== 'object') return EMPTY;
  const o = v as Partial<OttoBook>;
  const days = (Array.isArray(o.days) ? o.days : []).filter((d) => typeof d?.at === 'string').slice(0, DAYS).map((d, i) => ({ at: d.at, missed: ints(d.missed, i ? WEEK[i].length : OWN + 1) }));
  const q = Array.isArray(o.now?.q) ? o.now.q.filter(isPlace) : [], n = o.now?.n;
  return {
    days, back: (Array.isArray(o.back) ? o.back : []).filter(isPlace), at: typeof o.at === 'string' ? o.at : undefined,
    now: q.length && q.length === o.now!.q.length && Number.isInteger(n) && n! >= 0 && n! < q.length ? { q, n: n!, missed: ints(o.now!.missed, q.length) } : undefined,
    first: readFirst(o.first),
  };
}

/** Whether `a` is further on than `b`: another tab drew on (338). */
export function ahead(a: OttoBook, b: OttoBook): boolean {
  if (a.days.length !== b.days.length) return a.days.length > b.days.length;
  if ((a.at ?? '') !== (b.at ?? '')) return (a.at ?? '') > (b.at ?? '');
  if ((a.now?.n ?? 0) !== (b.now?.n ?? 0)) return (a.now?.n ?? 0) > (b.now?.n ?? 0);
  return (a.first?.moves.length ?? 0) > (b.first?.moves.length ?? 0);
}

/** The panels waiting on `today`: what was missed on an earlier day, then the next page. Empty: done for today. */
export function waiting(b: OttoBook, today: string): Place[] {
  if (b.at === today) return [];
  const d = b.days.length;
  return [...b.back, ...(!d ? FIRST : d < DAYS ? WEEK[d].map((_, i): Place => [d, i]) : [])];
}

/** The book once the last panel of `now` is drawn. A page counts when its five panels were in it. */
export function finish(b: OttoBook, today: string): OttoBook {
  const { q, missed } = b.now!, d = b.days.length, page = q.filter(([x]) => x === d).length > 0 && d < DAYS;
  const back = missed.map((i) => q[i]);
  return { ...(b.first && { first: b.first }), at: today, back, days: page ? [...b.days, { at: today, missed: back.filter(([x]) => x === d).map(([, i]) => i) }] : b.days };
}

/** The title of a day's page. The first one is the short page with the game, unless the five panels were begun or drawn before it came. */
export const titleKey = (d: number, b: OttoBook) =>
  (!d && (b.first || !(b.days.length || (b.now && !b.now.q.some(([, i]) => i === GAME)))) ? 'otto.first.title' : `otto.${d + 1}.title`) as MsgKey;
