'use client';

import { usePrefs } from '@/components/prefs/PrefsProvider';

/** A text with a variant for strong players (like the coach tips' club and strong lists). The club text is what
 *  prerenders; a strong player's variant replaces it once prefs load. */
export default function LevelText({ club, strong }: { club: string; strong?: string }) {
  const { level, loaded } = usePrefs();
  return <>{strong && loaded && level === 'strong' ? strong : club}</>;
}
