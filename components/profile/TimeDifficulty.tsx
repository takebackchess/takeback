'use client';

import { CELLS, type ClockCells } from '@/lib/clock';
import { timeTable } from '@/lib/difficulty';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { ROW_CELLS, ROW_FIGURE, COL_HEAD, Sheet } from '@/components/ui/Sheet';

// Did the time go where the positions were hard: the four cells of lib/clock.ts, read by lib/difficulty.ts.
export default function TimeDifficulty({ cells }: { cells: ClockCells }) {
  const t = useT();
  const fmt = useFormat();
  const table = timeTable(cells);
  return (
    <div data-testid="time-difficulty" className="space-y-3">
      <p className="max-w-[40rem] text-sm text-ink-soft">{t('profile.pace.lead')}</p>
      <div role="region" aria-label={t('profile.pace.title')} tabIndex={0} className="overflow-x-auto">
        <Sheet className="max-w-[40rem] text-start">
          <caption className="sr-only">{t('profile.pace.title')}</caption>
          <thead><tr>
            <th scope="col" className={`${COL_HEAD} text-start`}>{t('profile.pace.kind')}</th>
            <th scope="col" className={`${COL_HEAD} text-end`}>{t('profile.clock.moves')}</th>
            <th scope="col" className={`${COL_HEAD} text-end max-sm:hidden`}>{t('profile.clock.avg')}</th>
            <th scope="col" className={`${COL_HEAD} text-end`}>{t('profile.clock.errors')}</th>
          </tr></thead>
          <tbody>
            {CELLS.map((k) => {
              const c = table[k];
              return (
                <tr key={k} className={ROW_CELLS}>
                  <th scope="row" className="py-2 text-start font-medium">{t(`profile.pace.${k}`)}</th>
                  <td className={`${ROW_FIGURE} text-end font-normal!`}>{fmt.number(c.moves)}</td>
                  <td className={`${ROW_FIGURE} text-end font-normal! max-sm:hidden`}>{c.moves ? t('profile.seconds', { n: Math.round(c.totalMs / c.moves / 1000) }) : '—'}</td>
                  {/* a rate only from MIN_MOVES moves, with its range; fewer say nothing yet */}
                  {c.rate === undefined || !c.range ? <td className="text-end text-sm text-ink-soft">{c.moves ? t('profile.pace.early') : '—'}</td> : (
                    <td className={`${ROW_FIGURE} text-end`}>{fmt.percent(c.rate)}
                      <span className="block font-sans text-sm font-normal text-ink-soft"><bdi>{fmt.percentRange(...c.range)}</bdi></span>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </Sheet>
      </div>
    </div>
  );
}
