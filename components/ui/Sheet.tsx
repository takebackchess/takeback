import type { ReactNode, TableHTMLAttributes } from 'react';

// D13's sheet: the ruled paper every list sits on (globals.css `.sheet`). A 1.5px ink rule above and below, a 1px
// soft rule between rows, a group's row on an ink rule; no sides, no fill, no corners. Only a cell that holds a
// result gets a full ink border (RESULT_CELL), as on the home wall chart.

/** The page's title on a sheet: condensed 52/50, 40/40 on a phone; `long` (a fact that would run past two lines at
 *  375px) sets it 32/34 there. */
export const sheetTitle = (long = false) =>
  `font-display font-bold text-balance ${long ? 'text-section' : 'text-[2.5rem] leading-[2.5rem]'} sm:text-headline`;

/** A figure in a row (a date, a count, a score, a clock): condensed 22/26. */
export const ROW_FIGURE = 'font-num text-[1.375rem] leading-[1.625rem] font-bold';

/** A column head: 13/18, soft ink, sentence case. */
export const COL_HEAD = 'px-2 pb-1.5 pt-3 text-xs font-normal text-ink-soft first:ps-0 last:pe-0';

/** A row: 44px, 56 with a second line. */
export const ROW_CELLS = 'h-11 [&>td]:px-2 [&>td]:py-1.5 [&>td:first-child]:ps-0 [&>td:last-child]:pe-0';
/** A row that is one link (ROW_LINK): it greys on hover and focus. */
export const ROW = `${ROW_CELLS} hover:bg-surface-2 focus-within:bg-surface-2`;

/** The row's link, stretched over its row (.sheet makes each row the containing block). */
export const ROW_LINK = "font-bold text-ink no-underline after:absolute after:inset-0 after:content-['']";

/** A cell holding a result (1, ½, 0): the wall chart's 1.5px ink cell. */
export const RESULT_CELL = 'border-[1.5px] border-ink bg-surface text-center font-num text-[1.75rem] leading-none font-bold';

export function Sheet({ className = '', ...props }: TableHTMLAttributes<HTMLTableElement>) {
  return <table className={`sheet ${className}`} {...props} />;
}

/** A group's row: its name in the section head's face (.group-head) on an ink rule, then `aside` (a score, a count) in soft ink. */
export function GroupRow({ span, children, aside, testid }: { span: number; children: ReactNode; aside?: ReactNode; testid?: string }) {
  return (
    <tr className="sheet-group">
      <th scope="rowgroup" colSpan={span} data-testid={testid} className="group-head pb-1.5 pt-5 text-start">
        {children}{aside && <span className="ms-3 text-ink-soft">{aside}</span>}
      </th>
    </tr>
  );
}
