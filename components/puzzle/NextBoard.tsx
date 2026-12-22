'use client';

import dynamic from 'next/dynamic';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { toSessionStart } from '@/lib/puzzles/session';
import type { Puzzle } from '@/lib/puzzles/data';

const Square = () => <div className="board-frame board-swatch aspect-square" />;
const Board = dynamic(() => import('@/components/Board'), { loading: Square });

export type Shown = { fen: string; last?: [string, string] };
export const shownOf = (p: Puzzle): Shown => { const s = toSessionStart(p); return { fen: s.fen, last: [s.opening.slice(0, 2), s.opening.slice(2, 4)] }; };

/** The position a drill opens on, drawn small beside its button; the diagram is a second way in. Its square is kept
 *  while the position loads, so nothing moves. The button says the same, so this is hidden from screen readers. */
export default function NextBoard({ at, href, className = '' }: { at?: Shown; href: string; className?: string }) {
  const t = useT();
  const side = at?.fen.split(' ')[1] === 'b' ? 'black' : 'white';
  return (
    <div aria-hidden="true" className={className}>
      <Link href={href} tabIndex={-1} className="block no-underline">
        {at ? <Board key={at.fen} fen={at.fen} orientation={side} lastMove={at.last} interactive={false} announce={false} />
          : <Square />}
      </Link>
      <p className="mt-1 min-h-[1lh] text-center text-sm text-ink-soft">{at && t(`puzzles.board.caption.${side}`)}</p>
    </div>
  );
}
