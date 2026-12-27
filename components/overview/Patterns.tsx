'use client';

import Link from '@/components/LocaleLink';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { verbOf } from '@/lib/spots';
import type { Spot } from '@/lib/home/blindSpots';
import type { Cell } from '@/lib/home/season';
import { trainHref } from '@/lib/puzzles/targets';
import type { ReactNode } from 'react';
import { T } from '@/components/i18n/T';
import { COL_HEAD, ROW_FIGURE } from '@/components/ui/Sheet';
import { BLANK, SHEET, SHEET_HEAD, SheetHead } from './parts';

type Game = { id: string; date: number; undated?: boolean };

const PHONE_GAMES = 4; // the newest games that fit beside a wrapped pattern name at 375px

/** A game's figure in a pattern's row: bare and condensed in a 25px square, no box, so
 *  twenty columns sit side by side beside a one-line name at 1440; red 0 missed, 1 handled, blank it did not come up. */
const GAME_CELL = 'size-6.25 min-w-6.25 max-[22.4rem]:w-5 max-[22.4rem]:min-w-5 p-0 text-center font-num text-[1.0625rem] leading-none font-bold';
/** A game's column head: COL_HEAD, narrow, the month's line above the day's. */
const GAME_HEAD = `${COL_HEAD} w-6.25 min-w-6.25 max-[22.4rem]:w-5 max-[22.4rem]:min-w-5 px-0! text-center`;

const month = (d: number) => new Date(d).getFullYear() * 12 + new Date(d).getMonth();
const day = (g: Game) => (g.undated ? NaN : new Date(g.date).setHours(0, 0, 0, 0));

/** The game columns' heads: one a day, spanning that day's games, so two games on the 14th read "14" once, not
 *  "14 14"; `start` (the first column a phone shows) opens a head of its own. An undated game is always its own. */
function dayHeads(games: Game[], start = 0): { i: number; n: number }[] {
  const heads: { i: number; n: number }[] = [];
  games.forEach((g, i) => {
    const h = heads.at(-1);
    if (h && i !== start && day(g) === day(games[h.i])) h.n++;
    else heads.push({ i, n: 1 });
  });
  return heads;
}

/** A game's column head on one line, its day; the month stands over the first game of each month, centred over the
 *  day as one stacked date (a short month fits a column's width; and over `start`, the first column a phone shows,
 *  on a phone only). An undated game (its date is the import's) is "—". */
function GameHead({ games, i, start }: { games: Game[]; i: number; start?: number }) {
  const fmt = useFormat();
  const g = games[i], p = games[i - 1];
  if (g.undated) return <><span aria-hidden="true" className="block h-4" />{'—'}</>;
  const turn = !p || p.undated || month(p.date) !== month(g.date);
  return <>
    <span aria-hidden="true" className={`block h-4 whitespace-nowrap text-center text-[0.6875rem] leading-4 ${turn ? '' : 'md:invisible'}`}>
      {turn || i === start ? fmt.date(g.date, { month: 'short' }) : ''}
    </span>
    <span aria-hidden="true" className="font-num text-sm max-[22.4rem]:text-[0.6875rem]">{fmt.date(g.date, { day: 'numeric' })}</span>
    <span className="sr-only">{fmt.dayMonth(g.date)}</span>
  </>;
}

/** "1 of 2": the figures in the score face, the word small, so it never reads as a half point. */
function MissedOf({ missed, of }: { missed: number; of: number }) {
  return <span className="text-sm text-ink-soft"><T k="profile.cross.of" vars={{ missed, count: of }} components={{ b: (s) => <span className={`${ROW_FIGURE} text-ink`}>{s}</span> }} /></span>;
}

/** You against your patterns: a row a blind spot (worst first, as home and the plan rank them), a column a recent game
 *  where one came up: 1 handled, red 0 missed, blank it did not come up; then the misses over all your games, as the profile counts them. */
export default function Patterns({ spots, early, games, cells, note, blank }: {
  early?: boolean /* too few games to call any of them a blind spot */;
  spots: Spot[]; games: Game[]; cells: Cell[][]; note?: string /* a sheet with no rows says why */;
  blank?: ReactNode /* the blank sheet's first row: what to do to fill it */;
}) {
  const t = useT();
  const start = games.length - PHONE_GAMES;
  const hide = (i: number) => (i < start ? 'max-md:hidden' : '');
  return (
    <section aria-labelledby="spots-h">
      <SheetHead id="spots-h">{t(early ? 'today.spots.early' : 'today.spots')}</SheetHead>
      <table data-testid="overview-spots" className={SHEET}>
        <caption className="sr-only">{t('overview.spots.caption')}</caption>
        <thead>
          <tr className={SHEET_HEAD}>
            {/* the name takes the room left over, so the games stay a tight block beside the Missed figure */}
            <th scope="col" className="w-full py-2 pe-3 text-start align-bottom font-normal">{t('overview.spots.pattern')}</th>
            {dayHeads(games, start).map(({ i, n }) => <th key={games[i].id} scope="col" colSpan={n} className={`${GAME_HEAD} ${hide(i)}`}><GameHead games={games} i={i} start={start} /></th>)}
            <th scope="col" className="w-16 py-2 text-end align-bottom font-normal hyphens-auto">{t('overview.spots.missed')}</th>
          </tr>
        </thead>
        <tbody>
          {spots.map((s, n) => {
            const href = trainHref(s.tag), name = t(`tag.${s.tag}`);
            return (
              <tr key={s.tag} className="relative border-t border-rule-soft focus-within:bg-surface-2 has-[a:hover]:bg-surface-2">
                <th scope="row" className="py-2.5 pe-3 text-start text-base font-bold [overflow-wrap:anywhere] hyphens-auto max-[22.4rem]:pe-0 max-[22.4rem]:text-[0.8125rem]">
                  {/* the link takes its row, as a recent game's does: a 44px target */}
                  {href ? <Link href={href} className="text-ink no-underline after:absolute after:inset-0 after:content-['']">{name}</Link> : name}
                </th>
                {cells[n].map((c, i) => (
                  <td key={games[i].id} className={`${GAME_CELL} ${c === 0 ? 'text-danger' : ''} ${hide(i)}`}>
                    {c !== undefined && <><span aria-hidden="true">{c}</span><span className="sr-only">{t(c ? 'overview.spots.handled' : 'overview.spots.missed')}</span></>}
                  </td>
                ))}
                <td className="whitespace-nowrap ps-2 text-end">
                  <span aria-hidden="true"><MissedOf missed={s.missed} of={s.games} /></span>
                  <span className="sr-only">{t('today.spots.missed', { verb: t(`profile.verb.${verbOf(s.tag)}`), missed: s.missed, games: s.games })}</span>
                </td>
              </tr>
            );
          })}
          {/* nothing analysed yet: the blank sheet; analysed with nothing missed: one row that says so */}
          {!spots.length && (note
            ? <tr className="border-t border-rule-soft"><td colSpan={2} className="py-2.5 text-ink-soft">{note}</td></tr>
            : BLANK.map((on, i) => <tr key={i} aria-hidden={i > 0 || undefined} className={`h-11 border-t border-rule-soft ${on}`}><td colSpan={2} className="px-3 text-on-now">{i === 0 && blank}</td></tr>))}
        </tbody>
      </table>
      {!(note && !spots.length) && <p className="mt-2 text-xs text-ink-soft">{note ?? t('overview.spots.caption')}</p>}
    </section>
  );
}
