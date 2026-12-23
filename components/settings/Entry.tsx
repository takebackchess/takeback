import type { ReactNode } from 'react';

// The entry form (Import, Settings): a label column, a field column and a notes column on one ruled sheet, ruled as
// .sheet is (globals.css): a 1.5px ink rule above and below, a 1px soft rule between rows, a group's head on an ink
// rule; no sides, no fill, no corners. On a phone the label sits above its field and the note under it.

/** The sheet the groups sit on; the page header's rule (PageHeader) is its top. */
export const FORM = 'box bg-surface px-4 sm:px-6';
/** A group (a <section> or <form>): on an ink rule, except the first, which has the sheet's. */
export const GROUP = 'border-t-[1.5px] border-ink first:border-t-0';
/** A note: soft ink, beside the field on a desktop, under it on a phone. */
export const NOTE = 'text-sm text-ink-soft';
/** A text field or a select: the field box of components/ui Field, without its label. */
export const FIELD = 'block w-full min-h-11 rounded-sm border border-ink-soft bg-surface px-3 py-2 text-ink' +
  ' file:me-3 file:cursor-pointer file:rounded-sm file:border file:border-rule file:bg-surface-2 file:px-3 file:py-1 file:font-medium file:text-ink';
// Checkboxes and radios drawn here, not by the browser: in dark, Chrome's own unchecked box is a dim edge on a dark
// fill, under 3:1. Still native inputs (keyboard, name, state); the edge is --ink-soft (4.5:1 on paper and surface in
// both schemes, docs/design/contrast-check.mjs), the global :focus-visible ring shows focus, and forced colours get
// the browser's own widget back.
const MARK = 'size-5 shrink-0 cursor-pointer appearance-none border-[1.5px] border-ink-soft bg-surface checked:border-accent checked:bg-accent' +
  ' disabled:cursor-not-allowed disabled:opacity-50 forced-colors:appearance-auto';
/** A checkbox: the tick cut from a square of the text-on-accent colour. */
export const CHECK = `${MARK} grid place-content-center rounded-[2px] before:hidden before:size-3 before:bg-accent-ink before:content-['']` +
  ' before:[clip-path:polygon(14%_44%,0_65%,50%_100%,100%_16%,80%_0%,43%_62%)] checked:before:block';
/** A radio: the accent dot inside a ring of the field colour. */
export const RADIO = `${MARK} rounded-full checked:shadow-[inset_0_0_0_3.5px_var(--surface)]`;
/** A checkbox or radio with its own label, as an option in a row's field column. */
export const OPTION = 'flex min-h-11 items-center gap-3';

// three columns from lg; between md and lg the note goes under the field, where it has room to read
const ROW = 'grid gap-x-6 gap-y-1 border-t border-rule-soft py-2.5 md:grid-cols-[12rem_minmax(0,1fr)] md:items-baseline' +
  ' lg:grid-cols-[12rem_minmax(0,24rem)_minmax(0,1fr)]';

/** A group's head: its name in the section head's face (as the sheet's GroupRow), then `aside` (a saved line) in soft ink. */
export function GroupHead({ id, children, aside }: { id: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-4 pb-1.5 pt-5">
      <h2 id={id} className="group-head scroll-mt-16">{children}</h2>
      {aside}
    </div>
  );
}

/** A row: the label (a <label> when `htmlFor` names the field, else a span a group can be labelled by), the field,
 *  the note. */
/** A row: the label (a <label> when `htmlFor` names the field, else a span a group can be labelled by), the field,
 *  the note. A `check` row holds one checkbox: centred on the label's first line, and on a phone before the label on
 *  its line, the note under the label. */
export function Row({ label, htmlFor, labelId, note, check = false, children }: { label?: ReactNode; htmlFor?: string; labelId?: string; note?: ReactNode; check?: boolean; children: ReactNode }) {
  const lbl = `font-bold ${check ? 'col-start-2 row-start-1 md:col-start-1' : ''}`;
  return (
    <div className={`${ROW} ${check ? 'grid-cols-[auto_minmax(0,1fr)] max-md:gap-x-3 md:items-start' : ''}`}>
      {label && (htmlFor
        ? <label htmlFor={htmlFor} id={labelId} className={lbl}>{label}</label>
        : <span id={labelId} className={lbl}>{label}</span>)}
      <div className={check ? 'col-start-1 row-start-1 flex h-[1lh] items-center md:col-start-2' : 'min-w-0 md:col-start-2'}>{children}</div>
      {note && <div className={`${NOTE} space-y-1 ${check ? 'col-start-2' : ''} md:col-start-2 lg:col-start-3`}>{note}</div>}
    </div>
  );
}
