'use client';

import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { ROW_FIGURE } from '@/components/ui/Sheet';
import { SectionHead } from '@/components/ui/SectionHead';
import { HEAD_NOTE, PROGRAMME_HEAD } from './Programme';

// The wall chart's cells (components/overview/WeekChart.tsx): a row a day, ink rules above and below, soft ones
// between days, a column a round, minutes where the chart keeps its points. Only today's rounds are known by row:
// the other days keep their minutes and whether they counted as a session.
type Day = { day: string; ms: number; session: boolean };
type Round = { n: number; label: string; done: number; target: number };

/** This week as a chart: Monday to Sunday, today's day cell yellow (where you are), its rounds' counts in their columns
 *  (headed by the drill's name; on a phone by its number in today's list, the name kept for a screen reader), each day's minutes at the end; a day that counted as a session
 *  is bold ink and says so to a screen reader, the others light and soft. */
export function PlanWeek({ days, today, rounds, sessions, target }: { days: Day[]; today: string; rounds: Round[]; sessions: number; target: number }) {
  const t = useT();
  const locale = useLocale();
  return (
    <section aria-labelledby="week-h">
      <div className={PROGRAMME_HEAD}>
        <SectionHead id="week-h">{t('plan.week')}</SectionHead>
        <p data-testid="plan-week" className={HEAD_NOTE}>{t('plan.week.sessions', { done: sessions, count: target })}</p>
      </div>
      {/* fixed layout: the rounds share the width evenly, whatever their names (as the overview's week); one round
          doesn't stretch across the page. A phone heads them by number, so every column fits 375px in every language */}
      <table className="w-full table-fixed border-collapse border-y-[1.5px] border-ink text-center" style={{ maxWidth: `${11 + rounds.length * 10 + 4}rem` }}>
        <caption className="sr-only">{t('plan.week')}</caption>
        <thead>
          <tr className="text-xs text-ink-soft">
            <th scope="col" className="w-24 py-1.5 ps-3 sm:w-28 text-start align-bottom font-normal">{t('plan.week.day')}</th>
            {rounds.map((r, i) => (
              <th key={i} scope="col" className="px-2 py-1.5 align-bottom font-normal">
                <span aria-hidden="true" className="sm:hidden">{r.n}</span><span className="max-sm:sr-only">{r.label}</span>
              </th>
            ))}
            <th scope="col" className="w-12 px-2 py-1.5 align-bottom font-normal sm:w-16">{t('plan.week.min')}</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => {
            const on = d.day === today;
            return (
              <tr key={d.day} aria-current={on ? 'date' : undefined} className="border-t border-rule-soft dark:border-rule-strong">
                <th scope="row" className={`h-11 whitespace-nowrap ps-3 pe-2 text-start text-base font-bold ${on ? 'bg-now text-on-now' : ''}`}>
                  {on ? t('plan.lesson') : new Date(`${d.day}T12:00`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })}
                </th>
                {rounds.map((r, i) => (
                  <td key={i} className={`${ROW_FIGURE} border-s border-rule max-sm:text-lg dark:border-rule-strong`}>{on && r.done > 0 ? `${r.done}/${r.target}` : ''}</td>
                ))}
                <td className={`${ROW_FIGURE} border-s border-rule px-2 dark:border-rule-strong ${d.session ? '' : 'font-normal text-ink-soft'}`}>
                  {Math.round(d.ms / 60_000) || ''}
                  {d.session && <span className="sr-only">, {t('plan.week.session')}</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
