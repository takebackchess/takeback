import type { ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import { ButtonLink } from '@/components/ui';
import { ROW_FIGURE, ROW_LINK } from '@/components/ui/Sheet';

// A section opened like a printed programme: its SectionHead and its figure or action on one line; the row draws
// the head's hairline above (globals.css).
export const PROGRAMME_HEAD = 'flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-2';
/** The note at the head's end ("About 19 minutes to go", "0 of 5 sessions"): one face for every such note. */
export const HEAD_NOTE = 'text-sm text-ink-soft tabular-nums';

/** The round schedule's sheet: 1.5px ink rule above and below, a soft rule between the rows. */
export const SCHEDULE = 'border-y-[1.5px] border-ink divide-y divide-rule-soft';

/** One round of the day's schedule: its number, its name over where it comes from, the time in its own column, then
 *  the count done as a figure. The next round is the yellow row (where you are) and carries the view's one button, full
 *  width under the row on a phone; the other rows are links. Grid and logical sides only, so it mirrors in Hebrew. */
export function ScheduleRow({ n, title, source, isNext, isDone, time, done, target, progress, href, action, children, ...props }: {
  n: number; title: string; source: string; isNext: boolean; isDone?: boolean; time?: string;
  done?: number; target?: number; progress?: string; href: string; action: string; children?: ReactNode;
  'data-testid'?: string;
}) {
  const soft = isDone ? 'text-ink-soft' : '';
  // on yellow the soft text is the row's own ink, in both schemes
  return (
    <li {...props} aria-current={isNext ? 'step' : undefined}
      className={`relative grid grid-cols-[2rem_minmax(0,1fr)_3.5rem] items-baseline gap-x-3 px-2 py-2.5 sm:grid-cols-[2.5rem_minmax(0,1fr)_auto_4rem_9rem] ${isNext
        ? 'bg-now text-on-now [--ink-soft:var(--on-now)]' : 'hover:bg-surface-2 focus-within:bg-surface-2'}`}>
      <span aria-hidden="true" className={`${ROW_FIGURE} ${soft}`}>{n}</span>
      <div className="min-w-0">
        <p>{isNext ? <span className="font-bold">{title}</span> : <Link className={ROW_LINK} href={href}>{title}</Link>}</p>
        {/* on a phone the time joins the source line, so the name keeps the row's width */}
        <p className="text-sm text-ink-soft">{source}{time && <span className="sm:hidden"> · {time}</span>}</p>
        {children}
      </div>
      <span className="whitespace-nowrap text-end text-sm text-ink-soft max-sm:hidden">{time}</span>
      <span className={`${ROW_FIGURE} text-end tabular-nums ${soft}`}>
        {target !== undefined && <><span aria-hidden="true">{done}/{target}</span><span className="sr-only">{progress}</span></>}
      </span>
      {/* every row keeps the button's column, so the times and counts line up down the sheet */}
      {isNext ? (
        <ButtonLink variant="primary" href={href} className="col-span-full mt-2 w-full self-center sm:col-span-1 sm:mt-0">
          {action}<span className="sr-only"> {title}</span>
        </ButtonLink>
      ) : <span className="max-sm:hidden" />}
    </li>
  );
}
