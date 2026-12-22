'use client';

import { Crosstable, Rounds } from '@/components/home/Session';
import { San } from '@/components/chess/San';
import { useT } from '@/components/i18n/I18nProvider';
import { Circled, Corrected, Twice } from '@/components/ui/Pen';
import { clock, type DayRow, type Round } from '@/lib/session';

// The landing page's exhibit: an invented week drawn with the parts the real session uses, so a visitor sees the
// product itself and not a picture of it. No real game or player is behind these figures.
const r = (pts: Round['pts'], s: number): Round => ({ pts, ms: s * 1000 });
const TODAY = [r(1, 24), r(1, 38), r(0, 52)];
const WEEK: DayRow[] = [
  { day: 'mon', rounds: [r(1, 31), r(0, 7), r(0.5, 72), r(1, 42), r(1, 26), r(1, 35), r(0, 5), r(1, 22)] },
  { day: 'wed', rounds: [r(1, 20), r(1, 44), r(1, 18), r(1, 61), r(0, 9), r(0.5, 30), r(1, 25), r(1, 12)] },
  { day: 'today', rounds: TODAY },
];
const GAME_MS = 4000;
// notation, not prose: the same in every language (San draws the figurines)
const PLAYED = '17.Rxd5', BEST = 'Qe2';

export default function SampleSession() {
  const t = useT();
  return (
    <section id="sample" aria-labelledby="sample-h" className="returning-hide mt-20 scroll-mt-20">
      <h2 id="sample-h" className="font-display text-[2rem] font-bold leading-[2.125rem] text-balance lg:text-headline">{t('home.sample.title')}</h2>
      <p className="mt-2 max-w-[40rem] text-title text-ink-soft">{t('home.sample.lead')}</p>
      <div className="relative mt-7 max-w-full overflow-x-auto">
        <Rounds testid="sample-rounds" rounds={TODAY} size={8} current={2} label={t('home.session.title')} />
      </div>
      <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-start">
        <div>
          <p className="text-title font-bold text-danger">{t('home.session.verdict.missed')}</p>
          <p className="mt-3 flex flex-wrap items-center gap-x-7 gap-y-3 py-1 ps-3 text-title font-semibold">
            <Circled><San>{PLAYED}</San></Circled>
            <Twice>{clock(GAME_MS)}</Twice>
            <Corrected><span className="sr-only">{t('home.session.best')} </span><San>{BEST}</San></Corrected>
          </p>
          <p className="mt-5 font-display text-section font-bold text-balance">{t('home.session.now.game', { now: clock(TODAY[2].ms), game: clock(GAME_MS) })}</p>
          <p className="mt-5 flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink-soft">
            <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="size-3 border border-ink bg-now" />{t('home.session.key.now')}</span>
            <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="size-3 bg-danger" />{t('home.session.key.missed')}</span>
          </p>
        </div>
        <Crosstable testid="sample-week" rows={WEEK} today="today" label={(day) => (day === 'today' ? undefined : t(`home.sample.${day as 'mon' | 'wed'}`))} />
      </div>
      <p className="mt-4 text-sm text-ink-soft">{t('home.sample.note')}</p>
    </section>
  );
}
