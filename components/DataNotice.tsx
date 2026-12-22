'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { useFormat, useLocale, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import Link from '@/components/LocaleLink';
import { Button } from '@/components/ui';
import { gamesAtRisk, LAST_BACKUP_KEY } from '@/lib/backup';
import { LAST_SYNC_KEY, readSyncResult, SYNC_EVENT, unreachableSince, type SyncError } from '@/lib/sync';
import { localeHref, splitLocale } from '@/lib/i18n/config';
import type { MsgKey } from '@/lib/i18n/t';

// 'offline' retries on its own and 'unavailable' (no accounts on this server) has no fix: neither is shown;
// 'unreachable' shows once it has lasted a few syncs (unreachableSince), on every page
type Shown = 'signin' | 'size' | 'store' | 'newer';
const SHOWN: SyncError[] = ['signin', 'size', 'store', 'newer'] satisfies Shown[];
type Notice = { kind: Shown } | { kind: 'stale'; games: number } | { kind: 'unreachable'; time: string };
const PAGES = new Set(['/', '/plan']);
/** Until when "Not now" hides the backup reminder (ms). Failed syncs are never hidden. */
const SNOOZE_KEY = 'blindspot:backupSnooze';
const SNOOZE_DAYS = 7;
const read = (k: string) => { try { return Date.parse(localStorage.getItem(k) ?? '') || 0; } catch { return 0; } };

/** One line on Home and Plan when your data is at risk: the last sync failed, or 10+ games have sat here two weeks
 *  with neither a sync nor a backup; on every page when the sync server has been unreachable for a while. It names the
 *  reason and the fix. Mounted once in the locale layout, after the page's content, so its late arrival never pushes
 *  the page down; it picks pages by path. */
export default function DataNotice() {
  const t = useT();
  const fmt = useFormat();
  const [locale, here] = [useLocale(), splitLocale(usePathname())[1]];
  const on = PAGES.has(here);
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let alive = true;
    const check = async () => {
      const now = Date.now();
      const r = readSyncResult();
      const since = unreachableSince(r);
      if (since) {
        // the time alone today, with the day before that; formatted here, on the client
        const d = new Date(since);
        const today = d.toDateString() === new Date(now).toDateString();
        return setNotice({ kind: 'unreachable', time: fmt.date(d, today ? { timeStyle: 'short' } : { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) });
      }
      if (!on) return setNotice(null);
      const failed = r?.error && SHOWN.includes(r.error) ? r.error as Shown : undefined;
      // a sync that had no room for the oldest games is no copy of them: only a backup is
      const games = failed || read(SNOOZE_KEY) > now ? 0 : await gamesAtRisk(Math.max(read(LAST_BACKUP_KEY), r?.left ? 0 : read(LAST_SYNC_KEY)), now).catch(() => 0);
      if (alive) setNotice(failed ? { kind: failed } : games ? { kind: 'stale', games } : null);
    };
    void check();
    window.addEventListener(SYNC_EVENT, check);
    return () => { alive = false; window.removeEventListener(SYNC_EVENT, check); };
  }, [on, fmt]);

  if (!notice || (!on && notice.kind !== 'unreachable')) return null; // a page notice left from the last page
  const snooze = () => {
    try { localStorage.setItem(SNOOZE_KEY, new Date(Date.now() + SNOOZE_DAYS * 864e5).toISOString()); } catch { /* storage blocked: hidden for this visit */ }
    setNotice(null);
  };
  const backup = (s: string) => <Link href="/settings#backup-h" className="link">{s}</Link>;
  // API routes and a reload: full navigations, so plain links
  const self = localeHref(locale, here);
  const signIn = `/api/auth/lichess?back=${encodeURIComponent(self)}`;
  const link = notice.kind === 'signin' ? (s: string) => <a href={signIn} className="link">{s}</a>
    : notice.kind === 'newer' ? (s: string) => <a href={self} className="link">{s}</a>
    : backup;
  return (
    <div role="status" data-testid="data-notice" className="flex flex-wrap items-center gap-x-4 border-t border-rule px-4 py-2 text-sm sm:px-6">
      <p><T k={`notice.${notice.kind}` as MsgKey} vars={notice.kind === 'stale' ? { count: notice.games } : notice.kind === 'unreachable' ? { time: notice.time } : undefined} components={{ link }} /></p>
      {notice.kind === 'stale' && <Button variant="quiet" onClick={snooze}>{t('notice.notNow')}</Button>}
    </div>
  );
}
