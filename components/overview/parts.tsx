import type { ReactNode } from 'react';

// The overview's sheet rules, kept here until they join the shared sheet primitive the games and puzzles pages are
// getting: 1.5px ink rule above and below, 1px soft rule between rows, no sides, no fill, no radius.
export const SHEET = 'mt-4 w-full border-collapse border-y-[1.5px] border-ink';
export const SHEET_HEAD = 'text-xs text-ink-soft';
/** The blank sheet's rows (nothing written yet): the first is yellow, where you start. */
export const BLANK = ['bg-now', '', ''];

export function SheetHead({ id, children }: { id: string; children: ReactNode }) {
  return <h2 id={id} className="font-display text-section font-bold">{children}</h2>;
}
