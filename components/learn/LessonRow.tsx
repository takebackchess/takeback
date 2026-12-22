'use client';

import { useEffect, useState } from 'react';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import { lessonKey, statusOf, stepsOf, type LessonId, type Status } from '@/lib/lessons/lesson';

/** A lesson's row in the Learn page's list. The page is static, so the row starts as the server wrote it; what this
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
  const state = !s ? '' : s.step !== 'check' ? t('learn.lesson.at', { n: stepsOf(id).indexOf(s.step) + 1, total: stepsOf(id).length, step: t(`learn.lesson.step.${s.step}`) })
    : s.checkDue === undefined ? t('learn.lesson.row.done')
      : t(s.checkDue > now ? 'learn.lesson.row.checkOn' : 'learn.lesson.row.checkWas', { date: fmt.day(s.checkDue) });
  const action = t(going ? 'learn.lesson.continue' : 'learn.lesson.start');
  return (
    // the row is the link (its title stretched over it); the action word at the end is the link's look, not a second target
    <li className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-rule py-3 transition-colors duration-150 hover:bg-surface-2 focus-within:bg-surface-2">
      <p className="min-w-0 flex-1 basis-64">
        <Link href={`/learn/${id}`} aria-label={`${action}: ${title}`} className="block text-title font-bold text-ink no-underline after:absolute after:inset-0 after:content-['']">{title}</Link>
        <span className="block text-ink-soft">{lead}</span>
        {/* the line is kept for every row: progress is read after the first paint and must not push the list down */}
        <span data-testid="lesson-state" className="mt-1 block min-h-5 text-sm font-medium">{state}</span>
      </p>
      <span aria-hidden="true" className="link">{action}</span>
    </li>
  );
}
