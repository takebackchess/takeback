'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { sameEnding, type Panel } from '@/lib/comic/story';
import { PanelArt, Redrawn } from './Panel';

/** The strip: its panels are inked in one after the other. `end` replaces the last one, torn off and drawn again.
 *  Give it a new key for a new story. */
export default function Strip({ panels, end }: { panels: Panel[]; end?: Panel }) {
  const t = useT();
  const { animation, loaded } = usePrefs();
  const [n, setN] = useState(0);
  const all = end || (loaded && !animation) ? panels.length : n;
  useEffect(() => {
    if (!loaded || all >= panels.length) return;
    const h = setTimeout(() => setN(n + 1), n ? 950 : 250);
    return () => clearTimeout(h);
  }, [loaded, all, n, panels.length]);
  return (
    <ol className="c-strip" data-n={panels.length} data-testid="comic-strip" aria-label={t('comic.strip')}>
      {panels.map((p, i) => i === panels.length - 1
        ? <li key={i} className="grid min-h-0 min-w-0">{all > i ? <Redrawn p={end && sameEnding(end, p) ? { ...end, cap: { key: 'comic.cap.same' } } : end ?? p} className={end ? '' : 'c-new'} /> : <div className="c-panel" />}</li>
        : <li key={i} className={`c-panel ${all > i ? 'c-new' : 'c-wait'}`}><PanelArt p={p} /></li>)}
    </ol>
  );
}
