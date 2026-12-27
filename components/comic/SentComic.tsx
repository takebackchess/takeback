'use client';

import { useMemo, useState } from 'react';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { ButtonLink } from '@/components/ui';
import type { Comic } from '@/lib/comic/code';
import { judgeWith } from '@/lib/comic/judge';
import { mistakeStrip, timeWords, type Panel } from '@/lib/comic/story';
import LastPanel from './LastPanel';
import Send from './Send';
import Strip from './Strip';

/** A comic someone sent (/comic/…): the strip, and its last panel to draw. */
export default function SentComic({ comic }: { comic: Comic }) {
  const t = useT();
  const locale = useLocale();
  const [end, setEnd] = useState<Panel>();
  const panels = useMemo(() => mistakeStrip({ ...comic, time: comic.secs === undefined ? undefined : timeWords(comic.secs, locale) }), [comic, locale]);
  return (
    <section aria-labelledby="comic-h" className="c-stage">
      <div className="c-box c-title">
        <h1 id="comic-h">{t('comic.friend.title')}</h1>
        <p>{t('comic.friend.lead')}</p>
      </div>
      <Strip panels={panels} end={end} />
      <LastPanel fen={comic.fen} uci={comic.uci} best={comic.best} worry={panels[1]?.on} judge={judgeWith(comic.fen, comic.best)} onEnd={setEnd} whose="friend"
        after={() => <><ButtonLink variant="primary" href="/">{t('comic.friend.own')}</ButtonLink><Send comic={comic} /></>} />
    </section>
  );
}
