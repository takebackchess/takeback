'use client';

import { HEADS, type Head } from '@/lib/comic/heads';
import { PanelArt } from './Panel';

/** The small panel in a page's title card. It says nothing the page needs, so a screen reader passes it over. */
export default function HeadArt({ art }: { art: Head }) {
  return <div aria-hidden="true" className="c-panel c-head-art"><PanelArt p={HEADS[art]} /></div>;
}
