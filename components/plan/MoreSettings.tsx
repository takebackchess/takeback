'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import { LoadFailed } from '@/components/ui';
import { loadPlanData } from '@/lib/plan/load';
import { TournamentForm, TournamentLine } from './Tournament';

/** What few people need, closed: tournaments, and the way to the training season. */
export function MoreSettings() {
  const t = useT();
  const [open, setOpen] = useState(false), [tick, setTick] = useState(0);
  const [data, setData] = useState<Pick<Awaited<ReturnType<typeof loadPlanData>>, 'tournament' | 'events'>>(), [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let alive = true;
    loadPlanData().then((d) => { if (alive) { setData(d); setError(''); } }, (e) => { if (alive) setError(String(e?.message ?? e)); });
    return () => { alive = false; };
  }, [open, tick]);

  return (
    <details data-testid="plan-more" className="c-boxed c-plan-more" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="min-h-11 cursor-pointer content-center text-lg font-bold">{t('plan.moreSettings')}</summary>
      <div className="min-h-40 space-y-4 pt-3">
        {error ? <LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => setTick((n) => n + 1)} /> : data && (
          <>
            <TournamentLine tour={data.tournament} far />
            <TournamentForm events={data.events} onChange={() => setTick((n) => n + 1)} />
          </>
        )}
        <p><Link className="link inline-flex min-h-11 items-center" href="/report#season-h">{t('plan.season')}</Link></p>
      </div>
    </details>
  );
}
