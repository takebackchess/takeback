'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui';
import { Section } from '@/components/settings/Section';
import { GroupHead, Row } from '@/components/settings/Entry';
import { getSession, type Session } from '@/components/settings/AccountPanel';
import { useT } from '@/components/i18n/I18nProvider';
import { everSynced, gamesOnlyHere } from '@/lib/sync';
import { wipeDevice } from '@/lib/wipe';

const SESSION_MS = 10_000; // how long the question waits to hear whether you are signed in

/** "Delete all data on this device", after a confirm. A synced copy is the account's: it stays, and this says how
 *  to delete that too. */
export default function WipePanel() {
  const t = useT();
  const [account, setAccount] = useState('');
  const [note, setNote] = useState(''); // what the account can and can't bring back, once checked
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  // signed in or not isn't known, or this device synced once: an account may hold a copy, and nothing here can check it
  const unsure = (s: Session) => !s.user && (s.unknown || everSynced());
  useEffect(() => {
    void getSession().then((s) => {
      setAccount(s.user?.id ?? '');
      if (unsure(s)) setNote(t('settings.wipe.unsure'));
    });
  }, [t]);

  async function wipe() {
    let ask = t('settings.wipe.confirm');
    setBusy(true);
    setMessage(t('settings.wipe.checking'));
    // asked again: the first answer may be late, or older than this click
    const session = await Promise.race([getSession(), new Promise<Session>((ok) => setTimeout(() => ok({ available: false, user: null, unknown: true }), SESSION_MS))]);
    setAccount(session.user?.id ?? '');
    if (session.user || unsure(session)) {
      const n = session.user ? await gamesOnlyHere(session.user.id) : undefined;
      const said = n === undefined ? t('settings.wipe.unsure') : n ? t('settings.wipe.onlyHere', { count: n }) : t('settings.wipe.signedIn', { button: t('account.delete') });
      setNote(n === 0 ? '' : said); // a warning may stay on the page; a promise holds only as of now
      ask = `${said}\n\n${ask}`;
    }
    setMessage('');
    if (!window.confirm(ask)) { setBusy(false); return; }
    try {
      await wipeDevice();
      window.location.reload();
    } catch {
      setMessage(t('settings.wipe.failed'));
      setBusy(false);
    }
  }

  return (
    <Section aria-labelledby="wipe-h">
      <GroupHead id="wipe-h">{t('settings.wipe.title')}</GroupHead>
      <Row label={t('settings.wipe.row')} note={<>
        <p>{t('settings.wipe.intro')}</p>
        {(account || note) && <p data-testid="wipe-copy" className="font-bold text-ink">{note || t('settings.wipe.willCheck')}</p>}
        <p role="status" className="font-bold text-ink">{message}</p>
      </>}>
        {/* the page's one red control: red means loss, and this one can't be undone (it asks first) */}
        <Button disabled={busy} onClick={() => void wipe()} className="!border-danger !text-danger">{t('settings.wipe.button')}</Button>
      </Row>
    </Section>
  );
}
