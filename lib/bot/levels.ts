// The eight human-style levels (plan ruling 4) and the move chooser. No React/DOM: the worker imports this.
import { Chess } from "chess.js";
import { Position, uci } from "./board.ts";
import { MATE, search } from "./search.ts";

export const LEVELS = [
  { id: 1, name: "Sprout", about: 400, depth: 1, topN: 4, noise: 0.6 },
  { id: 2, name: "Pawn Pusher", about: 600, depth: 1, topN: 3, noise: 0.4 },
  { id: 3, name: "Tinkerer", about: 800, depth: 2, topN: 3, noise: 0.35 },
  { id: 4, name: "Club Newcomer", about: 1000, depth: 2, topN: 2, noise: 0.25 },
  { id: 5, name: "Tactician", about: 1150, depth: 3, topN: 2, noise: 0.15 },
  { id: 6, name: "Strategist", about: 1300, depth: 3, topN: 2, noise: 0.08 },
  { id: 7, name: "Sharpshooter", about: 1400, depth: 4, topN: 2, noise: 0.04 },
  { id: 8, name: "Takeback", about: 1500, depth: 5, topN: 1, noise: 0 },
] as const;

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function chooseMove(fen: string, level: number, rand: () => number): string | null {
  const L = LEVELS.find((l) => l.id === level);
  if (!L) throw new Error(`unknown level ${level}`);
  // chess.js normalises castling rights/en passant, which board.ts trusts.
  const p = Position.fromFen(new Chess(fen).fen());
  const r = search(p, { depth: L.depth, maxMs: 2000, top: L.topN });
  if (!r.best) return null;
  if (r.score < MATE - 1000 && rand() < L.noise) {
    const pool = r.root
      .slice(0, Math.min(L.topN, r.root.length))
      .filter((x) => L.id === 1 || x.score >= r.score - 300);
    if (pool.length) return uci(pool[Math.floor(rand() * pool.length)].move);
  }
  return uci(r.best);
}
