'use client';

import { useT } from '@/components/i18n/I18nProvider';
import { OttoSays } from '@/components/mascot/OttoSays';
import { useStepSent } from '@/components/guide/sent';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { pickJoke, placeSeed } from '@/lib/coach/jokes';
import { today } from '@/lib/coach/tips';
import type { MsgKey } from '@/lib/i18n/t';

const BARE = ['run-result', '404']; // Otto stays off results and errors

/** A joke for a waiting or empty state, told by Otto. `at` names the placement; `seed` is an extra offset (say, the move number). */
export default function Joke({ at, seed = 0, className = '' }: { at: string; seed?: number; className?: string }) {
  const t = useT();
  const { jokes, loaded } = usePrefs();
  const sent = useStepSent(); // the first-week note at the top of the page has Otto
  // Not before prefs load, like CoachTip: nothing flashes in for someone who switched jokes off.
  if (!loaded || !jokes) return null;
  const joke = t(pickJoke(today() + placeSeed(at) + seed) as MsgKey);
  if (BARE.includes(at)) return <p data-testid="joke" className={`text-ink-soft ${className}`.trim()}>{joke}</p>;
  return <OttoSays pose={sent ? null : 'rest'} className={`max-w-[34rem] text-ink-soft ${className}`.trim()}><p data-testid="joke">{joke}</p></OttoSays>;
}
