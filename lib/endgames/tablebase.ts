// The Lichess tablebase (up to 7 men), asked from the browser: it sends CORS headers, which is all
// Cross-Origin-Embedder-Policy: require-corp asks of a fetch. Answers are kept for the page's life.
import type { Category, Tb } from '@/lib/endgames/rules';

const URL_BASE = 'https://tablebase.lichess.ovh/standard?fen=';
const cache = new Map<string, Tb>(); // keyed by the full FEN: the fifty-move counter changes the result

type Raw = { category?: unknown; dtz?: unknown; dtm?: unknown; checkmate?: unknown; moves?: { uci?: unknown; san?: unknown; category?: unknown; zeroing?: unknown; dtz?: unknown; dtm?: unknown; stalemate?: unknown; insufficient_material?: unknown }[] };

const num = (x: unknown) => (typeof x === 'number' ? x : null);

/** The tablebase's answer for a position; throws when it can't be had (offline, rate limit, a bad answer). */
export async function probe(fen: string, signal?: AbortSignal): Promise<Tb> {
  const hit = cache.get(fen);
  if (hit) return hit;
  // a request that hangs would lock the drill: give up after 8 s (as the explorer route does) and offer a retry
  const r = await fetch(URL_BASE + encodeURIComponent(fen), { signal: signal ?? AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`tablebase ${r.status}`);
  const d = (await r.json()) as Raw;
  // 'unknown': more than 7 men, which a syllabus position never reaches
  if (typeof d.category !== 'string' || d.category === 'unknown' || !Array.isArray(d.moves)) throw new Error('tablebase answer');
  const tb: Tb = {
    fen, category: d.category as Category, dtz: num(d.dtz), dtm: num(d.dtm), checkmate: d.checkmate === true,
    moves: d.moves.flatMap((m) => (typeof m.uci === 'string' && typeof m.san === 'string' && typeof m.category === 'string'
      ? [{ uci: m.uci, san: m.san, category: m.category as Category, zeroing: m.zeroing === true, dtz: num(m.dtz), dtm: num(m.dtm),
        dead: m.stalemate === true || m.insufficient_material === true }] : [])),
  };
  cache.set(fen, tb);
  return tb;
}
