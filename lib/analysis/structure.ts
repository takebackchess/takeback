import { Chess, type Color, type Square } from 'chess.js';

/** Pawn structures and imbalances with a standard plan; each reads from the side of `me`. */
export type Kind =
  | 'iqp' | 'hanging' | 'carlsbad' | 'maroczy' | 'french' | 'kid' | 'stonewall'
  | 'passed' | 'doubled' | 'open_file' | 'opposite_castling' | 'bishop_pair';
/**
 * `who`: whose feature it is relative to you ('mine' or 'theirs'), or, for structures whose plans go by colour
 * (chains, Carlsbad, Maroczy, opposite-side castling), your colour ('w' or 'b').
 */
export type Structure = { kind: Kind; who: 'mine' | 'theirs' | Color; square?: string };

const FILES = 'abcdefgh';
const BY_COLOUR: Kind[] = ['carlsbad', 'maroczy', 'french', 'kid', 'opposite_castling', 'open_file'];

export function structures(fen: string, me: Color): Structure[] {
  const c = new Chess(fen);
  const pawns = { w: new Set<string>(), b: new Set<string>() };
  const files = { w: new Map<string, number>(), b: new Map<string, number>() };
  let rooks = 0;
  const bishops = { w: 0, b: 0 };
  for (const row of c.board()) for (const p of row) {
    if (!p) continue;
    if (p.type === 'p') { pawns[p.color].add(p.square); files[p.color].set(p.square[0], (files[p.color].get(p.square[0]) ?? 0) + 1); }
    if (p.type === 'r' || p.type === 'q') rooks++;
    if (p.type === 'b') bishops[p.color]++;
  }
  const has = (col: Color, sq: string) => pawns[col].has(sq);
  const onFile = (col: Color, f: string) => (files[col].get(f) ?? 0) > 0;
  const other = (col: Color): Color => (col === 'w' ? 'b' : 'w');
  const out: { kind: Kind; owner?: Color; square?: string }[] = [];

  for (const col of ['w', 'b'] as Color[]) {
    // isolated queen's pawn: a d-pawn with no c- or e-pawn beside it
    if (onFile(col, 'd') && !onFile(col, 'c') && !onFile(col, 'e')) out.push({ kind: 'iqp', owner: col });
    // hanging pawns: c- and d-pawns side by side with no b- or e-pawns
    const r = col === 'w' ? ['4', '3'] : ['5', '6'];
    if (r.some((x) => has(col, 'c' + x) && has(col, 'd' + x)) && !onFile(col, 'b') && !onFile(col, 'e')) out.push({ kind: 'hanging', owner: col });
    // stonewall: c3-d4-e3-f4 (or c6-d5-e6-f5)
    const sw = col === 'w' ? ['c3', 'd4', 'e3', 'f4'] : ['c6', 'd5', 'e6', 'f5'];
    if (sw.every((s) => has(col, s))) out.push({ kind: 'stonewall', owner: col });
    // doubled pawns
    for (const [f, n] of files[col]) if (n >= 2) { out.push({ kind: 'doubled', owner: col, square: f }); break; }
    // the most advanced passed pawn
    const dir = col === 'w' ? 1 : -1;
    let best: string | undefined;
    for (const sq of pawns[col]) {
      const fi = FILES.indexOf(sq[0]), rank = Number(sq[1]);
      const blocked = [...pawns[other(col)]].some((o) => Math.abs(FILES.indexOf(o[0]) - fi) <= 1 && (Number(o[1]) - rank) * dir > 0);
      if (!blocked && (!best || (rank - Number(best[1])) * dir > 0)) best = sq;
    }
    if (best) out.push({ kind: 'passed', owner: col, square: best });
  }
  // structures defined by both sides' pawns
  if (has('w', 'd4') && !onFile('w', 'c') && has('b', 'd5') && has('b', 'c6') && !onFile('b', 'e')) out.push({ kind: 'carlsbad' });
  if (has('w', 'c4') && has('w', 'e4') && !onFile('w', 'd') && has('b', 'd6') && !onFile('b', 'c')) out.push({ kind: 'maroczy' });
  if (has('w', 'd4') && has('w', 'e5') && has('b', 'd5') && has('b', 'e6')) out.push({ kind: 'french' });
  if (has('w', 'd5') && has('w', 'e4') && has('b', 'd6') && has('b', 'e5')) out.push({ kind: 'kid' });
  // an open file while heavy pieces are on
  if (rooks > 0) for (const f of FILES) if (!onFile('w', f) && !onFile('b', f) && 'cdef'.includes(f)) { out.push({ kind: 'open_file', square: f }); break; }
  // kings on opposite wings
  const kw = c.findPiece({ type: 'k', color: 'w' })[0], kb = c.findPiece({ type: 'k', color: 'b' })[0];
  const wing = (k?: Square) => (!k ? 0 : k[0] <= 'c' ? -1 : k[0] >= 'g' ? 1 : 0);
  if (wing(kw) && wing(kb) && wing(kw) !== wing(kb) && c.findPiece({ type: 'q', color: 'w' }).length + c.findPiece({ type: 'q', color: 'b' }).length > 0) out.push({ kind: 'opposite_castling' });
  if (bishops.w >= 2 && bishops.b < 2) out.push({ kind: 'bishop_pair', owner: 'w' });
  if (bishops.b >= 2 && bishops.w < 2) out.push({ kind: 'bishop_pair', owner: 'b' });

  // one entry per kind and owner
  return out.filter((s, i) => out.findIndex((x) => x.kind === s.kind && x.owner === s.owner) === i)
    .map((s) => ({ kind: s.kind, who: BY_COLOUR.includes(s.kind) || !s.owner ? me : s.owner === me ? 'mine' : 'theirs', ...(s.square ? { square: s.square } : {}) }));
}
