'use client';

import { useEffect, useState } from 'react';
import { Section } from '@/components/settings/Section';
import { OPTION, RADIO, Row } from '@/components/settings/Entry';
import { useT } from '@/components/i18n/I18nProvider';
import { applyTheme, getTheme, setTheme, type Theme } from '@/lib/settings';
import { PREFS_EVENT } from '@/components/prefs/PrefsProvider';

const THEMES: Theme[] = ['system', 'light', 'dark'];

export default function ThemePicker() {
  const t = useT();
  const [theme, set] = useState<Theme | null>(null);

  useEffect(() => {
    let alive = true;
    // The stored setting wins over this device's mirror (a restored backup, another tab).
    const load = () => getTheme().then((v) => { if (alive) { set(v); applyTheme(v); } }, () => { if (alive) set((v) => v ?? 'system'); });
    void load();
    window.addEventListener(PREFS_EVENT, load); // a restore on this page
    return () => { alive = false; window.removeEventListener(PREFS_EVENT, load); };
  }, []);

  const choose = (v: Theme) => {
    set(v);
    setTheme(v).catch(() => {}); // applied already; only the stored copy failed
  };

  return (
    <Section row aria-labelledby="theme-h">
      <Row label={t('settings.theme.title')} labelId="theme-h">
        {/* not before the stored theme is read: it would undo a choice made earlier */}
        <fieldset aria-labelledby="theme-h" disabled={theme === null}>
          {THEMES.map((v) => (
            <label key={v} className={`${OPTION} font-medium`}>
              <input type="radio" name="theme" value={v} checked={theme === v} onChange={() => choose(v)} className={RADIO} />
              {t(`settings.theme.${v}`)}
            </label>
          ))}
        </fieldset>
      </Row>
    </Section>
  );
}
