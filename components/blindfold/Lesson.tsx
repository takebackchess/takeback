'use client';

import { useState } from 'react';
import DrillBoard from './DrillBoard';
import { Button } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';
import type { MsgKey } from '@/lib/i18n/t';
import { LESSONS } from '@/lib/blindfold/lessons';
import type { StageSlug } from '@/lib/blindfold/stages';
import { LEFT, RIGHT, SPLIT } from '@/app/[locale]/blindfold/shared';

/** How to do a stage, then its worked example, one picture at a time. */
export default function Lesson({ slug, read, onStart }: { slug: StageSlug; read: (text: string) => void; onStart: () => void }) {
  const t = useT();
  const [n, setN] = useState(0);
  const steps = LESSONS[slug];
  const words = (i: number) => t(`blindfold.lesson.${slug}.step.${i + 1}` as MsgKey);
  function go(i: number) {
    setN(i);
    read(words(i));
  }
  const last = n === steps.length - 1;
  return (
    <div className={SPLIT}>
      <div className={`${RIGHT} max-w-[40rem] side:row-start-1`}>
        <section className="space-y-1">
          <h2 className="text-title font-semibold">{t('blindfold.how')}</h2>
          <p>{t(`blindfold.lesson.${slug}.how`)}</p>
        </section>
        <section className="space-y-1">
          <h2 className="text-title font-semibold">{t('blindfold.expect')}</h2>
          <p>{t(`blindfold.lesson.${slug}.expect`)}</p>
        </section>
      </div>
      <div className={LEFT}><DrillBoard {...steps[n]} label={t('blindfold.lessonBoard')} /></div>
      <div className={`${RIGHT} max-w-[40rem] side:row-start-2`}>
        <section aria-label={t('blindfold.example')} className="border-y-2 border-ink py-4">
          <p className="text-sm text-ink-soft tabular-nums">{t('blindfold.exampleStep', { n: n + 1, of: steps.length })}</p>
          {/* room for the longest one, so the buttons below hold still from picture to picture */}
          <p aria-live="polite" data-testid="lesson-step" className="mt-1 min-h-[7.5rem] sm:min-h-[4.8rem]">{words(n)}</p>
        </section>
        <div className="flex flex-wrap gap-3">
          <Button aria-disabled={n === 0} onClick={() => n > 0 && go(n - 1)}>{t('blindfold.stepBack')}</Button>
          <Button aria-disabled={last} onClick={() => !last && go(n + 1)}>{t('blindfold.stepNext')}</Button>
          <Button variant="primary" onClick={onStart}>{t('blindfold.startPractice')}</Button>
        </div>
      </div>
    </div>
  );
}
