'use client';

import { HEADS, type Head } from '@/lib/comic/heads';
import type { Panel } from '@/lib/comic/story';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { PanelArt } from './Panel';

/** The small panel in a page's title card. It says nothing the page needs, so a screen reader passes it over. The
 *  player's own move arrives with the page's data: its panel waits empty (null) and is then inked in. */
export default function HeadArt({ art }: { art: Head | Panel | null }) {
  const { animation } = usePrefs();
  const own = art !== null && typeof art === 'object';
  return <div aria-hidden="true" className={`c-panel c-head-art ${own && animation ? 'c-new' : ''}`}>{art && <PanelArt p={own ? art : HEADS[art]} />}</div>;
}
