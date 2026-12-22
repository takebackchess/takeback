'use client';

import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { ButtonLink } from '@/components/ui';
import { Segmented } from '@/components/ui/Segmented';
import { LEVELS, type Level } from '@/lib/settings';

// Two first things to do per level, so switching (or a late prefs load) keeps the height. Importing is not
// one of them: the hero's button and "How it works" already lead with it.
const STEPS: Record<Level, string[]> = {
  new: ['/puzzles', '/memory?pieces=4'],
  club: ['/games', '/puzzles'],
  strong: ['/puzzles/critical', '/puzzles/repertoire'],
};

const N = [1, 2] as const;

/** The level the landing page shows: the one chosen, else the lowest. A stronger player says so, a beginner need not. */
function useShown(): Level {
  const { level, chosen } = usePrefs();
  return chosen ? level : 'new';
}

/** The hero's first step: how you play, then a puzzle now or your games. The level says which of the two is the plate. */
export function FirstStep() {
  const t = useT();
  const { chosen, setLevel } = usePrefs();
  const level = useShown(), first = level === 'new';
  return (
    <>
      <p aria-hidden="true" className="mt-6 font-bold">{t('home.level')}</p>
      <Segmented label={t('home.level')} value={level} onChange={(l) => { setLevel(l).catch(() => {}); }}
        className="mt-2" options={LEVELS.map((v) => ({ value: v, label: t(`settings.level.${v}.short`) }))} />
      <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* the level that was on show goes with it, so the first puzzle is an easy one */}
        <ButtonLink variant={first ? 'primary' : 'secondary'} href="/puzzles/rated" onClick={() => { if (!chosen) setLevel(level, true).catch(() => {}); }}>{t('home.hero.puzzle')}</ButtonLink>
        <ButtonLink variant={first ? 'secondary' : 'primary'} href="/import">{t('home.hero.import')}</ButtonLink>
        <ButtonLink variant="quiet" href="#sample">{t('home.hero.example')}</ButtonLink>
      </div>
    </>
  );
}

export default function StartHere() {
  const t = useT();
  const level = useShown();
  return (
    <section aria-labelledby="start-h" className="mt-20">
      <h2 id="start-h" className="font-display text-[2rem] font-bold leading-[2.125rem] text-balance lg:text-headline">{t('home.start.title')}</h2>
      {/* not a sequence, so not numbered */}
      <ul data-testid="start-steps" className="mt-5 grid gap-x-10 gap-y-6 sm:grid-cols-2">
        {N.map((n) => (
          <li key={`${level}-${n}`} className="border-t-[1.5px] border-ink pt-3">
            <Link href={STEPS[level][n - 1]} className="block text-title font-bold text-ink no-underline hover:underline">
              {t(`home.start.${level}.${n}`)}
            </Link>
            <p className="mt-1 text-ink-soft">{t(`home.start.${level}.${n}.text`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
