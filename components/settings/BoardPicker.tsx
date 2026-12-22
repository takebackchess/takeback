'use client';

import { useEffect, useId, useState, type CSSProperties } from 'react';
import { Section } from '@/components/settings/Section';
import { CHECK, OPTION, RADIO, Row } from '@/components/settings/Entry';
import { useT } from '@/components/i18n/I18nProvider';
import { BOARDS } from '@/lib/theme';
import { PREFS_EVENT } from '@/components/prefs/PrefsProvider';
import { applyBoard, applyCoords, getBoard, getCoords, setBoard, setCoords, type BoardTheme } from '@/lib/settings';

// Board colours and coordinates, applied at once through <html data-board / data-coords> like the colour theme.
export default function BoardPicker() {
  const t = useT();
  const [board, set] = useState<BoardTheme | null>(null);
  const [coords, setOn] = useState(true);
  const id = useId();

  useEffect(() => {
    let alive = true;
    // The stored setting wins over this device's mirror (a restored backup, another tab).
    const load = () => Promise.all([getBoard(), getCoords()]).then(([b, c]) => {
      if (!alive) return;
      set(b); setOn(c); applyBoard(b); applyCoords(c);
    }, () => {});
    void load();
    window.addEventListener(PREFS_EVENT, load); // a restore on this page
    return () => { alive = false; window.removeEventListener(PREFS_EVENT, load); };
  }, []);

  const choose = (v: BoardTheme) => {
    set(v);
    setBoard(v).catch(() => {}); // applied already; only the stored copy failed
  };
  const toggle = (on: boolean) => {
    setOn(on);
    setCoords(on).catch(() => {});
  };

  return (
    <Section row aria-labelledby="board-h">
      <Row label={t('settings.board.title')} labelId="board-h">
        <fieldset aria-labelledby="board-h">
          {BOARDS.map((v) => (
            <label key={v} className={`${OPTION} font-medium`}>
              <input type="radio" name="board" value={v} checked={board === v} onChange={() => choose(v)} className={RADIO} />
              <span aria-hidden className="board-swatch size-8 shrink-0 rounded-[2px] border border-rule"
                style={{ '--sq-light': `var(--board-${v}-l)`, '--sq-dark': `var(--board-${v}-d)`, '--sq-hatch': `var(--board-${v}-h, transparent)` } as CSSProperties} />
              {t(`settings.board.${v}`)}
            </label>
          ))}
        </fieldset>
      </Row>
      <Row check label={t('settings.board.coords')} htmlFor={`${id}-coords`}>
        <input id={`${id}-coords`} type="checkbox" checked={coords} onChange={(e) => toggle(e.target.checked)} className={CHECK} />
      </Row>
    </Section>
  );
}
