'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { Button } from '@/components/ui';
import { Section } from '@/components/settings/Section';
import { GroupHead, NOTE, Row } from '@/components/settings/Entry';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { getSession } from '@/components/settings/AccountPanel';
import { LINK_DAYS, linkPath, listLinks, revokeLink, type Link as ShareLink } from '@/lib/share/client';
import { SYNC_EVENT } from '@/lib/sync';
import { shareError } from './ShareProfile';

const DAY_MS = 864e5;

/** Your share and homework links: open, see when each expires, revoke. Signed-in players only. */
export default function LinksPanel() {
  const t = useT();
  const fmt = useFormat();
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [shown, setShown] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const r = await listLinks();
    if ('error' in r) setMessage(shareError(t, r.error));
    else setLinks(r.links);
  }, [t]);
  useEffect(() => {
    let alive = true;
    // again after "Delete my synced data" on this page, which takes the links with it (174), and after signing out (251)
    const look = () => void getSession().then((s) => {
      if (!alive || s.unknown) return;
      setShown(!!s.user);
      if (s.user) void load();
    });
    look();
    window.addEventListener(SYNC_EVENT, look);
    return () => { alive = false; window.removeEventListener(SYNC_EVENT, look); };
  }, [load]);
  if (!shown) return null;

  async function revoke(l: ShareLink) {
    const r = await revokeLink(l.id);
    if ('error' in r && r.error !== 'expired') return setMessage(shareError(t, r.error));
    setLinks((x) => x?.filter((y) => y.id !== l.id) ?? null);
    setMessage(t('share.revoked'));
  }
  const day = fmt.day;

  return (
    // on the Settings sheet: a row a link (its name, Revoke, its dates), then the way to set homework
    <Section aria-labelledby="links-h">
      <GroupHead id="links-h" aside={<p role="status" className={NOTE}>{message}</p>}>{t('share.links.title')}</GroupHead>
      {links && (links.length === 0 ? <Row><p>{t('share.links.none')}</p></Row> : links.map((l) => (
        <Row key={l.id} label={<>
          <Link href={linkPath(l)} className="link">{l.kind === 'profile' ? t('share.links.profile') : t('share.links.homework')}</Link>
          {l.title && <> <bdi className="font-normal">{l.title}</bdi></>}
        </>} note={<p>{t('share.links.dates', { made: day(l.at), until: day(l.at + LINK_DAYS * DAY_MS) })}</p>}>
          <Button onClick={() => void revoke(l)}>{t('share.links.revoke')}<span className="sr-only"> {l.title ?? ''}</span></Button>
        </Row>
      )))}
      <Row note={<p>{t('share.links.lead', { days: LINK_DAYS })}</p>}>
        <p><Link href="/homework" className="link">{t('share.links.setHomework')}</Link></p>
      </Row>
    </Section>
  );
}
