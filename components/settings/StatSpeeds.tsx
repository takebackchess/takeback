'use client';

import { useEffect, useState } from 'react';
import { Section } from '@/components/settings/Section';
import { CHECK, OPTION, Row } from '@/components/settings/Entry';
import { useT } from '@/components/i18n/I18nProvider';
import { PREFS_EVENT } from '@/components/prefs/PrefsProvider';
import { DEFAULT_STAT_SPEEDS, getStatSpeeds, setStatSpeeds, SPEEDS, type Speed } from '@/lib/settings';

// Which game speeds count in the profile, plan, seasons and drill targets: saved as soon as they change.
export default function StatSpeeds() {
  const t = useT();
  const [speeds, set] = useState<Speed[]>(DEFAULT_STAT_SPEEDS);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let alive = true;
    const load = () => getStatSpeeds().then((v) => { if (alive) set(v); }, () => {});
    void load();
    window.addEventListener(PREFS_EVENT, load); // a restore on this page
    return () => { alive = false; window.removeEventListener(PREFS_EVENT, load); };
  }, []);

  const toggle = (s: Speed, on: boolean) => {
    const next = SPEEDS.filter((x) => (x === s ? on : speeds.includes(x)));
    set(next);
    setMessage('');
    setStatSpeeds(next).then(() => setMessage(t('settings.level.saved')), () => setMessage(t('settings.failed')));
  };

  return (
    // one row under Training: the speeds, and beside them what an unticked one means and the saved line
    <Section row aria-labelledby="speeds-h">
      <Row label={t('settings.speeds.title')} labelId="speeds-h"
        note={<><p id="speeds-hint">{t('settings.speeds.hint')} {t('settings.speeds.correspondence')}</p><p role="status">{message}</p></>}>
        <fieldset aria-labelledby="speeds-h" aria-describedby="speeds-hint">
          {SPEEDS.map((s) => (
            <label key={s} className={`${OPTION} font-medium`}>
              <input type="checkbox" checked={speeds.includes(s)} onChange={(e) => toggle(s, e.target.checked)} className={CHECK} />
              {t(`settings.speed.${s}`)}
            </label>
          ))}
        </fieldset>
      </Row>
    </Section>
  );
}
