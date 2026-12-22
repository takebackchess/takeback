'use client';

import { useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { ButtonLink, SectionHead } from '@/components/ui';
import { OttoSays } from '@/components/mascot/OttoSays';
import { useT } from '@/components/i18n/I18nProvider';
import { GAME_LESSONS, LEVEL, loadProgress, type GameLessonId, type Progress } from '@/lib/masters/lessons';

/** The game lessons on /masters: the one to go on with as the button, then all of them with where you are in each. */
export default function LessonsCard() {
  const t = useT();
  const [kept, setKept] = useState<Partial<Record<GameLessonId, Progress>>>();
  useEffect(() => {
    let alive = true;
    // storage blocked: every lesson reads as not started
    Promise.all(GAME_LESSONS.map(async (id) => [id, await loadProgress(id)] as const)).then((all) => alive && setKept(Object.fromEntries(all)), () => alive && setKept({}));
    return () => { alive = false; };
  }, []);

  const under = (id: GameLessonId) => { const p = kept?.[id]; return !!p?.total && p.at > 0 && p.at <= p.total; };
  const going = GAME_LESSONS.find(under);
  const next = going ?? GAME_LESSONS.find((id) => !kept?.[id]?.done);
  const fresh = next === GAME_LESSONS[0] && !going;
  const isNew = !!kept && !GAME_LESSONS.some((id) => kept[id]?.at || kept[id]?.done);
  return (
    <section aria-labelledby="lessons-h" className="space-y-4">
      <div className="max-w-[48rem] space-y-1">
        <SectionHead id="lessons-h">{t('masters.lessons.title')}</SectionHead>
        {/* Otto until a lesson is begun */}
        <OttoSays pose={isNew ? 'read' : null}>{t('masters.lessons.card')}</OttoSays>
      </div>
      {next && (
        <ButtonLink variant="primary" href={`/masters/lessons/${next}`}>
          {fresh ? t('masters.lessons.start') : t(going ? 'masters.lessons.continue' : 'masters.lesson.nextLesson', { name: t(`masters.lesson.${next}.title`) })}
        </ButtonLink>
      )}
      <ol aria-label={t('masters.lessons.title')} className="grid gap-x-8 border-t-2 border-ink lg:grid-cols-2">
        {GAME_LESSONS.map((id) => {
          const p = kept?.[id];
          return (
            <li key={id} className="relative flex items-baseline justify-between gap-x-6 border-b border-rule py-3 transition-colors duration-150 hover:bg-surface-2 focus-within:bg-surface-2">
              <p className="min-w-0">
                <Link href={`/masters/lessons/${id}`} className="block font-bold text-ink no-underline after:absolute after:inset-0 after:content-['']">{t(`masters.lesson.${id}.title`)}</Link>
                <span className="block text-ink-soft">{t(`masters.lesson.${id}.teaches`)}</span>
              </p>
              <span data-testid="lesson-state" className={`shrink-0 text-end text-sm tabular-nums ${p && (under(id) || p.done) ? 'font-semibold' : 'text-ink-soft'}`}>
                {under(id) ? t('masters.lesson.at', { n: p!.at, total: p!.total! }) : p?.done ? t('masters.lessons.done') : t(`masters.lesson.level.${LEVEL[id]}`)}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
