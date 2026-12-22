'use client';

import type { ReactNode } from 'react';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { San } from '@/components/chess/San';
import { Circled, Twice } from '@/components/ui/Pen';
import { ROW_FIGURE } from '@/components/ui/Sheet';
import { RUSHED_MS, clock } from '@/lib/session';
import { outcome } from '@/lib/games/filter';
import { displayName } from '@/lib/names';
import type { GameRow as Game } from '@/lib/types';

// One game row's marks, the same on /games and the overview's recent games.

/** The piece colour you had, the same in both schemes: White a light square, Black a solid dark one; both in a
 *  mid outline, so on the dark paper Black (lifted to a dark grey) never sinks into the page. */
export function ColourMark({ color }: { color: 'white' | 'black' }) {
  const t = useT();
  return <span role="img" aria-label={t(`games.color.${color}`)}
    className={`block size-3.5 border-[1.5px] border-ink-soft ${color === 'white' ? 'bg-white' : 'bg-[light-dark(#10231a,#56665c)]'}`} />;
}

/** A whole-row link's name: the players, your result, the date and the deciding move when the row shows one, so two
 *  games against one opponent never sound alike. */
export function useRowName() {
  const t = useT();
  const fmt = useFormat();
  return (g: Game, move?: string) => {
    const out = outcome(g);
    return [t('games.vs', { white: displayName(g.white, t), black: displayName(g.black, t) }), out && t(`games.filter.${out}`),
      !g.undated && fmt.day(g.date), move && t('games.row.move', { move })].filter(Boolean).join(', ');
  };
}

/** Your result as a bare figure (1, ½, 0), no box; the words for screen readers. */
export const RESULT = 'font-num text-[1.75rem] font-bold leading-none';

/** The move a game turned on, ringed in the red pen, then its time, struck twice when it was under the rush line.
 *  18px, so the figurine reads at a glance. `children`: words for screen readers after the move. */
export function DecidingMove({ san, ms, children }: { san: string; ms?: number; children?: ReactNode }) {
  const t = useT();
  const rushed = ms !== undefined && ms < RUSHED_MS;
  return (
    <span className="inline-flex items-baseline gap-4 whitespace-nowrap">
      <Circled><span className="text-lg font-bold [&_.fig]:ms-[0.08em]"><San>{san}</San></span></Circled>
      {children}
      {ms !== undefined && <span className={ROW_FIGURE}>{rushed ? <Twice>{clock(ms)}</Twice> : clock(ms)}{rushed && <span className="sr-only"> {t('games.turned.rushed')}</span>}</span>}
    </span>
  );
}
