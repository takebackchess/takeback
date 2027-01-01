'use client';

import { useLocale, useT } from '@/components/i18n/I18nProvider';
import type { WeekRow } from '@/lib/home/season';
import { RUSHED_MS, SESSION_SIZE, clock, points, scoreOf, type Round } from '@/lib/session';

// The cell drawing is copied from components/home/Session.tsx Crosstable (the end screen's week), which this page may
// not change: here every day of the week has a row, played or not, and an unplayed day's points stay blank; a day
// with no rounds but time on the plan says its minutes (462).
// Unify the two with the shared sheet primitives later.
const FIGURE = 'font-num font-bold leading-none';
const verdict = (r: Round) => `home.session.verdict.${r.pts === 1 ? 'found' : r.pts ? 'half' : 'missed'}` as const;

/** The week as a wall chart: a row a day, Monday to Sunday, a column a round (1, ½, 0 over its time), points at the
 *  end. Today's day cell is yellow: where you are. Ink rules above and below, soft ones between. */
export default function WeekChart({ rows, today }: { rows: WeekRow[]; today: string }) {
  const t = useT();
  const locale = useLocale();
  const cols = Math.max(SESSION_SIZE, ...rows.map((r) => r.rounds.length));
  return (
    <section aria-labelledby="week-h">
      <h2 id="week-h" className="font-display text-section font-bold">{t('overview.week')}</h2>
      <div className="relative mt-4 overflow-x-auto">
        <table data-testid="overview-week" className="w-full sm:min-w-[34rem] border-collapse border-y-[1.5px] border-ink text-center">
          <caption className="sr-only">{t('home.session.week')}</caption>
          <thead>
            <tr className="text-xs text-ink-soft">
              <th scope="col" className="py-1.5 ps-3 text-start font-normal">{t('overview.day')}</th>
              {Array.from({ length: cols }, (_, i) => <th key={i} scope="col" className="w-[9%] font-normal">{i + 1}</th>)}
              <th scope="col" className="sticky end-0 w-[9%] bg-paper px-1 sm:px-2 font-normal">{t('home.session.pts')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const on = row.day === today;
              return (
                <tr key={row.day} aria-current={on ? 'date' : undefined} className="border-t border-rule-soft dark:border-rule-strong">
                  <th scope="row" className={`h-11 whitespace-nowrap ps-3 pe-2 text-start text-base font-bold ${on ? 'bg-now text-on-now' : ''}`}>
                    {on ? t('home.session.today') : new Date(`${row.day}T12:00`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })}
                  </th>
                  {!row.rounds.length && row.min > 0 ? <td colSpan={cols} className="border-s border-rule px-3 text-start dark:border-rule-strong">{t('plan.day.min', { minutes: row.min })}</td> : Array.from({ length: cols }, (_, i) => {
                    const r = row.rounds[i];
                    return (
                      <td key={i} className="border-s border-rule py-1.5 dark:border-rule-strong">
                        {r && (
                          <>
                            <span className="sr-only">{t(verdict(r))}, </span>
                            <span aria-hidden="true" className={`${FIGURE} block text-[1.375rem] sm:text-[1.75rem] ${r.pts ? '' : 'text-danger'}`}>{points(r.pts)}</span>
                            <span className={`text-xs ${r.ms < RUSHED_MS ? 'font-bold text-danger' : 'text-ink-soft'}`}>{clock(r.ms)}</span>
                          </>
                        )}
                      </td>
                    );
                  })}
                  <td className={`${FIGURE} sticky end-0 border-s border-rule bg-paper px-1 dark:border-rule-strong text-[1.375rem] sm:px-2 sm:text-[1.75rem]`}>{row.rounds.length ? points(scoreOf(row.rounds)) : ''}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-ink-soft">{t('home.session.half')}</p>
    </section>
  );
}
