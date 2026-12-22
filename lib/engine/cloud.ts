import { Chess } from 'chess.js';
import type { Score } from '../analysis/classify';
import type { Live } from './uci';

// Lichess writes castling as king-takes-rook (e1h1); everything else here speaks standard UCI (e1g1).
const CASTLE: Record<string, string> = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' };

/** Replays `pv` from `fen`, turning king-takes-rook castling into standard UCI; stops at an illegal move. */
export function fixCastling(fen: string, pv: string[]): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of pv) {
    const m = c.get(u.slice(0, 2) as never)?.type === 'k' && CASTLE[u] ? CASTLE[u] : u;
    try { c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); } catch { break; }
    out.push(m);
  }
  return out;
}

const UCI = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** Validates the untrusted cloud response for `fen`; null when it isn't a usable evaluation. Scores are White's. */
export function parseCloud(fen: string, body: unknown): Live | null {
  const b = body as { depth?: unknown; pvs?: unknown };
  if (!b || typeof b.depth !== 'number' || !Array.isArray(b.pvs)) return null;
  const lines = b.pvs.flatMap((p: { moves?: unknown; cp?: unknown; mate?: unknown }) => {
    const moves = typeof p?.moves === 'string' ? p.moves.trim().split(/\s+/) : [];
    if (!moves.length || !moves.every((m) => UCI.test(m))) return [];
    const score: Score | null = typeof p.cp === 'number' ? { cp: p.cp } : typeof p.mate === 'number' ? { mate: p.mate } : null;
    const pv = fixCastling(fen, moves);
    return score && pv.length ? [{ score, pv }] : [];
  });
  return lines.length ? { depth: b.depth, lines } : null;
}

const cache = new Map<string, Promise<Live | null>>();

/** The Lichess cloud evaluation of `fen` with up to `lines` lines, or null when Lichess has none or can't be reached. */
export function cloudEval(fen: string, lines: number): Promise<Live | null> {
  const key = `${lines} ${fen}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = fetch(`https://lichess.org/api/cloud-eval?${new URLSearchParams({ fen, multiPv: String(lines) })}`, { signal: AbortSignal.timeout(5000) })
      .then((r) => (r.status === 404 ? null : r.ok ? r.json().then((b) => parseCloud(fen, b)) : Promise.reject(new Error(String(r.status)))))
      .catch(() => { cache.delete(key); return null; }); // a failure is retried next time; "not in the cloud" is remembered
    cache.set(key, hit);
  }
  return hit;
}
