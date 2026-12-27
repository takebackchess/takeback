'use client';

import { adoptLichessName } from '@/lib/settings';
import { useEffect, useState } from 'react';
import { Button, buttonClass } from '@/components/ui';
import { Section } from '@/components/settings/Section';
import { GroupHead, NOTE, Row } from '@/components/settings/Entry';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { adoptAccount, deleteSynced, LAST_SYNC_KEY, noteSync, readSyncResult, syncHold, syncNow } from '@/lib/sync';
import { storedDate } from '@/lib/backup';
import Link from '@/components/LocaleLink';
import type { MsgKey } from '@/lib/i18n/t';

export type Session = { available: boolean; user: { id: string; name: string } | null; key?: boolean /* asked for: the server keeps this account's Lichess key */; unknown?: true /* no answer: signed in or not */ };

export async function getSession(key = false): Promise<Session> {
  try {
    const r = await fetch(`/api/auth/session${key ? '?key=1' : ''}`, { cache: 'no-store' });
    return r.ok ? ((await r.json()) as Session) : { available: false, user: null, unknown: true };
  } catch {
    return { available: false, user: null, unknown: true };
  }
}

const ERRORS = ['signin', 'unavailable', 'size', 'store', 'newer'];
const NEAR_FULL = 0.8;

/** Optional account: sign in with Lichess to keep your data in step between devices. */
export default function AccountPanel() {
  const t = useT();
  const fmt = useFormat();
  const [s, setS] = useState<Session | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [at, setAt] = useState<string | null>(null);
  const [used, setUsed] = useState<number>(); // the share of the sync limit the last upload took
  const [left, setLeft] = useState(0); // the oldest games it had no room for
  const [hold, setHold] = useState<ReturnType<typeof syncHold>>(null); // why this device doesn't sync on its own

  useEffect(() => {
    // signed in with Lichess: that account becomes the one to import from, unless another was set
    void getSession().then((v) => {
      setS(v);
      if (!v.user) return;
      setHold(syncHold(v.user.id));
      void adoptLichessName(v.user.name).catch(() => {});
    });
    setAt(storedDate(LAST_SYNC_KEY)); // eslint-disable-line react-hooks/set-state-in-effect -- read once from storage after mount
    const last = readSyncResult();
    setUsed(last?.used);
    setLeft(last?.left ?? 0);
    // the result of a sign-in comes back in the address
    const q = new URLSearchParams(window.location.search).get('account');
    if (q === 'failed' || q === 'unavailable' || q === 'signedin') {
      setMessage(t(`account.${q}`));
      const u = new URL(window.location.href);
      u.searchParams.delete('account');
      window.history.replaceState(null, '', u);
    }
  }, [t]);

  const run = async (job: () => Promise<string>) => {
    setBusy(true);
    setMessage('');
    try { setMessage(await job()); } catch (e) {
      const m = (e as Error).message;
      if (m === 'account') setHold('stale'); // signed in as someone else in another tab: the notice says so
      else setMessage(t(`account.error.${ERRORS.includes(m) ? m : 'store'}` as MsgKey));
    }
    setBusy(false);
  };
  const id = s?.user?.id ?? '';
  // a sync by hand turns syncing back on; after another account's sync here, it first hands this device to this one
  const sync = (wipe?: boolean) => run(async () => {
    if (wipe !== undefined) await adoptAccount(id, wipe);
    setHold(null);
    const r = await syncNow(id);
    setAt(r.at);
    setUsed(r.used);
    setLeft(r.left);
    return t('account.synced', { n: r.added });
  });
  const signOut = () => run(async () => {
    await fetch('/api/auth/session', { method: 'DELETE' });
    noteSync(null); // on purpose: no "sign in again" notice; the other panels look again
    setS((x) => (x ? { ...x, user: null } : x));
    return t('account.signedOut');
  });
  const forget = () => {
    if (!window.confirm(t('account.deleteConfirm'))) return;
    void run(async () => { await deleteSynced(id); try { localStorage.removeItem(LAST_SYNC_KEY); } catch { /* blocked */ } noteSync(null); setAt(null); setUsed(undefined); setLeft(0); setHold(syncHold(id)); return t('account.deleted'); });
  };
  const back = typeof window === 'undefined' ? '/settings' : window.location.pathname;
  // an API route, not a page: a full navigation to Lichess and back, so no locale-aware Link
  const signIn = `/api/auth/lichess?back=${encodeURIComponent(back)}`;

  // short points at body size and ink, not one small grey paragraph (round 13)
  const privacy = s?.available && (
    <div className="space-y-2 pt-1 text-base text-ink">
      <ul className="list-disc space-y-1.5 ps-5">
        {(['name', 'key', 'copy', 'stored', 'links'] as const).map((k) => <li key={k}>{t(`account.privacy.${k}`)}</li>)}
      </ul>
      <p><Link href="/about#where-h" className="link">{t('about.where.link')}</Link></p>
    </div>
  );
  const syncNote = at ? t('account.lastSync', { when: fmt.day(Date.parse(at)) + ' ' + new Date(at).toLocaleTimeString(document.documentElement.lang, { hour: '2-digit', minute: '2-digit' }) }) : t('account.neverSynced');

  return (
    <Section aria-labelledby="account-h" data-testid="account">
      <GroupHead id="account-h" aside={<p role="status" className={NOTE}>{message}</p>}>{t('account.title')}</GroupHead>
      {!s ? <Row label={t('account.row.lichess')}><p className="text-ink-soft">{t('home.loading')}</p></Row>
        : !s.available ? <Row label={t('account.row.lichess')}><p className="text-ink-soft">{t(s.unknown ? 'share.error.failed' : 'account.notSetUp')}</p></Row>
        : !s.user ? (
          <Row label={t('account.row.lichess')} note={<><p>{t('account.lead')}</p>{privacy}</>}>
            <a className={buttonClass('secondary')} href={signIn}>{t('account.signIn')}</a>
          </Row>
        ) : (
          <>
            <Row label={t('account.row.lichess')} note={privacy}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <p>{t('account.signedInAs', { name: s.user.name })}</p>
                <Button disabled={busy} onClick={signOut}>{t('account.signOut')}</Button>
              </div>
            </Row>
            <Row label={t('account.row.sync')} note={<>
              <p>{syncNote}</p>
              {used !== undefined && (
                <p data-testid="sync-used" className={used >= NEAR_FULL ? 'font-bold text-ink' : ''}>
                  {left ? t('account.full', { count: left }) : t(used >= NEAR_FULL ? 'account.usedNearFull' : 'account.used', { pct: fmt.number(Math.min(100, Math.round(used * 100))) })}
                </p>
              )}
              {hold === 'stale' ? <p data-testid="sync-stale" className="font-bold text-ink">{t('account.stale')}</p>
                : hold === 'off' && <p data-testid="sync-off" className="font-bold text-ink">{t('account.syncOff')}</p>}
            </>}>
              {hold === 'other' ? (
                <div className="space-y-3">
                  <p data-testid="sync-other-account" className="font-bold">{t('account.otherAccount')}</p>
                  <div className="flex flex-wrap gap-3">
                    <Button variant="secondary" disabled={busy} onClick={() => void sync(false)}>{t('account.merge')}</Button>
                    <Button variant="secondary" disabled={busy} onClick={() => { if (window.confirm(t('account.replaceConfirm'))) void sync(true); }}>{t('account.replace')}</Button>
                  </div>
                </div>
              ) : (hold === null || hold === 'off') && <Button variant="secondary" disabled={busy} onClick={() => void sync()}>{t('account.syncNow')}</Button>}
            </Row>
            <Row label={t('account.row.copy')}>
              <Button variant="quiet" className="text-danger" disabled={busy} onClick={forget}>{t('account.delete')}</Button>
            </Row>
          </>
        )}
    </Section>
  );
}
