import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key, Role } from '@lichess-org/chessground/types';
import type { Diff } from '@/lib/memory/score';

const ROLE: Record<string, Role> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };

/** The marks on a rebuilt position: right in green, wrong and missing in red. */
export function shapesFor(d: Diff): DrawShape[] {
  return [
    ...d.correct.map((s) => ({ orig: s as Key, brush: 'green' })),
    ...[...d.wrongPiece, ...d.extra].map((x) => ({ orig: x.square as Key, brush: 'red' })),
    // missed (D13 red, not chessground's orange "yellow", which reads as "where you are"); the ghost piece shows what was wanted
    ...d.missing.flatMap((m) => [
      { orig: m.square as Key, brush: 'red' },
      { orig: m.square as Key, brush: 'red', piece: { role: ROLE[m.want.toLowerCase()], color: m.want === m.want.toUpperCase() ? 'white' as const : 'black' as const } },
    ]),
  ];
}
