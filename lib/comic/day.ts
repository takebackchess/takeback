import type { DueItem } from '@/lib/plan/due';
import { toSessionStart } from '@/lib/puzzles/session';
import { squaresOf } from './scene';
import type { Panel } from './story';

/** A position before it is played, seen from the last move played there (your own king where there is none): never from
 *  the piece that has to move, which would give it away. `big`: the next one, a wider view, still far from the whole
 *  board (its clock starts only when it is opened). There the piece that just moved says where it came from. */
export function before(item: DueItem, prev?: string, big?: boolean): Omit<Panel, 'tone'> | undefined {
  const p = item.kind === 'missed' ? toSessionStart(item.missed.puzzle) : undefined;
  const fen = p?.fen ?? (item.kind === 'cards' ? item.mistake.fen : item.kind === 'critical' ? item.critical.fen : item.kind === 'lines' ? item.line.fen : undefined);
  if (!fen) return undefined;
  const me = fen.split(' ')[1] as 'w' | 'b', at = squaresOf(fen), last = p?.opening ?? prev;
  const on = last?.slice(2, 4) ?? Object.keys(at).find((s) => at[s] === `${me}k`)!;
  // on the edge of the board the camera looks inward, so a panel is not half empty; sideways only as far as the piece still fits a narrow panel
  const x = 'abcdefgh'.indexOf(on[0]) + 0.5, y = 8.5 - Number(on[1]);
  const inward = (v: number, k: number) => (v < k ? k - v : v > 8 - k ? 8 - k - v : 0) * (me === 'w' ? 1 : -1);
  const dx = inward(x, big ? 1.6 : 0.7), dy = inward(y, big ? 1.2 : 1);
  // a promoted pawn did not come from anywhere as what it is now
  const came = big && last?.length === 4 && at[on] && at[on][0] !== me && !at[last.slice(0, 2)];
  return { fen, me, on, dx, dy, span: big ? 4.2 : 3.4, tilt: 4, ...(came && { say: { key: 'comic.say.from', vars: { square: last.slice(0, 2) }, who: on, ...(dy >= 0 && { under: true as const }) } }) };
}
