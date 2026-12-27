'use client';

import type { ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { ColourMark, DecidingMove, RESULT, useRowName } from '@/components/games/GameRow';
import { outcome } from '@/lib/games/filter';
import { useOpeningNames } from '@/components/openings/names';
import { displayName } from '@/lib/names';
import { points } from '@/lib/session';
import type { GameRow } from '@/lib/types';
import { BLANK, SHEET, SHEET_HEAD, SheetHead } from './parts';

/** A recent game: the move that decided it (the biggest drop not held back for your own review) and the time it got. */
export type Recent = { game: GameRow; held: boolean; opening: string; move?: { ply: number; san: string; fen: string; uci: string; ms?: number } };
const PTS = { win: 1, draw: 0.5, loss: 0 } as const;

/** The last few games as a sheet, drawn as /games draws a game: your result (a loss's 0 stays ink: a loss is not a
 *  miss), your colour, the opponent, and the deciding move in the coach's red ring with its time. The row opens the
 *  review on that move. */
export default function RecentGames({ recent, actions, blank }: { recent: Recent[]; actions?: ReactNode; blank?: ReactNode /* the blank sheet's first row: what to do */ }) {
  const t = useT();
  const named = useOpeningNames();
  const rowName = useRowName();
  return (
    <section aria-labelledby="recent-h">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <SheetHead id="recent-h">{t('today.recent')}</SheetHead>
        {actions}
      </div>
      <table data-testid="overview-recent" className={SHEET}>
        <caption className="sr-only">{t('today.recent')}</caption>
        <thead>
          <tr className={SHEET_HEAD}>
            <th scope="col" className="w-14 py-2 text-center font-normal">{t('overview.recent.result')}</th>
            <th scope="col" className="w-6 py-2"><span className="sr-only">{t('games.col.colour')}</span></th>
            <th scope="col" className="py-2 text-start font-normal">{t('overview.recent.opponent')}</th>
            <th scope="col" className="py-2 text-end font-normal">{t('overview.recent.move')}</th>
          </tr>
        </thead>
        <tbody>
          {recent.map(({ game, held, opening, move }) => {
            const out = outcome(game);
            const name = displayName(game.userColor === 'white' ? game.black : game.white, t);
            return (
              <tr key={game.id} className="relative border-t border-rule-soft focus-within:bg-surface-2 has-[a:hover]:bg-surface-2">
                <td className={`py-2.5 text-center ${RESULT}`}>
                  {out ? <><span aria-hidden="true">{points(PTS[out])}</span><span className="sr-only">{t(`games.filter.${out}`)}</span></> : <span aria-hidden="true">*</span>}
                </td>
                <td className="py-2.5"><ColourMark color={game.userColor} /></td>
                <th scope="row" className="py-2.5 pe-3 text-start font-normal">
                  <Link href={`/games/${encodeURIComponent(game.id)}${move ? `?ply=${move.ply}` : ''}`} aria-label={rowName(game, held ? undefined : move?.san)}
                    className="text-base font-bold text-ink no-underline [overflow-wrap:anywhere] after:absolute after:inset-0"><bdi>{name}</bdi></Link>
                  {opening && <span className="block text-sm text-ink-soft [overflow-wrap:anywhere] hyphens-auto">{named(opening)}</span>}
                </th>
                <td className="py-2.5 text-end [&>span]:justify-end">
                  {held ? <span className="text-sm text-ink-soft">{t('games.selfFirst')}</span>
                    : move ? (
                      <DecidingMove san={move.san} ms={move.ms} />
                    ) : <span className="text-sm text-ink-soft">{t('games.turned.none')}</span>}
                </td>
              </tr>
            );
          })}
          {!recent.length && BLANK.map((on, i) => <tr key={i} aria-hidden={i > 0 || undefined} className={`h-11 border-t border-rule-soft ${on}`}><td colSpan={4} className="px-3 text-on-now">{i === 0 && blank}</td></tr>)}
        </tbody>
      </table>
    </section>
  );
}
