import type { HTMLAttributes, ReactNode } from 'react';
import Link from '@/components/LocaleLink';

// An "at a glance" strip under a page header, drawn as a line of the wall chart (D13): an ink frame, ink rules
// between the cells, the figure large in the condensed face. Every cell draws its start and top rule; the grid is pulled 1px up and 1px toward the start and clipped, so the
// first column and first row lose theirs, however many columns auto-fit lays out. An empty track draws nothing.
// Borders, not backgrounds, so forced colours keep them.
export function StatRow({ className = '', children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`stat-row overflow-hidden border-[1.5px] border-ink bg-surface ${className}`.trim()} {...props}>
      <div className="-ms-px -mt-px grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] [&>*]:border-s [&>*]:border-t [&>*]:border-ink [&>*]:px-5 [&>*]:py-4 max-sm:[&>*:last-child:nth-child(odd)]:col-span-2">
        {children}
      </div>
    </div>
  );
}

const FIGURE = 'font-num text-[2.75rem] font-bold leading-none tabular-nums';
// a word as the figure ("Opening error", de "Grundreihenschwäche") at section size overflows a phone cell
const WORD = 'text-title font-semibold [overflow-wrap:anywhere] hyphens-auto';
const SAYS = 'text-title font-medium tabular-nums';
const LABEL = 'text-sm text-ink-soft';

// When the label already says the number ("Training streak: 3 days"), pass labelSaysValue so a screen
// reader doesn't hear it twice. With href the whole cell is the link (the figure stays its first span).
export function Stat({ value, label, labelSaysValue = false, href, className = '', ...props }:
  { value: ReactNode; label: ReactNode; labelSaysValue?: boolean; href?: string } & Omit<HTMLAttributes<HTMLElement>, 'children'>) {
  const cell = `flex min-w-0 flex-col gap-0.5 ${className}`.trim();
  const figure = typeof value === 'string' && /^\p{L}/u.test(value.trim()) ? WORD : FIGURE;
  const link = 'link group-hover:decoration-2';
  if (href) return (
    // the outline sits inside the cell, as the table clips anything outside it; important, as the global
    // :focus-visible rule is unlayered and would beat a layered utility
    <Link href={href} className={`group ${cell} no-underline transition-colors duration-150 hover:bg-surface-2 focus-visible:outline-offset-[-4px]!`} {...props}>
      {labelSaysValue
        ? <span className={`${SAYS} ${link}`}>{label}</span>
        : <><span className={figure}>{value}</span><span className={`text-sm ${link}`}>{label}</span></>}
    </Link>
  );
  return (
    <div className={cell} {...props}>
      {labelSaysValue
        ? <p className={SAYS}>{label}</p>
        : <><p className={figure}>{value}</p><p className={LABEL}>{label}</p></>}
    </div>
  );
}
