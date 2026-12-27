import type { ReactNode } from 'react';
import { TAGS, type Tag } from '@/lib/analysis/tags';
import { getT } from '@/lib/i18n/server';
import type { MsgKey } from '@/lib/i18n/t';
import LevelText from '@/components/LevelText';
import { buttonClass, PageHeader, SectionHead } from '@/components/ui';
import LessonRow from '@/components/learn/LessonRow';
import { GROUPS } from '@/lib/lessons/lesson';
import { pageMetadata } from '@/lib/seo';

export const generateMetadata = () => pageMetadata('/learn', 'learn.title', 'learn.intro');

// Tags whose club text misleads a 2000+ player: they have learn.tag.<tag>.strong and learn.tag.<tag>.spot.strong.
const STRONG: ReadonlySet<Tag> = new Set<Tag>(['opening_error', 'endgame_technique', 'wrong_trade', 'pawn_break', 'allowed_counterplay', 'passive_piece']);

// the words of the game first, then the app's and the engine's
const TERMS = ['exchange', 'opening', 'middlegame', 'endgame', 'repertoire', 'blindfold', 'san', 'win-chance', 'eval', 'centipawn', 'spaced-repetition', 'pgn', 'fen'] as const;

// A static server page: the lessons, then the glossary. Ids are stable, so the review can link to /learn#<tag>.
export default async function LearnPage() {
  const t = await getT();
  // a tag's text for the player's level: the strong variant when it has one
  const level = (tag: Tag, key: `learn.tag.${Tag}` | `learn.tag.${Tag}.spot`): ReactNode =>
    <LevelText club={t(key)} strong={STRONG.has(tag) ? t(`${key}.strong` as MsgKey) : undefined} />;
  // one ruled sheet per list; the entry a link lands on (/learn#<id>) is tinted
  const entries = (items: { id: string; term: string; text: ReactNode; spot?: ReactNode }[]) => (
    <dl className="mt-6 border-y-[1.5px] border-ink">
      {items.map(({ id, term, text, spot }) => (
        <div key={id} id={id} className="grid scroll-mt-20 gap-x-12 gap-y-1 border-t border-rule-soft py-5 first:border-t-0 target:bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] sm:grid-cols-[14rem_minmax(0,1fr)]">
          <dt className="font-semibold sm:row-span-2">{term}</dt>
          <dd className="max-w-[40rem] sm:col-start-2">{text}</dd>
          {spot && <dd className="mt-1 max-w-[40rem] text-ink-soft sm:col-start-2">{spot}</dd>}
        </div>
      ))}
    </dl>
  );
  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      {/* the words come after every lesson: on a phone that is 10,000px down */}
      <PageHeader art="learn" title={t('learn.title')} lead={t('learn.intro')} actions={<a href="#glossary" className={buttonClass('quiet')}>{t('learn.jump')}</a>} />
      <div className="space-y-16">
        {/* the lessons (components/learn/Lesson.tsx): a drawn cover each, in groups; the cover reads the device's progress */}
        <section aria-labelledby="lessons-h">
          <SectionHead id="lessons-h">{t('learn.lessons.title')}</SectionHead>
          <p className="mt-2 max-w-[40rem] text-ink-soft">{t('learn.lessons.lead')}</p>
          <div data-testid="lessons" className="c-cover-groups">
            {(Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((group) => (
              <div key={group} data-n={GROUPS[group].length}>
                <h3 id={`lessons-${group}`} className="font-display">{t(`learn.lessons.group.${group}`)}</h3>
                <ul aria-labelledby={`lessons-${group}`} className="c-covers">
                  {GROUPS[group].map((id) => <LessonRow key={id} id={id} title={t(`learn.lesson.${id}.title`)} lead={t(`learn.lesson.${id}.lead`)} />)}
                </ul>
              </div>
            ))}
          </div>
        </section>
        <section id="glossary" aria-labelledby="terms-h" className="scroll-mt-20">
          <SectionHead id="terms-h">{t('learn.terms.title')}</SectionHead>
          {entries(TERMS.map((g) => ({ id: g, term: t(`learn.term.${g}`), text: t(`learn.term.${g}.text`) })))}
        </section>
        <section aria-labelledby="mistakes-h">
          <SectionHead id="mistakes-h">{t('learn.mistakes.title')}</SectionHead>
          {entries(TAGS.map((g) => ({ id: g, term: t(`tag.${g}`), text: level(g, `learn.tag.${g}`), spot: level(g, `learn.tag.${g}.spot`) })))}
        </section>
      </div>
    </main>
  );
}
