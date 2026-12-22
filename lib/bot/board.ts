// 0x88 chess board with legal move generation, make/unmake and Zobrist hashing.
// Erasable TypeScript only (no enums, parameter properties, namespaces or `@/` imports)
// so `node scripts/perft.mjs` can import this file directly through type stripping.
//
// Squares: 0x88 index = rank * 16 + file, a1 = 0, h8 = 0x77. `sq & 0x88` is off-board.
// Pieces: type in the low 3 bits (P 1, N 2, B 3, R 4, Q 5, K 6), bit 8 = black.
//   White P..K = 1..6, black p..k = 9..14, empty = 0.

export const EMPTY = 0;
export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
export const BLACK = 8;

export const FLAG_CAPTURE = 1;
export const FLAG_DOUBLE = 2;
export const FLAG_EP = 4;
export const FLAG_CASTLE = 8;
export const FLAG_PROMO = 16;

/** `promotion` is the full piece code (with colour) or 0. */
export type Move = { from: number; to: number; piece: number; captured: number; promotion: number; flags: number };

type Undo = { m: Move; castling: number; ep: number; halfmove: number; lo: number; hi: number };

const KNIGHT_D = [33, 31, 18, 14, -33, -31, -18, -14];
const BISHOP_D = [17, 15, -17, -15];
const ROOK_D = [16, -16, 1, -1];
const KING_D = [17, 15, -17, -15, 16, -16, 1, -1];

const LETTERS = " pnbrqk";
const CASTLE_K = 1;
const CASTLE_Q = 2;
const CASTLE_BK = 4;
const CASTLE_BQ = 8;

// Castling rights kept when a move touches this square (from or to).
const CASTLE_MASK = new Array<number>(128).fill(15);
CASTLE_MASK[0x00] = 15 & ~CASTLE_Q;
CASTLE_MASK[0x07] = 15 & ~CASTLE_K;
CASTLE_MASK[0x04] = 15 & ~(CASTLE_K | CASTLE_Q);
CASTLE_MASK[0x70] = 15 & ~CASTLE_BQ;
CASTLE_MASK[0x77] = 15 & ~CASTLE_BK;
CASTLE_MASK[0x74] = 15 & ~(CASTLE_BK | CASTLE_BQ);

// Zobrist keys: 64-bit splitmix64 values from a fixed seed, kept as two 32-bit halves
// so make/unmake stay in plain number xors; hash() joins them into a bigint.
const PIECE_LO = new Int32Array(16 * 128);
const PIECE_HI = new Int32Array(16 * 128);
const CASTLE_LO = new Int32Array(16);
const CASTLE_HI = new Int32Array(16);
const EP_LO = new Int32Array(8);
const EP_HI = new Int32Array(8);
let SIDE_LO = 0;
let SIDE_HI = 0;
{
  const M64 = (BigInt(1) << BigInt(64)) - BigInt(1);
  const B32 = BigInt(32);
  const M32 = BigInt(0xffffffff);
  let state = BigInt("0x2545F4914F6CDD1D");
  const next = (): [number, number] => {
    state = (state + BigInt("0x9E3779B97F4A7C15")) & M64;
    let z = state;
    z = ((z ^ (z >> BigInt(30))) * BigInt("0xBF58476D1CE4E5B9")) & M64;
    z = ((z ^ (z >> BigInt(27))) * BigInt("0x94D049BB133111EB")) & M64;
    z ^= z >> BigInt(31);
    return [Number(z & M32) | 0, Number((z >> B32) & M32) | 0];
  };
  for (let i = 0; i < PIECE_LO.length; i++) [PIECE_LO[i], PIECE_HI[i]] = next();
  for (let i = 0; i < 16; i++) [CASTLE_LO[i], CASTLE_HI[i]] = next();
  for (let i = 0; i < 8; i++) [EP_LO[i], EP_HI[i]] = next();
  [SIDE_LO, SIDE_HI] = next();
}

const sqName = (sq: number) => "abcdefgh"[sq & 7] + ((sq >> 4) + 1);
const parseSq = (s: string) => (s.charCodeAt(1) - 49) * 16 + (s.charCodeAt(0) - 97);

export function uci(m: Move): string {
  return sqName(m.from) + sqName(m.to) + (m.promotion ? LETTERS[m.promotion & 7] : "");
}

export function parseUci(p: Position, s: string): Move | null {
  return p.legalMoves().find((m) => uci(m) === s) ?? null;
}

export function perft(p: Position, depth: number): number {
  if (depth === 0) return 1;
  const moves = p.legalMoves();
  if (depth === 1) return moves.length;
  let n = 0;
  for (const m of moves) {
    p.make(m);
    n += perft(p, depth - 1);
    p.unmake();
  }
  return n;
}

export class Position {
  board = new Int8Array(128);
  side = 0; // 0 white, 1 black
  castling = 0;
  ep = -1;
  halfmove = 0;
  fullmove = 1;
  kings = [-1, -1];
  lo = 0;
  hi = 0;
  private undos: Undo[] = [];

  get turn(): "w" | "b" {
    return this.side ? "b" : "w";
  }

  static fromFen(fen: string): Position {
    const [placement, turn, castle, ep, half, full] = fen.trim().split(/\s+/);
    const p = new Position();
    const rows = placement.split("/");
    if (rows.length !== 8) throw new Error(`Bad FEN: ${fen}`);
    rows.forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (ch >= "1" && ch <= "8") f += Number(ch);
        else {
          const t = LETTERS.indexOf(ch.toLowerCase());
          if (t < 1 || f > 7) throw new Error(`Bad FEN: ${fen}`);
          p.put((7 - i) * 16 + f++, t | (ch === ch.toLowerCase() ? BLACK : 0));
        }
      }
    });
    p.side = turn === "b" ? 1 : 0;
    for (const ch of castle ?? "-") p.castling |= { K: CASTLE_K, Q: CASTLE_Q, k: CASTLE_BK, q: CASTLE_BQ }[ch] ?? 0;
    p.ep = ep && ep !== "-" ? parseSq(ep) : -1;
    p.halfmove = Number(half ?? 0);
    p.fullmove = Number(full ?? 1);
    if (p.side) p.xorKey(SIDE_LO, SIDE_HI);
    p.xorKey(CASTLE_LO[p.castling], CASTLE_HI[p.castling]);
    if (p.ep >= 0) p.xorKey(EP_LO[p.ep & 7], EP_HI[p.ep & 7]);
    return p;
  }

  fen(): string {
    const rows: string[] = [];
    for (let r = 7; r >= 0; r--) {
      let row = "";
      let gap = 0;
      for (let f = 0; f < 8; f++) {
        const pc = this.board[r * 16 + f];
        if (!pc) gap++;
        else {
          if (gap) row += gap;
          gap = 0;
          const l = LETTERS[pc & 7];
          row += pc & BLACK ? l : l.toUpperCase();
        }
      }
      rows.push(gap ? row + gap : row);
    }
    let c = "";
    if (this.castling & CASTLE_K) c += "K";
    if (this.castling & CASTLE_Q) c += "Q";
    if (this.castling & CASTLE_BK) c += "k";
    if (this.castling & CASTLE_BQ) c += "q";
    return [rows.join("/"), this.turn, c || "-", this.ep >= 0 ? sqName(this.ep) : "-", this.halfmove, this.fullmove].join(" ");
  }

  pieceAt(sq: number): number {
    return this.board[sq];
  }

  hash(): bigint {
    return (BigInt(this.hi >>> 0) << BigInt(32)) | BigInt(this.lo >>> 0);
  }

  private xorKey(lo: number, hi: number) {
    this.lo ^= lo;
    this.hi ^= hi;
  }

  private put(sq: number, pc: number) {
    this.board[sq] = pc;
    this.xorKey(PIECE_LO[pc * 128 + sq], PIECE_HI[pc * 128 + sq]);
    if ((pc & 7) === KING) this.kings[pc >> 3] = sq;
  }

  private remove(sq: number) {
    const pc = this.board[sq];
    this.board[sq] = EMPTY;
    this.xorKey(PIECE_LO[pc * 128 + sq], PIECE_HI[pc * 128 + sq]);
  }

  /** Is `sq` attacked by side `by` (0 white, 1 black)? */
  attacked(sq: number, by: number): boolean {
    const b = this.board;
    const col = by * BLACK;
    const pawn = PAWN | col;
    const pd = by ? 15 : -15; // a white pawn attacks upward, so look below `sq`
    const pd2 = by ? 17 : -17;
    if (!((sq + pd) & 0x88) && b[sq + pd] === pawn) return true;
    if (!((sq + pd2) & 0x88) && b[sq + pd2] === pawn) return true;
    for (const d of KNIGHT_D) {
      const t = sq + d;
      if (!(t & 0x88) && b[t] === (KNIGHT | col)) return true;
    }
    for (const d of KING_D) {
      const t = sq + d;
      if (!(t & 0x88) && b[t] === (KING | col)) return true;
    }
    for (const d of BISHOP_D) {
      for (let t = sq + d; !(t & 0x88); t += d) {
        const pc = b[t];
        if (pc) {
          if (pc === (BISHOP | col) || pc === (QUEEN | col)) return true;
          break;
        }
      }
    }
    for (const d of ROOK_D) {
      for (let t = sq + d; !(t & 0x88); t += d) {
        const pc = b[t];
        if (pc) {
          if (pc === (ROOK | col) || pc === (QUEEN | col)) return true;
          break;
        }
      }
    }
    return false;
  }

  inCheck(): boolean {
    return this.attacked(this.kings[this.side], this.side ^ 1);
  }

  private pseudoMoves(): Move[] {
    const out: Move[] = [];
    const b = this.board;
    const us = this.side;
    const col = us * BLACK;
    const add = (from: number, to: number, flags: number, captured: number, promotion = 0) =>
      out.push({ from, to, piece: b[from], captured, promotion, flags });
    for (let from = 0; from < 128; from++) {
      if (from & 0x88) {
        from += 7;
        continue;
      }
      const pc = b[from];
      if (!pc || (pc & BLACK) !== col) continue;
      const type = pc & 7;
      if (type === PAWN) {
        const fwd = us ? -16 : 16;
        const lastRank = us ? 0 : 7;
        const pawnMove = (to: number, flags: number, captured: number) => {
          if (to >> 4 === lastRank) {
            for (const t of [QUEEN, ROOK, BISHOP, KNIGHT]) add(from, to, flags | FLAG_PROMO, captured, t | col);
          } else add(from, to, flags, captured);
        };
        const one = from + fwd;
        if (!b[one]) {
          pawnMove(one, 0, 0);
          const two = one + fwd;
          if (from >> 4 === (us ? 6 : 1) && !b[two]) add(from, two, FLAG_DOUBLE, 0);
        }
        for (const d of [fwd - 1, fwd + 1]) {
          const to = from + d;
          if (to & 0x88) continue;
          const cap = b[to];
          if (cap && (cap & BLACK) !== col) pawnMove(to, FLAG_CAPTURE, cap);
          else if (to === this.ep) add(from, to, FLAG_CAPTURE | FLAG_EP, PAWN | (col ^ BLACK));
        }
        continue;
      }
      const dirs = type === KNIGHT ? KNIGHT_D : type === BISHOP ? BISHOP_D : type === ROOK ? ROOK_D : KING_D;
      const slide = type === BISHOP || type === ROOK || type === QUEEN;
      for (const d of dirs) {
        for (let to = from + d; !(to & 0x88); to += d) {
          const cap = b[to];
          if (cap) {
            if ((cap & BLACK) !== col) add(from, to, FLAG_CAPTURE, cap);
            break;
          }
          add(from, to, 0, 0);
          if (!slide) break;
        }
      }
    }
    // Castling: king and rook on home squares are implied by the rights; path empty and not attacked.
    const k = us ? 0x74 : 0x04;
    const them = us ^ 1;
    if (this.castling & (us ? CASTLE_BK : CASTLE_K) && !b[k + 1] && !b[k + 2]) {
      if (!this.attacked(k, them) && !this.attacked(k + 1, them) && !this.attacked(k + 2, them)) add(k, k + 2, FLAG_CASTLE, 0);
    }
    if (this.castling & (us ? CASTLE_BQ : CASTLE_Q) && !b[k - 1] && !b[k - 2] && !b[k - 3]) {
      if (!this.attacked(k, them) && !this.attacked(k - 1, them) && !this.attacked(k - 2, them)) add(k, k - 2, FLAG_CASTLE, 0);
    }
    return out;
  }

  legalMoves(): Move[] {
    const legal: Move[] = [];
    const us = this.side;
    for (const m of this.pseudoMoves()) {
      this.make(m);
      if (!this.attacked(this.kings[us], us ^ 1)) legal.push(m);
      this.unmake();
    }
    return legal;
  }

  make(m: Move): void {
    this.undos.push({ m, castling: this.castling, ep: this.ep, halfmove: this.halfmove, lo: this.lo, hi: this.hi });
    const us = this.side;
    if (m.flags & FLAG_EP) this.remove(m.to + (us ? 16 : -16));
    else if (m.captured) this.remove(m.to);
    this.remove(m.from);
    this.put(m.to, m.promotion || m.piece);
    if (m.flags & FLAG_CASTLE) {
      const kingside = m.to > m.from;
      const rFrom = kingside ? m.from + 3 : m.from - 4;
      const rook = this.board[rFrom];
      this.remove(rFrom);
      this.put(kingside ? m.from + 1 : m.from - 1, rook);
    }
    this.xorKey(CASTLE_LO[this.castling], CASTLE_HI[this.castling]);
    this.castling &= CASTLE_MASK[m.from] & CASTLE_MASK[m.to];
    this.xorKey(CASTLE_LO[this.castling], CASTLE_HI[this.castling]);
    if (this.ep >= 0) this.xorKey(EP_LO[this.ep & 7], EP_HI[this.ep & 7]);
    this.ep = -1;
    if (m.flags & FLAG_DOUBLE) {
      // Only record the ep square when an enemy pawn stands beside the pawn, so repetitions
      // are not split by ep squares nobody could use. shortcut: ignores pins on that pawn.
      const enemyPawn = PAWN | ((us ^ 1) * BLACK);
      if ((!((m.to - 1) & 0x88) && this.board[m.to - 1] === enemyPawn) || (!((m.to + 1) & 0x88) && this.board[m.to + 1] === enemyPawn)) {
        this.ep = (m.from + m.to) >> 1;
        this.xorKey(EP_LO[this.ep & 7], EP_HI[this.ep & 7]);
      }
    }
    this.halfmove = (m.piece & 7) === PAWN || m.captured ? 0 : this.halfmove + 1;
    if (us) this.fullmove++;
    this.side ^= 1;
    this.xorKey(SIDE_LO, SIDE_HI);
  }

  unmake(): void {
    const u = this.undos.pop();
    if (!u) throw new Error("unmake with no move made");
    const m = u.m;
    this.side ^= 1;
    const us = this.side;
    if (us) this.fullmove--;
    const b = this.board;
    b[m.to] = EMPTY;
    b[m.from] = m.piece;
    if ((m.piece & 7) === KING) this.kings[us] = m.from;
    if (m.flags & FLAG_EP) b[m.to + (us ? 16 : -16)] = m.captured;
    else if (m.captured) b[m.to] = m.captured;
    if (m.flags & FLAG_CASTLE) {
      const kingside = m.to > m.from;
      const rTo = kingside ? m.from + 1 : m.from - 1;
      b[kingside ? m.from + 3 : m.from - 4] = b[rTo];
      b[rTo] = EMPTY;
    }
    this.castling = u.castling;
    this.ep = u.ep;
    this.halfmove = u.halfmove;
    this.lo = u.lo;
    this.hi = u.hi;
  }

  /** 50-move rule, threefold repetition since the last irreversible move, or insufficient material. */
  isDraw(): boolean {
    if (this.halfmove >= 100) return true;
    let seen = 1;
    const u = this.undos;
    const stop = Math.max(0, u.length - this.halfmove);
    for (let i = u.length - 2; i >= stop; i -= 2) {
      if (u[i].lo === this.lo && u[i].hi === this.hi && ++seen >= 3) return true;
    }
    return this.insufficientMaterial();
  }

  private insufficientMaterial(): boolean {
    const minors: number[] = []; // square colour + 2 * bishop flag, per minor piece
    const owners: number[] = [];
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      const pc = this.board[sq];
      const t = pc & 7;
      if (!pc || t === KING) continue;
      if (t !== KNIGHT && t !== BISHOP) return false;
      minors.push((((sq >> 4) + sq) & 1) + (t === BISHOP ? 2 : 0));
      owners.push(pc & BLACK);
    }
    if (minors.length <= 1) return true;
    // K+B v K+B with bishops on the same square colour.
    return minors.length === 2 && owners[0] !== owners[1] && minors[0] >= 2 && minors[0] === minors[1];
  }
}
