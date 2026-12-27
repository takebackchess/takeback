'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from '@/components/LocaleLink';
import { Button, Field, PageHeader } from '@/components/ui';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { getSession, type Session } from '@/components/settings/AccountPanel';
import { shareError } from '@/components/share/ShareProfile';
import { localeHref } from '@/lib/i18n/config';
import { createLink, LINK_DAYS, linkPath } from '@/lib/share/client';
import { HOMEWORK_MAX_CHARS, MAX_PLIES, MAX_POSITIONS, parseHomeworkPgn } from '@/lib/share/homework';
import { TITLE_MAX } from '@/lib/share/snapshot';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

/** A coach (any signed-in player) pastes positions as PGN and gets a homework link for a student. */
export default function SetHomework() {
  const t = useT();
  const locale = useLocale();
  const [session, setSession] = useState<Session | null>(null);
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [pgn, setPgn] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState('');
  const read = useMemo(() => parseHomeworkPgn(pgn), [pgn]);

  useEffect(() => {
    let alive = true;
    void getSession().then((s) => alive && setSession(s));
    return () => { alive = false; };
  }, []);

  const n = read.positions.length;
  // the link holds the set as it was sent: after a change it is no longer this one
  const edited = () => { setUrl(''); setMessage(''); };
  const ok = title.trim() && n > 0 && n <= MAX_POSITIONS;
  async function create() {
    if (!ok) return;
    const set = { title: title.trim(), ...(due ? { due } : {}), positions: read.positions };
    // comments and variations are kept per move, so a set can outgrow the server's cap; say so before it costs a link
    if (JSON.stringify(set).length > HOMEWORK_MAX_CHARS) return setMessage(t('homework.tooBig'));
    setBusy(true);
    const r = await createLink('homework', set);
    setBusy(false);
    if ('error' in r) return setMessage(shareError(t, r.error, 'homework'));
    setUrl(window.location.origin + localeHref(locale, linkPath({ id: r.id, kind: 'homework' })));
    setMessage(t('homework.created', { days: LINK_DAYS }));
  }

  return (
    <main className={MAIN}>
      <PageHeader title={t('homework.title')} lead={t('homework.lead', { days: LINK_DAYS })} />
      {!session ? <p>{t('home.loading')}</p> : !session.available ? <p>{t(session.unknown ? 'share.error.failed' : 'account.notSetUp')}</p> : !session.user ? (
        <p className="max-w-prose">{t('homework.signIn')} <Link href="/settings" className="link">{t('share.toSettings')}</Link></p>
      ) : (
        <form className="box max-w-[40rem] space-y-5 bg-surface p-5" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <Field label={t('homework.name')}>
            <input value={title} maxLength={TITLE_MAX} required onChange={(e) => { setTitle(e.target.value); edited(); }} />
          </Field>
          <Field label={t('homework.due')} hint={t('homework.dueHint')}>
            <input type="date" value={due} onChange={(e) => { setDue(e.target.value); edited(); }} />
          </Field>
          <Field label={t('homework.pgn')} hint={t('homework.pgnHint')}>
            <textarea rows={10} value={pgn} maxLength={HOMEWORK_MAX_CHARS} spellCheck={false} dir="ltr" className="font-mono text-sm" onChange={(e) => { setPgn(e.target.value); edited(); }} />
          </Field>
          {pgn.trim() && (
            // what was read, as a plain line: red when it can't make a set
            <p data-testid="homework-read" className={`tabular-nums ${n > 0 && n <= MAX_POSITIONS ? 'text-ink-soft' : 'text-danger'}`}>
              {t('homework.read', { count: n })}{read.skipped > 0 && <> {t('homework.skipped', { count: read.skipped })}</>}
              {read.long > 0 && <> {t('homework.long', { count: read.long, max: MAX_PLIES / 2 })}</>}
              {n > MAX_POSITIONS && <> {t('homework.tooMany', { max: MAX_POSITIONS })}</>}
            </p>
          )}
          <Button type="submit" variant="primary" disabled={busy || !ok}>{t('homework.create')}</Button>
        </form>
      )}
      {url && (
        <p className="mt-6 max-w-[40rem] break-all"><a href={url} className="link" data-testid="homework-url">{url}</a></p>
      )}
      <p role="status" className="mt-4 font-semibold">{message}</p>
    </main>
  );
}
