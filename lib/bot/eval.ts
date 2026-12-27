// Static evaluation in centipawns from the side to move (plan ruling 3).
// Erasable TypeScript only, like board.ts.
import { BLACK, KING, PAWN, ROOK, type Position } from "./board.ts";

const VALUE = [0, 100, 320, 330, 500, 900, 0];
const PHASE = [0, 0, 1, 1, 2, 4, 0]; // max 24 with all non-pawn material on the board

// Simplified evaluation function tables (Michniewski), white's view, a8 first.
// prettier-ignore
const PST: number[][] = [
  [],
  [ // pawn
     0,  0,  0,  0,  0,  0,  0,  0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
     5,  5, 10, 25, 25, 10,  5,  5,
     0,  0,  0, 20, 20,  0,  0,  0,
     5, -5,-10,  0,  0,-10, -5,  5,
     5, 10, 10,-20,-20, 10, 10,  5,
     0,  0,  0,  0,  0,  0,  0,  0,
  ],
  [ // knight
    -50,-40,-30,-30,-30,-30,-40,-50,
    -40,-20,  0,  0,  0,  0,-20,-40,
    -30,  0, 10, 15, 15, 10,  0,-30,
    -30,  5, 15, 20, 20, 15,  5,-30,
    -30,  0, 15, 20, 20, 15,  0,-30,
    -30,  5, 10, 15, 15, 10,  5,-30,
    -40,-20,  0,  5,  5,  0,-20,-40,
    -50,-40,-30,-30,-30,-30,-40,-50,
  ],
  [ // bishop
    -20,-10,-10,-10,-10,-10,-10,-20,
    -10,  0,  0,  0,  0,  0,  0,-10,
    -10,  0,  5, 10, 10,  5,  0,-10,
    -10,  5,  5, 10, 10,  5,  5,-10,
    -10,  0, 10, 10, 10, 10,  0,-10,
    -10, 10, 10, 10, 10, 10, 10,-10,
    -10,  5,  0,  0,  0,  0,  5,-10,
    -20,-10,-10,-10,-10,-10,-10,-20,
  ],
  [ // rook
     0,  0,  0,  0,  0,  0,  0,  0,
     5, 10, 10, 10, 10, 10, 10,  5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
    -5,  0,  0,  0,  0,  0,  0, -5,
     0,  0,  0,  5,  5,  0,  0,  0,
  ],
  [ // queen
    -20,-10,-10, -5, -5,-10,-10,-20,
    -10,  0,  0,  0,  0,  0,  0,-10,
    -10,  0,  5,  5,  5,  5,  0,-10,
     -5,  0,  5,  5,  5,  5,  0, -5,
      0,  0,  5,  5,  5,  5,  0, -5,
    -10,  5,  5,  5,  5,  5,  0,-10,
    -10,  0,  5,  0,  0,  0,  0,-10,
    -20,-10,-10, -5, -5,-10,-10,-20,
  ],
];
// prettier-ignore
const KING_MG = [
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30,
  -20,-30,-30,-40,-40,-30,-30,-20,
  -10,-20,-20,-20,-20,-20,-20,-10,
   20, 20,  0,  0,  0,  0, 20, 20,
   20, 30, 10,  0,  0, 10, 30, 20,
];
// prettier-ignore
const KING_EG = [
  -50,-40,-30,-20,-20,-30,-40,-50,
  -30,-20,-10,  0,  0,-10,-20,-30,
  -30,-10, 20, 30, 30, 20,-10,-30,
  -30,-10, 30, 40, 40, 30,-10,-30,
  -30,-10, 30, 40, 40, 30,-10,-30,
  -30,-10, 20, 30, 30, 20,-10,-30,
  -30,-30,  0,  0,  0,  0,-30,-30,
  -50,-30,-30,-30,-30,-30,-30,-50,
];
// Passed pawn bonus by rank counted from its own side (index 1 = second rank).
const PASSED = [0, 10, 15, 25, 40, 60, 80, 0];

export function evaluate(p: Position): number {
  const b = p.board;
  const files = [new Int8Array(8), new Int8Array(8)]; // pawn count per file, per colour
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) sq += 7;
    else if ((b[sq] & 7) === PAWN) files[b[sq] >> 3][sq & 7]++;
  }
  let mg = 0; // white minus black
  let eg = 0;
  let phase = 0;
  const men = [0, 0]; // pieces and pawns beside the king, per colour
  const heavy = [0, 0]; // queens and rooks among them
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const pc = b[sq];
    if (!pc) continue;
    const c = pc >> 3;
    const t = pc & 7;
    const sign = c ? -1 : 1;
    const r = sq >> 4;
    const f = sq & 7;
    const i = (c ? r : 7 - r) * 8 + f;
    if (t === KING) {
      mg += sign * KING_MG[i];
      eg += sign * KING_EG[i];
      continue;
    }
    men[c]++;
    if (t >= ROOK) heavy[c]++;
    phase += PHASE[t];
    let v = VALUE[t] + PST[t][i];
    if (t === PAWN) {
      const own = files[c];
      if (!(f > 0 && own[f - 1]) && !(f < 7 && own[f + 1])) v -= 12;
      if (isPassed(b, sq, c)) v += PASSED[c ? 7 - r : r];
    }
    mg += sign * v;
    eg += sign * v;
  }
  for (let c = 0; c < 2; c++) {
    const sign = c ? -1 : 1;
    for (let f = 0; f < 8; f++) if (files[c][f] > 1) {
      mg -= sign * 15 * (files[c][f] - 1);
      eg -= sign * 15 * (files[c][f] - 1);
    }
    // King safety: a king on its back rank, castled to either wing, wants its pawn shield.
    const k = p.kings[c];
    const kf = k & 7;
    if (k >> 4 === (c ? 7 : 0) && (kf <= 2 || kf >= 5)) {
      for (let f = Math.max(0, kf - 1); f <= Math.min(7, kf + 1); f++) if (!files[c][f]) mg -= sign * 15;
    }
  }
  // A bare king against a queen or a rook is driven to the edge with the other king's help; without this every quiet
  // move is worth the same and the won game repeats itself into a draw.
  const c = men[0] ? 0 : 1;
  if (heavy[c] && !men[c ^ 1]) {
    const own = p.kings[c], lone = p.kings[c ^ 1];
    const r = lone >> 4, f = lone & 7;
    const edge = Math.max(3 - f, f - 4) + Math.max(3 - r, r - 4); // 0 in the centre, 6 in a corner
    const apart = Math.abs((own >> 4) - r) + Math.abs((own & 7) - f);
    eg += (c ? -1 : 1) * (20 * edge - 8 * apart);
  }
  if (phase > 24) phase = 24;
  const score = ((mg * phase + eg * (24 - phase)) / 24) | 0; // truncation keeps colour symmetry
  return (p.side ? -score : score) | 0; // | 0 turns -0 into 0
}

/** No enemy pawn ahead on this file or the files beside it. */
function isPassed(b: Int8Array, sq: number, c: number): boolean {
  const step = c ? -16 : 16;
  const enemy = PAWN | ((c ^ 1) * BLACK);
  for (let s = sq + step; !(s & 0x88); s += step) {
    if (b[s] === enemy || (!((s - 1) & 0x88) && b[s - 1] === enemy) || (!((s + 1) & 0x88) && b[s + 1] === enemy)) return false;
  }
  return true;
}
