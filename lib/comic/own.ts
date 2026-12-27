import { mistakeStrip, type Panel } from './story';

/** The player's own move as the drawing in a title card: the piece landing, in red, without words. Never the better move. */
export function ownMove(m?: { fen: string; uci: string }): Panel | undefined {
  const [p] = m ? mistakeStrip({ ...m, line: [] }) : [];
  if (!p) return;
  const up = Math.sign(Number(p.on[1]) - Number(p.ghost![1])) * (p.me === 'w' ? 1 : -1); // a low, wide panel: the camera leans to where it came from
  return { ...p, tone: 'red', dy: up * 0.22, cap: undefined, say: undefined };
}
