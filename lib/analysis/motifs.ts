import { Chess, type Color, type PieceSymbol, type Square } from 'chess.js';

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export type Phase = 'opening' | 'middlegame' | 'endgame';
export type EndgameType = 'pawn' | 'rook' | 'minor' | 'queen';

const FILES = 'abcdefgh';
const sq = (f: number, r: number) => (FILES[f] + (r + 1)) as Square;
const fileOf = (s: Square) => FILES.indexOf(s[0]);
const rankOf = (s: Square) => Number(s[1]) - 1;

function balance(c: Chess, side: Color): number {
  let sum = 0;
  for (const row of c.board())
    for (const p of row)
      if (p && p.type !== 'k') sum += (p.color === side ? 1 : -1) * VALUE[p.type];
  return sum;
}

function play(c: Chess, uci: string): boolean {
  if (!/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(uci)) return false;
  try {
    c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    return true;
  } catch {
    return false;
  }
}

export function materialGain(fen: string, pv: string[], plies = 6): number {
  const c = new Chess(fen);
  const side = c.turn();
  const before = balance(c, side);
  for (const uci of pv.slice(0, plies)) if (!play(c, uci)) break;
  return balance(c, side) - before;
}

export function endsInMate(fen: string, pv: string[]): boolean {
  if (!pv.length) return false;
  const c = new Chess(fen);
  return pv.every((u) => play(c, u)) && c.isCheckmate();
}

export function afterMove(fen: string, uci: string): Chess | null {
  const c = new Chess(fen);
  return play(c, uci) ? c : null;
}

export function attackedBy(c: Chess, from: Square): Square[] {
  const me = c.get(from);
  if (!me) return [];
  const out: Square[] = [];
  for (const row of c.board())
    for (const p of row)
      if (p && p.color !== me.color && c.attackers(p.square, me.color).includes(from)) out.push(p.square);
  return out;
}

const DIRS: Record<string, [number, number][]> = {
  b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
  r: [[1, 0], [-1, 0], [0, 1], [0, -1]],
  q: [[1, 1], [1, -1], [-1, 1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]],
};

export function lineAttacks(
  c: Chess,
  from: Square,
): { kind: 'pin' | 'skewer'; front: Square; back: Square }[] {
  const me = c.get(from);
  if (!me || !DIRS[me.type]) return [];
  const out: { kind: 'pin' | 'skewer'; front: Square; back: Square }[] = [];
  for (const [df, dr] of DIRS[me.type]) {
    const hits: Square[] = [];
    for (let f = fileOf(from) + df, r = rankOf(from) + dr; f >= 0 && f < 8 && r >= 0 && r < 8 && hits.length < 2; f += df, r += dr) {
      if (c.get(sq(f, r))) hits.push(sq(f, r));
    }
    if (hits.length < 2) continue;
    const [front, back] = hits;
    const pf = c.get(front)!;
    const pb = c.get(back)!;
    if (pf.color === me.color || pb.color === me.color) continue;
    if (VALUE[pf.type] < VALUE[pb.type]) out.push({ kind: 'pin', front, back });
    else if (VALUE[pf.type] > VALUE[pb.type]) out.push({ kind: 'skewer', front, back });
  }
  return out;
}

export function discovered(
  before: Chess,
  after: Chess,
  moved: { from: Square; to: Square },
): Square[] {
  const mover = before.turn();
  const out: Square[] = [];
  for (const row of after.board())
    for (const p of row) {
      if (!p || p.color !== mover || p.square === moved.to || !DIRS[p.type]) continue;
      const was = attackedBy(before, p.square);
      for (const t of attackedBy(after, p.square)) {
        if (was.includes(t)) continue;
        const df = fileOf(t) - fileOf(p.square);
        const dr = rankOf(t) - rankOf(p.square);
        const n = Math.max(Math.abs(df), Math.abs(dr));
        for (let i = 1; i < n; i++)
          if (sq(fileOf(p.square) + (df / n) * i, rankOf(p.square) + (dr / n) * i) === moved.from) {
            out.push(t);
            break;
          }
      }
    }
  return out;
}

function pieceCounts(fen: string): Record<string, number> {
  const n: Record<string, number> = {};
  for (const ch of fen.split(' ')[0].toLowerCase()) n[ch] = (n[ch] ?? 0) + 1;
  return n;
}

/** Six pieces or fewer (pawns and kings aside), and the queens off, or with queens on (one a side at most) no rooks
 *  and two minor pieces a side at most: Q+R+R against Q+R+R is a middlegame, a queen ending stays an ending. */
export function phaseOf(fen: string): Phase {
  if (Number(fen.split(' ')[5]) <= 12) return 'opening';
  const board = fen.split(' ')[0];
  const n = (re: RegExp) => board.match(re)?.length ?? 0;
  const pieces = n(/[qrbnQRBN]/g);
  const queens = n(/[qQ]/g);
  const quiet = queens === 0 || (n(/Q/g) <= 1 && n(/q/g) <= 1 && n(/[rR]/g) === 0 && n(/[BN]/g) <= 2 && n(/[bn]/g) <= 2);
  return pieces <= 6 && quiet ? 'endgame' : 'middlegame';
}

export function endgameType(fen: string): EndgameType {
  const n = pieceCounts(fen);
  if (n.q) return 'queen';
  if (n.r) return 'rook';
  return n.b || n.n ? 'minor' : 'pawn';
}
