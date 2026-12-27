'use client';

import { useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { Button, Field, SectionHead } from '@/components/ui';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { getSession, type Session } from '@/components/settings/AccountPanel';
import { localeHref } from '@/lib/i18n/config';
import type { LedgerRow } from '@/lib/mastery';
import { getLevel, getStatSpeeds } from '@/lib/settings';
import { MIN_CHANCES } from '@/lib/skills';
import { thinkingRows } from '@/lib/thinking';
import type { AttemptRow, OpportunityRow } from '@/lib/types';
import { createLink, LINK_DAYS, linkPath, MAX_HOMEWORK_LINKS, MAX_LINKS } from '@/lib/share/client';
import { listHomework, summary } from '@/lib/share/sets';
import { buildSnapshot, NAME_MAX } from '@/lib/share/snapshot';


/** Errors from /api/share, in words; `kind`: the link being made (each kind has its own cap). */
export const shareError = (t: ReturnType<typeof useT>, e: string, kind: 'profile' | 'homework' = 'profile') =>
  e === 'account' ? t('share.error.account') : e === 'cap' ? (kind === 'homework' ? t('share.error.capHomework', { max: MAX_HOMEWORK_LINKS }) : t('share.error.cap', { max: MAX_LINKS })) : e === 'rate' ? t('share.error.rate') : e === 'signin' ? t('share.error.signin') : t('share.error.failed');

/** "Share with your coach": a read-only link to these figures, for a signed-in player. */
export default function ShareProfile({ games, opps, ledger, attempts }: { games: number; opps: OpportunityRow[]; ledger: LedgerRow[]; attempts: AttemptRow[] }) {
  const t = useT();
  const locale = useLocale();
  const [session, setSession] = useState<Session | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [url, setUrl] = useState('');

  useEffect(() => {
    let alive = true;
    void getSession().then((s) => alive && setSession(s));
    return () => { alive = false; };
  }, []);
  if (!session?.available) return null; // accounts aren't set up here: no links either

  async function create() {
    setBusy(true);
    setMessage('');
    let r: Awaited<ReturnType<typeof createLink>>;
    try {
      const [homework, level, speeds] = await Promise.all([listHomework().then((l) => l.map(summary)), getLevel(), getStatSpeeds()]);
      r = await createLink('profile', buildSnapshot({ games, opps, ledger, thinking: thinkingRows(attempts, Date.now()), homework, name, minChances: MIN_CHANCES, level, speeds }));
    } catch {
      r = { error: 'failed' };
    }
    setBusy(false);
    if ('error' in r) return setMessage(shareError(t, r.error));
    setUrl(window.location.origin + localeHref(locale, linkPath({ id: r.id, kind: 'profile' })));
    setMessage(t('share.created', { days: LINK_DAYS }));
  }
  const copy = () => navigator.clipboard?.writeText(url).then(() => setMessage(t('share.copied')), () => {});

  return (
    <section aria-labelledby="share-h" className="space-y-4" data-testid="share-profile">
      <SectionHead id="share-h">{t('share.title')}</SectionHead>
      <p className="max-w-prose text-ink-soft">{t('share.lead', { days: LINK_DAYS })}</p>
      {!session.user ? (
        <p className="max-w-prose">{t('share.signIn')} <Link href="/settings" className="link">{t('share.toSettings')}</Link></p>
      ) : (
        <form className="max-w-[28rem] space-y-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <Field label={t('share.name')} hint={t('share.nameHint')}>
            <input value={name} maxLength={NAME_MAX} autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </Field>
          <Button type="submit" variant="primary" disabled={busy}>{t('share.create')}</Button>
        </form>
      )}
      {url && <p className="break-all"><a href={url} className="link" data-testid="share-url">{url}</a>{' '}
        <Button variant="quiet" onClick={() => void copy()}>{t('share.copy')}</Button></p>}
      <p role="status" className="font-semibold">{message}</p>
    </section>
  );
}
