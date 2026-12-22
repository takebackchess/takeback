import { Chess, type Square } from 'chess.js';
import { db } from '@/lib/db';

export type Source = 'real' | 'random' | 'own';
export type PieceChar = 'K' | 'Q' | 'R' | 'B' | 'N' | 'P' | 'k' | 'q' | 'r' | 'b' | 'n' | 'p';
export type Placement = Partial<Record<Square, PieceChar>>;
export class MemoryLoadError extends Error {}

const FILES = 'abcdefgh';

export function fromFen(fen: string): Placement {
  const p: Placement = {};
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) f += Number(ch);
      else p[`${FILES[f++]}${8 - i}` as Square] = ch as PieceChar;
    }
  });
  return p;
}

export function toBoardFen(p: Placement): string {
  return [8, 7, 6, 5, 4, 3, 2, 1].map((r) => {
    let s = '', gap = 0;
    for (const f of FILES) {
      const pc = p[`${f}${r}` as Square];
      if (pc) { s += (gap || '') + pc; gap = 0; } else gap++;
    }
    return s + (gap || '');
  }).join('/');
}

export const pieceCount = (p: Placement) => Object.keys(p).length;

const POOL = 'QRRBBNNPPPPPPPP';
const adjacent = (a: number, b: number) => Math.abs((a >> 3) - (b >> 3)) <= 1 && Math.abs((a & 7) - (b & 7)) <= 1;
const sq = (i: number) => `${FILES[i & 7]}${(i >> 3) + 1}` as Square;

export function randomPosition(n: number, rand = Math.random): string {
  const extra = Math.min(32, Math.max(2, Math.round(n))) - 2;
  const pick = <T,>(a: T[]) => a.splice(Math.floor(rand() * a.length), 1)[0];
  for (let attempt = 0; attempt < 1000; attempt++) {
    const free = Array.from({ length: 64 }, (_, i) => i);
    const pools = [[...POOL], [...POOL]];
    const p: Placement = {};
    const wk = pick(free), bk = pick(free);
    if (adjacent(wk, bk)) continue;
    p[sq(wk)] = 'K'; p[sq(bk)] = 'k';
    for (let i = 0; i < extra; i++) {
      const white = i % 2 === 0;
      const t = pick(pools[i % 2]);
      // pawns only on ranks 2-7 (index 8..55)
      const spots = t === 'P' ? free.filter((s) => s >= 8 && s < 56) : free;
      const s = spots[Math.floor(rand() * spots.length)];
      free.splice(free.indexOf(s), 1);
      p[sq(s)] = (white ? t : t.toLowerCase()) as PieceChar;
    }
    const board = toBoardFen(p);
    try {
      if (new Chess(`${board} b - - 0 1`).isCheck()) continue; // black must not be in check with white to move
      new Chess(`${board} w - - 0 1`);
    } catch { continue; }
    return `${board} w - - 0 1`;
  }
  throw new Error('randomPosition: retry cap exceeded');
}

export function nearest<T>(byCount: Record<number, T[]>, n: number): { count: number; items: T[] } | null {
  let best: number | null = null;
  for (const k of Object.keys(byCount).map(Number)) {
    if (!byCount[k]?.length) continue;
    if (best === null || Math.abs(k - n) < Math.abs(best - n) || (Math.abs(k - n) === Math.abs(best - n) && k < best)) best = k;
  }
  return best === null ? null : { count: best, items: byCount[best] };
}

type RealFile = { generated: string; source: string; positions: Record<string, string[]> };
let realCache: Promise<RealFile> | null = null;
function loadReal(): Promise<RealFile> {
  if (!realCache) {
    const p = (async () => {
      try {
        const r = await fetch('/memory/real.json');
        if (!r.ok) throw new MemoryLoadError(`/memory/real.json: ${r.status}`);
        const x = await r.json();
        if (typeof x !== 'object' || x === null || typeof x.positions !== 'object' || x.positions === null) throw new MemoryLoadError('/memory/real.json: bad format');
        return x as RealFile;
      } catch (e) {
        throw e instanceof MemoryLoadError ? e : new MemoryLoadError(`/memory/real.json: ${e instanceof Error ? e.message : e}`);
      }
    })();
    p.catch(() => { realCache = null; }); // don't cache failures
    realCache = p;
  }
  return realCache;
}

export async function realPosition(n: number, rand = Math.random): Promise<{ fen: string; count: number }> {
  const { positions } = await loadReal();
  const near = nearest(positions, n);
  if (!near) throw new MemoryLoadError('/memory/real.json: no positions');
  return { fen: `${near.items[Math.floor(rand() * near.items.length)]} w - - 0 1`, count: near.count };
}

export async function ownPosition(n: number, rand = Math.random): Promise<{ fen: string; count: number } | null> {
  const byCount: Record<number, string[]> = {};
  await db.moves.each((m) => { (byCount[pieceCount(fromFen(m.fen))] ??= []).push(m.fen); });
  const near = nearest(byCount, n);
  return near && { fen: near.items[Math.floor(rand() * near.items.length)], count: near.count };
}

/** The placement after dragging the piece on `orig` to `dest`: exactly one piece moves (no en passant or castling side effects). */
export function movePlacement(p: Placement, orig: Square, dest: Square): Placement {
  const piece = p[orig];
  if (!piece || orig === dest) return p;
  const next = { ...p };
  delete next[orig];
  next[dest] = piece;
  return next;
}
