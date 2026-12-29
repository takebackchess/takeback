'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Section } from '@/components/settings/Section';
import { CHECK, OPTION, RADIO, Row } from '@/components/settings/Entry';
import { useT } from '@/components/i18n/I18nProvider';
import { RETAG_EVENT, usePrefs } from '@/components/prefs/PrefsProvider';
import type { Retag } from '@/lib/analysis/retag';
import { LEVELS, type Flag, type Level } from '@/lib/settings';

const FLAGS: Flag[] = ['tips', 'jokes', 'sound', 'animation', 'selfReview', 'moveOn', 'otto'];

/** The three level radios; `name` must be unique per page, as hidden (Activity) routes share the document. */
export function LevelRadios({ name, hints = false, onChange }: { name: string; hints?: boolean; onChange: (l: Level) => void }) {
  const t = useT();
  const { level, chosen } = usePrefs();
  // none is marked until one was picked, set from your games or guessed from where you began (347); club is also what an unset level reads as
  const set = chosen || level !== 'club';
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      {LEVELS.map((v) => (
        <div key={v}>
          <label className={`${OPTION} font-medium`}>
            <input type="radio" name={name} value={v} checked={set && level === v} onChange={() => onChange(v)}
              aria-describedby={hints ? `${id}-${v}` : undefined} className={RADIO} />
            {t(`settings.level.${v}`)}
          </label>
          {hints && <p id={`${id}-${v}`} className="-mt-2 ms-8 text-sm text-ink-soft">{t(`settings.level.${v}.hint`)}</p>}
        </div>
      ))}
    </div>
  );
}

// Level, coach tips and jokes: saved as soon as they change.
export default function LevelPicker() {
  const t = useT();
  const prefs = usePrefs();
  const [message, setMessage] = useState('');
  const [cards, setCards] = useState(''); // what the re-tag for a level picked here did to the review cards
  const picked = useRef(false);
  const id = useId();
  const save = (p: Promise<void>) => {
    setMessage('');
    p.then(() => setMessage(t('settings.level.saved')), () => setMessage(t('settings.failed')));
  };
  useEffect(() => {
    // the re-tag runs after the switch (PrefsProvider), so the count shows when it is known
    const show = (e: Event) => {
      if (!picked.current) return;
      const r = (e as CustomEvent<Retag>).detail;
      setCards([r.added && t('settings.level.cardsAdded', { count: r.added }), r.removed && t('settings.level.cardsRemoved', { count: r.removed })].filter(Boolean).join(' '));
    };
    window.addEventListener(RETAG_EVENT, show);
    return () => window.removeEventListener(RETAG_EVENT, show);
  }, [t]);

  return (
    // a group of rows under Training: the level, then each flag; the saved line beside the level
    <Section row aria-labelledby="level-h">
      <Row label={t('settings.level.title')} labelId="level-h"
        note={<p role="status">{message}{message && cards && ' '}{cards}</p>}>
        <fieldset aria-labelledby="level-h">
          <LevelRadios name="level" hints onChange={(l) => { picked.current = true; setCards(''); save(prefs.setLevel(l)); }} />
        </fieldset>
      </Row>
      {FLAGS.map((k) => (
        // a long one keeps a short label and says the rest in the note
        <Row check key={k} label={t(`settings.${k}`)} htmlFor={`${id}-${k}`} note={k === 'moveOn' && <p id={`${id}-${k}-note`}>{t('settings.moveOn.note')}</p>}>
          <input id={`${id}-${k}`} type="checkbox" checked={prefs[k]} onChange={(e) => save(prefs.setFlag(k, e.target.checked))}
            aria-describedby={k === 'moveOn' ? `${id}-${k}-note` : undefined} className={CHECK} />
        </Row>
      ))}
    </Section>
  );
}
