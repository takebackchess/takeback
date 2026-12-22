'use client';

import { useRef } from 'react';

/** One segment of a row of options: a cell of the chart; the chosen one is ink, as a pressed button is (yellow is only
 *  "where you are"; the plate is the primary action's). Also the plan's training days and the profile's speed filter, in a TRACK. */
export const optionClass = (chosen: boolean) =>
  `min-h-11 grow whitespace-nowrap px-3.5 text-sm leading-tight transition-colors duration-150 focus-visible:outline-offset-[-3px]! ${
    chosen ? 'bg-ink font-bold text-paper' : 'bg-surface text-ink-soft hover:text-ink'}`;

/** The track a row of options sits in: one ink frame, a rule between the cells (the ink showing through a 1px gap).
 *  Too wide for a phone, it wraps to a second row of cells that fill the width, rather than cut the last one off. */
export const TRACK = 'inline-flex max-w-full flex-wrap items-stretch gap-px border-[1.5px] border-ink bg-ink';

// A segmented control, adapted from 21st.dev (@ddoemonn/segmented-control): an ARIA radio group with roving
// focus and arrow keys, set as a row of cells.
export function Segmented<T extends string>({ label, options, value, onChange, className = '' }: {
  label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; className?: string;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const n = options.length;
  const index = Math.max(0, options.findIndex((o) => o.value === value));
  const go = (i: number) => { const j = (i + n) % n; buttons.current[j]?.focus(); onChange(options[j].value); };
  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = { ArrowRight: rtl ? -1 : 1, ArrowDown: 1, ArrowLeft: rtl ? 1 : -1, ArrowUp: -1 }[e.key];
    if (next) go(i + next);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(n - 1);
    else return;
    e.preventDefault();
  };
  return (
    <div role="radiogroup" aria-label={label} className={`${TRACK} ${className}`.trim()}>
      {options.map((o, i) => (
        <button key={o.value} ref={(el) => { buttons.current[i] = el; }} type="button" role="radio" aria-checked={i === index}
          tabIndex={i === index ? 0 : -1} onClick={() => onChange(o.value)} onKeyDown={(e) => onKeyDown(e, i)}
          className={optionClass(i === index)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
