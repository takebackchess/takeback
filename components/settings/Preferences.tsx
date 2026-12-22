'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { FIELD, GroupHead, NOTE, Row } from '@/components/settings/Entry';
import { Section } from '@/components/settings/Section';
import { useT } from '@/components/i18n/I18nProvider';
import { PREFS_EVENT } from '@/components/prefs/PrefsProvider';
import { DEFAULT_DEPTH, MAX_DEPTH, MIN_DEPTH, clampDepth, getDepth, getUsernames, setDepth, setUsernames, type Usernames } from '@/lib/settings';
import { USERNAME, validUsername, type Site } from '@/lib/import/check';

const SITE_NAME: Record<Site, string> = { lichess: 'Lichess', chesscom: 'Chess.com' };

// Usernames (pre-filled on /import) and the analysis depth (read by the queue for new analyses), each stored as it
// changes, as the rest of the page is.
export default function Preferences() {
  const t = useT();
  const [lichess, setLichess] = useState('');
  const [chesscom, setChesscom] = useState('');
  const [depth, setDepthValue] = useState(String(DEFAULT_DEPTH));
  const loaded = useRef(''); // the depth as stored: written only when changed, so an unset depth keeps following the level
  const [message, setMessage] = useState('');
  const saved = useRef<Usernames>({ lichess: '', chesscom: '' }); // the names as stored: a name that breaks the site's rule isn't
  const [bad, setBad] = useState<Partial<Record<Site, boolean>>>({}); // shown once the field is left
  const touched = useRef(false); // an edit not stored yet: a late load must not wipe it
  const unsaved = useRef<Partial<Record<Site, boolean>>>({}); // a name typed that breaks the rule: a load keeps it, not the rest
  const id = useId();

  useEffect(() => {
    let alive = true;
    const load = () => Promise.all([getUsernames(), getDepth()]).then(([u, d]) => {
      if (!alive || touched.current) return;
      if (!unsaved.current.lichess) setLichess(u.lichess);
      if (!unsaved.current.chesscom) setChesscom(u.chesscom);
      saved.current = u;
      setDepthValue(String(d));
      // a level picked above moves a depth that follows it: the field shows the new one, and the line under it says so
      if (loaded.current && loaded.current !== String(d)) setMessage(t('settings.depth.now', { depth: d }));
      loaded.current = String(d);
    }, () => {});
    void load();
    window.addEventListener(PREFS_EVENT, load); // a level picked, or a restore on this page
    return () => { alive = false; window.removeEventListener(PREFS_EVENT, load); };
  }, [t]);

  const store = (p: Promise<unknown>, done = t('settings.saved')) => {
    touched.current = true;
    p.then(() => { touched.current = false; setMessage(done); }, () => setMessage(t('settings.failed')));
  };
  const fine = (site: Site, v: string) => !v.trim() || validUsername(site, v.trim());
  const editName = (e: React.ChangeEvent<HTMLInputElement>) => {
    const site = e.target.name as Site, v = e.target.value;
    (site === 'lichess' ? setLichess : setChesscom)(v);
    unsaved.current = { ...unsaved.current, [site]: !fine(site, v) };
    if (unsaved.current[site]) return;
    setBad((b) => ({ ...b, [site]: false }));
    saved.current = { ...saved.current, [site]: v };
    store(setUsernames(saved.current));
  };
  const leaveName = (e: React.FocusEvent<HTMLInputElement>) => {
    const site = e.target.name as Site;
    setBad((b) => ({ ...b, [site]: !fine(site, e.target.value) }));
  };
  const whole = (v: string) => /^\d+$/.test(v) && clampDepth(v) === Number(v); // a depth in range, not one half typed
  const editDepth = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    setDepthValue(v);
    if (!whole(v)) touched.current = true;
    else if (Number(v) !== Number(loaded.current)) { loaded.current = String(Number(v)); store(setDepth(v)); }
  };
  // a depth out of range goes to the nearest one (10 for 0, 13 for 12.5) and is stored; one left empty goes back to the
  // one stored; the line says which
  const leaveDepth = () => {
    if (whole(depth)) return;
    touched.current = false;
    const typed = depth.trim() !== '';
    const d = typed ? clampDepth(depth) : Number(loaded.current || DEFAULT_DEPTH);
    setDepthValue(String(d));
    const say = t('settings.depth.clamped', { depth: d, min: MIN_DEPTH, max: MAX_DEPTH });
    if (typed && String(d) !== loaded.current) { loaded.current = String(d); store(setDepth(d), say); } else setMessage(say);
  };
  const name = (site: Site, value: string, fieldId: string) => (
    <Row label={t(`settings.${site}`)} htmlFor={fieldId}
      note={bad[site] && <p id={`${fieldId}-bad`} role="alert" className="font-medium text-ink">{t('settings.badUsername', { site: SITE_NAME[site], ...USERNAME[site] })}</p>}>
      <input id={fieldId} name={site} autoComplete="off" spellCheck={false} value={value} onChange={editName} onBlur={leaveName}
        aria-invalid={bad[site] || undefined} aria-describedby={bad[site] ? `${fieldId}-bad` : undefined} className={FIELD} />
    </Row>
  );

  return (
    <Section aria-labelledby="prefs-h">
      <GroupHead id="prefs-h" aside={<p role="status" className={NOTE}>{message}</p>}>{t('settings.prefs.title')}</GroupHead>
      {name('lichess', lichess, `${id}-li`)}
      {name('chesscom', chesscom, `${id}-cc`)}
      <Row label={t('settings.depth')} htmlFor={`${id}-depth`} note={<p id={`${id}-depth-hint`}>{t('settings.depth.hint', { min: MIN_DEPTH, max: MAX_DEPTH })}</p>}>
        <input id={`${id}-depth`} name="depth" type="number" required min={MIN_DEPTH} max={MAX_DEPTH} step={1} value={depth} onChange={editDepth} onBlur={leaveDepth}
          aria-describedby={`${id}-depth-hint`} className={`${FIELD} max-w-[8rem]`} />
      </Row>
    </Section>
  );
}
