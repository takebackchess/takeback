'use client';

import { useEffect, useRef } from 'react';
import { PanelArt } from '@/components/comic/Panel';
import { useT } from '@/components/i18n/I18nProvider';
import { WeekDays } from '@/components/plan/WeekDays';
import { Button, ButtonLink } from '@/components/ui';
import { partName } from '@/lib/plan/pictures';
import { isOver } from '@/lib/plan/run';
import type { Run } from '@/lib/plan/session';

/** The ending: the time it took, what was found in each part, and what comes back. */
export function RunEnd({ run, onMore }: { run: Run; onMore: () => void }) {
  const t = useT();
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus({ preventScroll: true }); window.scrollTo(0, 0); }, []);
  const count = Math.floor(run.ms / 60_000), played = run.answers.filter((a) => run.parts[a.part]?.kind !== 'memory');
  const [y, m, d] = run.day.split('-').map(Number), tomorrow = new Date(y, m - 1, d + 2).getTime();
  const back = run.answers.filter((a) => !a.solved && a.back !== undefined && a.back < tomorrow);
  const shown = back.filter((a) => a.panel).slice(0, 3);

  return (
    <>
      <section aria-labelledby="run-h" data-testid="run-end">
        <h1 id="run-h" ref={head} tabIndex={-1} className="text-headline font-bold text-balance outline-none">
          {count ? t('plan.run.took', { count }) : t('plan.run.short')}{played.length > 0 && ` ${t('plan.run.found', { found: played.filter((a) => a.solved).length, count: played.length })}`}
        </h1>
        {run.answers.length > 0 && (
          <table className="mt-4 w-full">
            <tbody>
              {run.parts.flatMap((p, i) => ([undefined, 'like', 'level'] as const).map((as) => {
                const mine = run.answers.filter((a) => a.part === i && a.as === as);
                return mine.length > 0 && (
                  <tr key={`${i}${as}`} className="border-t border-rule">
                    <th scope="row" className="py-2 pe-4 text-start font-normal">{t(as ? `plan.part.${as}` : partName(p))}</th>
                    <td className="whitespace-nowrap py-2 text-end font-bold tabular-nums">{p.kind === 'memory' ? t('plan.run.boards', { count: mine.length }) : t('plan.run.of', { found: mine.filter((a) => a.solved).length, count: mine.length })}</td>
                  </tr>
                );
              }))}
            </tbody>
          </table>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          <ButtonLink variant="primary" href="/plan">{t('plan.run.finish')}</ButtonLink>
          <Button onClick={onMore}>{isOver(run.ms, run) ? t('plan.run.more') : t('plan.goOn', { done: Math.floor(run.ms / 60_000), minutes: run.minutes + run.extra })}</Button>
        </div>
      </section>
      <div className={back.length ? 'c-plan-two grid' : 'contents'}>
        {back.length > 0 && (
          <section aria-labelledby="run-back-h" className="box rounded-md border border-rule bg-surface p-4 sm:px-6" data-testid="run-back">
            <h2 id="run-back-h" className="text-title font-bold">{t('plan.run.back', { count: back.length })}</h2>
            {shown.length > 0 && (
              <ul className="c-plan-back">
                {shown.map((a) => (
                  <li key={a.id}>
                    <div aria-hidden="true" className="c-panel"><PanelArt p={a.panel!} /></div>
                    <p>{a.move ? t('plan.run.move', { move: a.move }) : t(run.parts[a.part]?.kind === 'opening' ? 'plan.run.line' : 'plan.run.puzzle')}</p>
                  </li>
                ))}
              </ul>
            )}
            {back.length > shown.length && shown.length > 0 && <p className="mt-3 text-ink-soft">{t('plan.run.andMore', { count: back.length - shown.length })}</p>}
          </section>
        )}
        <section aria-labelledby="run-week-h" className={back.length ? 'box rounded-md border border-rule bg-surface p-4 sm:px-6' : undefined}>
          <h2 id="run-week-h" className="text-title font-bold">{t('plan.yourWeek')}</h2>
          <WeekDays />
        </section>
      </div>
    </>
  );
}
