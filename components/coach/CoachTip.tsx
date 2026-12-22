'use client';

import { useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { OttoSays } from '@/components/mascot/OttoSays';
import { useStepSent } from '@/components/guide/sent';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { pickTip, today, type TipArea } from '@/lib/coach/tips';
import type { MsgKey } from '@/lib/i18n/t';

const HAS_OTTO: TipArea[] = ['home', 'blindfold', 'masters', 'import']; // pages where Otto already stands: one a screen

// Goes last in a page's main column, so appearing after prefs load moves nothing above it.
export default function CoachTip({ area }: { area: TipArea }) {
  const t = useT();
  const { tips, level, loaded } = usePrefs();
  const [step, setStep] = useState(0);
  const sent = useStepSent(); // the first-week note at the top of the page has Otto
  // Not before prefs load: no tip flashing in for someone who switched them off, and the day is never read during a prerender.
  if (!loaded || !tips) return null;
  // One quiet line at the end of the page, not a section of its own.
  return (
    <aside aria-label={t('coach.label')} data-testid="coach-tip" className="note mt-14 max-w-[44rem] text-sm text-ink-soft">
      <OttoSays pose={sent || HAS_OTTO.includes(area) ? null : 'look'}><p>
        <span className="font-medium text-ink">{t('coach.label')}.</span>{' '}
        {/* keyed by step, so "Another tip" fades the new text in */}
        <span key={step} data-testid="tip-text" className={step ? 'animate-[fade-in_var(--dur-fast)_var(--ease-out)_both]' : ''}>{t(pickTip(area, level, today(), step) as MsgKey)}</span>{' '}
        {/* 44px tall by its own padding; the negative margin keeps the paragraph's lines at their spacing */}
        <button type="button" className="-my-3 inline-block whitespace-nowrap py-3 link" onClick={() => setStep((s) => s + 1)}>{t('coach.another')}</button>
      </p></OttoSays>
    </aside>
  );
}
