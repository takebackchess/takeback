'use client';

import { useEffect, useId, useState } from 'react';
import { clearToken, getToken, setToken } from '@/lib/masters/token';
import { Button } from '@/components/ui';
import { Section } from '@/components/settings/Section';
import { FIELD, GroupHead, Row } from '@/components/settings/Entry';
import { useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { getSession, type Session } from '@/components/settings/AccountPanel';
import { SYNC_EVENT } from '@/lib/sync';


export default function TokenSettings() {
  const t = useT();
  const [value, setValue] = useState('');
  const [message, setMessage] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const id = useId();

  useEffect(() => {
    let alive = true;
    getToken().then((t) => alive && t && setValue(t), () => {});
    const look = () => void getSession(true).then((s) => alive && setSession(s));
    look();
    window.addEventListener(SYNC_EVENT, look); // signed out, or the synced data deleted, on this page
    return () => { alive = false; window.removeEventListener(SYNC_EVENT, look); };
  }, []);

  async function run(save: boolean) {
    if (save && !value.trim()) return setMessage(''); // nothing typed: nothing to save, and nothing removed
    try {
      if (save) { await setToken(value); setMessage(t('masters.token.saved')); }
      else { await clearToken(); setValue(''); setMessage(t('masters.token.removed')); }
    } catch {
      setMessage(t('masters.token.failed')); // no IndexedDB detail: it means nothing to a reader
    }
  }

  return (
    <Section aria-labelledby="token-h">
      <GroupHead id="token-h">{t('masters.token.title')}</GroupHead>
      <form onSubmit={(e) => { e.preventDefault(); void run(true); }}>
        <Row label={t('masters.token.label')} htmlFor={id} note={<>
          {/* signed in, the server looks master moves up with that account's token; a pasted one is the fallback */}
          {session?.user ? <p className="font-bold text-ink">{t(session.key === false ? 'masters.token.keyGone' : 'masters.token.signedIn')}</p> : session?.available && <p>{t('masters.token.signIn')}</p>}
          <p><T k="masters.token.intro" components={{ link: (s) => <a className="link" href="https://lichess.org/account/oauth/token/create" target="_blank" rel="noreferrer">{s}</a> }} /></p>
          <p id={`${id}-hint`}>{t('masters.token.hint')}</p>
          <p role="status" className="font-bold text-ink">{message}</p>
        </>}>
          <input id={id} type="password" autoComplete="off" spellCheck={false} value={value} aria-describedby={`${id}-hint`}
            onChange={(e) => { setValue(e.target.value); setMessage(''); }} className={FIELD} />
          <div className="mt-3 flex flex-wrap gap-3">
            <Button type="submit" variant="secondary">{t('masters.token.save')}</Button>
            <Button onClick={() => void run(false)}>{t('masters.token.remove')}</Button>
          </div>
        </Row>
      </form>
    </Section>
  );
}
