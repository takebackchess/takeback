// Negamax alpha-beta with iterative deepening and quiescence (plan ruling 2).
// Erasable TypeScript only, like board.ts. Deterministic: no randomness anywhere.
import { type Move, type Position } from "./board.ts";
import { evaluate } from "./eval.ts";

export const MATE = 100000;
const INF = 1e9;

/** `top`: only the best `top` root scores need to be exact (default: all root moves). */
export type SearchOptions = { depth: number; maxNodes?: number; maxMs?: number; now?: () => number; top?: number };
export type SearchResult = {
  best: Move | null;
  score: number;
  pv: Move[];
  /** Every root move scored at the last completed depth, best first; the first `top` are exact, the rest
   *  may be upper bounds. Holds only the fallback move when depth 1 cannot complete. */
  root: { move: Move; score: number }[];
  nodes: number;
  depth: number;
};

const same = (a: Move | undefined, b: Move) => !!a && a.from === b.from && a.to === b.to && a.promotion === b.promotion;
const mvvLva = (m: Move) => (m.captured & 7) * 10 + (m.promotion & 7) * 10 - (m.piece & 7);

export function search(p: Position, opts: SearchOptions): SearchResult {
  const now = opts.now ?? (() => performance.now());
  const maxNodes = opts.maxNodes ?? Infinity;
  const maxMs = opts.maxMs ?? Infinity;
  const top = opts.top ?? Infinity;
  const t0 = now();
  let nodes = 0;
  let stopped = false;
  let prevPv: Move[] = [];
  const killers: (Move | undefined)[][] = [];

  const tick = () => {
    nodes++;
    if (nodes >= maxNodes || ((nodes & 1023) === 0 && now() - t0 >= maxMs)) stopped = true;
  };

  // PV move, then captures and promotions by MVV-LVA, then two killers, then the rest.
  const order = (moves: Move[], ply: number) => {
    const pv = prevPv[ply];
    const k = killers[ply] ?? [];
    const key = (m: Move) =>
      same(pv, m) ? 1e6 : m.captured || m.promotion ? 1e5 + mvvLva(m) : same(k[0], m) ? 2 : same(k[1], m) ? 1 : 0;
    return moves
      .map((m) => ({ m, k: key(m) }))
      .sort((a, b) => b.k - a.k)
      .map((x) => x.m);
  };

  function quiesce(alpha: number, beta: number, ply: number): number {
    tick();
    if (stopped) return 0;
    const check = p.inCheck();
    let best = -INF;
    if (!check) {
      // Stand pat before generating moves; when in check every evasion is searched instead.
      best = evaluate(p);
      if (best >= beta) return best;
      if (best > alpha) alpha = best;
    }
    const moves = p.legalMoves();
    if (!moves.length) return check ? -(MATE - ply) : 0;
    const list = check ? order(moves, ply) : moves.filter((m) => m.captured || m.promotion).sort((a, b) => mvvLva(b) - mvvLva(a));
    for (const m of list) {
      p.make(m);
      const s = -quiesce(-beta, -alpha, ply + 1);
      p.unmake();
      if (stopped) return 0;
      if (s > best) best = s;
      if (s > alpha) alpha = s;
      if (s >= beta) break;
    }
    return best;
  }

  function negamax(depth: number, alpha: number, beta: number, ply: number, pv: Move[]): number {
    pv.length = 0;
    if (depth <= 0) return quiesce(alpha, beta, ply);
    tick();
    if (stopped) return 0;
    const moves = p.legalMoves();
    // No legal moves first: a mate on the 100th halfmove is still a mate.
    if (!moves.length) return p.inCheck() ? -(MATE - ply) : 0;
    if (p.isDraw()) return 0;
    let best = -INF;
    const child: Move[] = [];
    for (const m of order(moves, ply)) {
      p.make(m);
      const s = -negamax(depth - 1, -beta, -alpha, ply + 1, child);
      p.unmake();
      if (stopped) return 0;
      if (s > best) best = s;
      if (s > alpha) {
        alpha = s;
        pv.length = 0;
        pv.push(m, ...child);
      }
      if (s >= beta) {
        const k = (killers[ply] ??= []);
        if (!m.captured && !m.promotion && !same(k[0], m)) [k[0], k[1]] = [m, k[0]];
        break;
      }
    }
    return best;
  }

  const legal = p.legalMoves();
  if (!legal.length) return { best: null, score: p.inCheck() ? -MATE : 0, pv: [], root: [], nodes: 0, depth: 0 };

  let rootMoves = order(legal, 0);
  // Fallback when depth 1 cannot complete: the first move by ordering, never null.
  const fallback = { move: rootMoves[0], score: evaluate(p) };
  let result: SearchResult = { best: fallback.move, score: fallback.score, pv: [fallback.move], root: [fallback], nodes: 0, depth: 0 };

  for (let d = 1; d <= opts.depth; d++) {
    // Each root move gets alpha = the `top`-th best exact score so far (fail-soft), so the top `top`
    // scores are exact and every other move gets an upper bound that sorts below them.
    const scored: { move: Move; score: number; pv: Move[] }[] = [];
    for (const m of rootMoves) {
      const child: Move[] = [];
      const alpha = scored.length >= top ? scored.map((x) => x.score).sort((a, b) => b - a)[top - 1] : -INF;
      p.make(m);
      const s = -negamax(d - 1, -INF, -alpha, 1, child);
      p.unmake();
      if (stopped) break;
      scored.push({ move: m, score: s, pv: [m, ...child] });
    }
    if (stopped) break;
    scored.sort((a, b) => b.score - a.score); // stable: ties keep the previous order
    rootMoves = scored.map((x) => x.move);
    prevPv = scored[0].pv;
    result = {
      best: scored[0].move,
      score: scored[0].score,
      pv: scored[0].pv,
      root: scored.map(({ move, score }) => ({ move, score })),
      nodes: 0,
      depth: d,
    };
    if (Math.abs(result.score) >= MATE - d) break; // a forced mate inside the horizon cannot improve
  }
  result.nodes = nodes;
  return result;
}
