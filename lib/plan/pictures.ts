import { LESSON_ART } from '@/lib/comic/lessons';
import { cell, type Scene } from '@/lib/comic/scene';
import type { Panel } from '@/lib/comic/story';
import type { MsgKey } from '@/lib/i18n/t';
import type { Part } from './run';

// What a part of a session is called and how it is drawn (pictures.test.ts proves the positions).

const MATE = '6k1/1p3ppp/pn6/8/8/2P5/PP3PPP/3R2K1 w - - 0 27';
const ITALIAN = 'r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQK2R w KQkq - 0 6';

export const ART = {
  mistakes: { fen: MATE, me: 'w', on: 'g7', dx: -0.5, tone: 'red', span: 4 },
  fork: { fen: 'r2q1k2/pp4pp/4N3/8/8/1P6/P3QPPP/4R1K1 b - - 1 23', me: 'w', on: 'e7', dx: 0.5, tone: 'sky', span: 4, aims: [['e6', 'd8'], ['e6', 'f8']],
    say: { key: 'plan.part.both', who: 'e6', under: true } },
  opening: { fen: ITALIAN, me: 'w', on: 'e2', dx: -0.5, dy: 0, tone: 'calm', span: 4 },
  ending: { fen: '8/8/4k3/8/3KP3/6R1/4r3/8 w - - 0 51', me: 'w', on: 'e3', dx: 0.5, tone: 'calm', span: 4 },
  think: { fen: '8/8/8/8/8/8/8/8 w - - 0 1', me: 'w', on: 'e4', tone: 'sky', span: 4 }, // Otto stands on it
  level: { fen: MATE, me: 'w', on: 'g2', dx: -0.5, tone: 'sky', span: 4 },
  memory: { fen: ITALIAN, me: 'w', on: 'f7', dx: 0.5, tone: 'sun', span: 4 },
} satisfies Record<string, Panel>;

const NAMED = new Set(['missed_fork', 'missed_pin', 'missed_skewer', 'missed_discovered', 'missed_mate', 'allowed_tactic', 'back_rank', 'missed_capture', 'quiet_move_missed']);

/** A picture in a session stands straight and stays on the board: so small, a tilt or the board's edge reads as a fault. */
export function straight<S extends Scene>(p: S): S {
  const [x, y] = cell(p.me, p.on), inside = (at: number, half: number) => Math.min(Math.max(at, half), 8 - half);
  return { ...p, tilt: 0, dx: inside(x + 0.5 + (p.dx ?? 0), p.span / 2) - x - 0.5, dy: inside(y + 0.5 + (p.dy ?? 0), p.span * 0.4) - y - 0.5 };
}

/** The pattern of a part: a new player's fork has a theme and no tag. */
const patternOf = (p: Part) => p.tag ?? 'missed_fork';

export function partName(p: Part): MsgKey {
  if (p.kind === 'pattern') return (NAMED.has(patternOf(p)) ? `plan.part.${patternOf(p)}` : `tag.${patternOf(p)}`) as MsgKey;
  return (p.kind === 'ending' ? `plan.part.end.${p.end ?? 'rook'}` : `plan.part.${p.kind}`) as MsgKey;
}

export function partArt(p: Part): Panel {
  if (p.kind !== 'pattern') return ART[p.kind];
  const tag = patternOf(p);
  const lesson = (LESSON_ART as Partial<Record<string, Scene>>)[tag];
  return tag === 'missed_fork' ? ART.fork : lesson ? straight({ ...lesson, span: Math.min(lesson.span, 5) }) : ART.level;
}
