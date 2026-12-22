'use client';

import { useEffect, useRef, useState } from 'react';
import { keepOffline, offlinePlan, offlineStatus, removeOffline } from '@/lib/pwa/offline';
import { Button } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import type { MsgKey } from '@/lib/i18n/t';

type Plan = Awaited<ReturnType<typeof offlinePlan>>;
type Status = Awaited<ReturnType<typeof offlineStatus>>;

// Ruling 4: save the shards you are likely to need, so puzzles work offline. State lives in Cache Storage.
export default function OfflinePuzzles({ rating, themes }: { rating: number; themes: string[] }) {
  const t = useT();
  const fmt = useFormat();
  // rounded up to a tenth, at least 0.1: a shard is ~0.05 MB and "0.0 MB" reads as nothing
  const mb = (bytes: number) => t('puzzles.offline.mb', { size: fmt.number(Math.max(1, Math.ceil(bytes / 1e5)) / 10, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
  const [plan, setPlan] = useState<Plan | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [message, setMessage] = useState(''); // progress or an error; wins over the saved summary
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const supported = typeof caches !== 'undefined';
  const themeKey = themes.join();

  useEffect(() => {
    if (!supported) return;
    let alive = true;
    Promise.all([offlinePlan(rating, themeKey ? themeKey.split(',') : []), offlineStatus()]).then(([p, s]) => {
      if (alive) { setPlan(p); setStatus(s); }
    }, (e) => alive && setMessage(t('puzzles.offline.checkFailed', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [supported, rating, themeKey, tick, t]);

  const statusRef = useRef<HTMLParagraphElement>(null);
  if (!supported) return null;

  async function run(job: () => Promise<void>, failed: MsgKey) {
    setBusy(true);
    try { await job(); } catch (e) { setMessage(t(failed, { error: (e as Error).message })); }
    setBusy(false);
    setTick((t) => t + 1);
    statusRef.current?.focus(); // the button that was pressed may disappear

  }
  const keep = () => run(() => keepOffline(plan!.files, (done, total, bytes) => setMessage(t('puzzles.offline.progress', { done, total, size: mb(bytes) }))), 'puzzles.offline.saveFailed');
  const remove = () => run(async () => { await removeOffline(); setMessage(''); }, 'puzzles.offline.removeFailed');

  const summary = !status ? '' : plan && status.files && !plan.missing.length
    ? t('puzzles.offline.ready', { size: mb(status.bytes) })
    : status.files
    ? t('puzzles.offline.saved', { count: status.files, size: mb(status.bytes) })
    : t('puzzles.offline.none');

  return (
    // the hub's last row (app/[locale]/puzzles): its name, what is kept, and the one action
    <section aria-labelledby="offline" className="border-t border-rule-soft py-2.5 lg:grid lg:grid-cols-[18rem_minmax(0,1fr)] lg:items-baseline lg:gap-x-4">
      <h2 id="offline" className="font-bold">{t('puzzles.offline.title')}</h2>
      <div className="text-sm">
        <p ref={statusRef} tabIndex={-1} role="status" className="min-h-[1lh] outline-none">{message || summary}</p>
        <p className="max-w-[40rem] text-ink-soft">{t('puzzles.offline.blurb')}</p>
        {/* the row is there before the plan is, so what follows the list doesn't move */}
        <div className="mt-1 flex min-h-11 flex-wrap items-center gap-x-5">
          {plan && (
          <>
            {plan.missing.length > 0 && (
              <>
                <Button variant="quiet" disabled={busy} onClick={keep}>{t('puzzles.offline.keep')}</Button>
                <span className="text-ink-soft">{t('puzzles.offline.estimate', { size: mb(plan.bytes), missing: plan.missing.length, total: plan.files.length })}</span>
              </>
            )}
            {!!status?.files && <Button variant="quiet" className="text-danger" disabled={busy} onClick={remove}>{t('puzzles.offline.remove')}</Button>}
          </>
          )}
        </div>
      </div>
    </section>
  );
}
