'use client';

import { useState } from 'react';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { PREFS_EVENT } from '@/components/prefs/PrefsProvider';
import { Button, ButtonLink } from '@/components/ui';
import { queue } from '@/lib/analysis/queue';
import type { Calibration } from '@/lib/import/calibrate';
import { importChesscom, importLichess } from '@/lib/import/fetch';
import { errorLine } from '@/lib/saving';
import type { Usernames } from '@/lib/settings';

const MAX_FETCH = 300; // the /import form's cap: a smaller one would leave a gap the next since-import never fills

/** "Fetch new games": the games since the last import, for the names already saved; without one it leads to Import.
 *  The button and what came of it, for a page to place. */
export function useFetchNew(names: Usernames | undefined, variant: 'quiet' | 'secondary', onDone?: () => void) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [calibrated, setCalibrated] = useState<Calibration>(); // the level a first fetch set from your ratings
  const { lichess, chesscom } = names ?? {};
  const fetchNew = async () => {
    setBusy(true);
    setStatus(t('import.importing'));
    const runs = await Promise.allSettled([
      lichess && importLichess({ username: lichess, max: MAX_FETCH }, setStatus, t),
      chesscom && importChesscom({ username: chesscom, max: MAX_FETCH }, setStatus, t),
    ]);
    const added = runs.reduce((n, r) => n + (r.status === 'fulfilled' && r.value ? r.value.added : 0), 0);
    const errors = runs.flatMap((r) => (r.status === 'rejected' ? [r.reason instanceof TypeError ? t('import.unreachable') : errorLine(r.reason)] : []));
    if (added) queue.start();
    const set = runs.flatMap((r) => (r.status === 'fulfilled' && r.value && r.value.calibrated ? [r.value.calibrated] : []))[0];
    if (set) { setCalibrated(set); window.dispatchEvent(new Event(PREFS_EVENT)); } // a first fetch set the level: say so
    setStatus([added ? t('today.fetched', { count: added }) : errors.length ? '' : t('import.noNew'), ...errors].filter(Boolean).join('. '));
    setBusy(false);
    onDone?.();
  };
  return {
    button: names && (lichess || chesscom
      ? <Button variant={variant} onClick={fetchNew} disabled={busy}>{t('today.fetch')}</Button>
      : <ButtonLink variant={variant} href="/import">{t('today.fetch')}</ButtonLink>),
    note: <>
      <p aria-live="polite" data-testid="fetch-status" className="mt-2 min-h-6 text-sm text-ink-soft">{status}</p>
      {calibrated && (
        <p data-testid="fetch-calibrated" className="text-sm text-ink-soft">
          <T k="import.calibrated" vars={{ level: t(`settings.level.${calibrated.level}`), rating: calibrated.rating }}
            components={{ link: (s) => <Link href="/settings" className="underline underline-offset-4">{s}</Link> }} />
        </p>
      )}
    </>,
  };
}
