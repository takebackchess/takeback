'use client';

import { useEffect, useState } from 'react';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import Cover from '@/components/comic/Cover';
import { LESSON_ART } from '@/lib/comic/lessons';
import { SOURCE, lessonKey, statusOf, stepsOf, type LessonId, type Status } from '@/lib/lessons/lesson';

/** A lesson's cover on the Learn page. The page is static, so it starts as the server wrote it; what this
 *  device keeps of the lesson (under way, or finished and when its check is due) is read once it is on screen. */
export default function LessonRow({ id, title, lead }: { id: LessonId; title: string; lead: string }) {
  const t = useT();
  const fmt = useFormat();
  const [kept, setKept] = useState<{ status: Status; now: number } | null>(null);
  useEffect(() => {
    let alive = true;
    // after the first paint, as a lesson reads it (components/learn/Lesson.tsx): storage and the clock are the device's
    Promise.resolve().then(() => {
      const now = Date.now();
      let status: Status | null = null;
      try { status = statusOf(localStorage.getItem(lessonKey(id)), id, now); } catch { /* storage blocked: a lesson not started */ }
      if (alive && status) setKept({ status, now });
    });
    return () => { alive = false; };
  }, [id]);

  const s = kept?.status, now = kept?.now ?? 0;
  const going = !!s && s.step !== 'check';
  const state = !s ? (SOURCE[id].themes.length ? '' : t('learn.lesson.row.own')) : s.step !== 'check' ? t('learn.lesson.at', { n: stepsOf(id).indexOf(s.step) + 1, total: stepsOf(id).length, step: t(`learn.lesson.step.${s.step}`) })
    : s.checkDue === undefined ? t('learn.lesson.row.done')
      : t(s.checkDue > now ? 'learn.lesson.row.checkOn' : 'learn.lesson.row.checkWas', { date: fmt.day(s.checkDue) });
  return (
    <Cover art={LESSON_ART[id]} href={`/learn/${id}`} label={s && !going ? title : `${t(going ? 'learn.lesson.continue' : 'learn.lesson.start')}: ${title}`} title={title} text={lead}
      // the line is kept for every cover: progress is read after the first paint and must not push the page down
      state={<p data-testid="lesson-state" className="min-h-5 text-sm font-semibold">{state}</p>} />
  );
}
