'use client';

import type { ClockGroup, ClockSplit as Split } from '@/lib/clock';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { ROW_CELLS, ROW_FIGURE, COL_HEAD, Sheet } from '@/components/ui/Sheet';

const secs = (g: ClockGroup) => Math.round(g.totalMs / g.moves / 1000);

/** Critical moves against routine ones: how many, how long you took, how often they went wrong. */
export default function ClockSplit({ split: { critical, routine } }: { split: Split }) {
  const t = useT();
  const fmt = useFormat();
  return (
    <div className="space-y-3">
      <p className="max-w-[40rem] text-sm text-ink-soft">{t('profile.clock.lead')}</p>
      <div role="region" aria-label={t('profile.clock.title')} tabIndex={0} className="overflow-x-auto">
        <Sheet className="max-w-[40rem] text-start">
          <caption className="sr-only">{t('profile.clock.title')}</caption>
          <thead><tr>
            <th scope="col" className={`${COL_HEAD} text-start`}>{t('profile.clock.kind')}</th>
            <th scope="col" className={`${COL_HEAD} text-end`}>{t('profile.clock.moves')}</th>
            <th scope="col" className={`${COL_HEAD} text-end`}>{t('profile.clock.avg')}</th>
            <th scope="col" className={`${COL_HEAD} text-end`}>{t('profile.clock.errors')}</th>
          </tr></thead>
          <tbody>
            {([['critical', critical], ['routine', routine]] as const).map(([k, g]) => (
              <tr key={k} className={ROW_CELLS}>
                <th scope="row" className="text-start font-medium">{t(`profile.clock.${k}`)}</th>
                <td className={`${ROW_FIGURE} text-end font-normal!`}>{fmt.number(g.moves)}</td>
                <td className={`${ROW_FIGURE} text-end font-normal!`}>{g.moves ? t('profile.seconds', { n: secs(g) }) : '—'}</td>
                <td className={`${ROW_FIGURE} text-end`}>{g.moves ? fmt.percent(g.errors / g.moves) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </Sheet>
      </div>
      {critical.errors > 0 && <p data-testid="clock-summary" className="text-sm">{t('profile.clock.fast', { fast: critical.fastErrors, errors: critical.errors })}</p>}
    </div>
  );
}
