'use client';

import { useRef, type ReactNode } from 'react';

/** A page's views as the profile's ruled strip (ProfileStrip): the chosen one underlined in ink (2px). An ARIA tab list
 *  with roving focus and arrow keys; `children` sit at the strip's end. Wrap the shown view in TabPanel with the same id. */
export function Tabs<T extends string>({ id, label, tabs, value, onChange, children, className = '' }: {
  id: string; label: string; tabs: { value: T; label: string }[]; value: T; onChange: (v: T) => void; children?: ReactNode; className?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const n = tabs.length;
  const index = Math.max(0, tabs.findIndex((x) => x.value === value));
  const go = (i: number) => { const j = (i + n) % n; refs.current[j]?.focus(); onChange(tabs[j].value); };
  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
    const next = { ArrowRight: rtl ? -1 : 1, ArrowLeft: rtl ? 1 : -1 }[e.key];
    if (next) go(i + next);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(n - 1);
    else return;
    e.preventDefault();
  };
  return (
    <div className={`tabs flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-rule ${className}`.trim()}>
      {/* one line: too wide for a phone, it scrolls sideways rather than drop a tab alone onto a second line */}
      <div role="tablist" aria-label={label} className="flex min-w-0 max-w-full gap-x-3 overflow-x-auto whitespace-nowrap sm:gap-x-6">
        {tabs.map((x, i) => (
          <button key={x.value} ref={(el) => { refs.current[i] = el; }} type="button" role="tab" id={`${id}-${x.value}`}
            aria-selected={i === index} aria-controls={`${id}-panel`} tabIndex={i === index ? 0 : -1}
            onClick={() => onChange(x.value)} onKeyDown={(e) => onKeyDown(e, i)}
            className={`inline-flex min-h-11 items-center text-base hover:text-ink sm:text-[1.125rem] ${
              i === index ? 'font-medium text-ink underline decoration-ink decoration-2 underline-offset-8' : 'text-ink-soft'}`}>
            {x.label}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}

/** The shown view of a Tabs strip with the same `id`; `bare` (no strip shown): a plain div. Always the same element,
 *  so showing the strip doesn't remount the children and lose their state (an import's status line). */
export function TabPanel({ id, value, bare, children, className }: { id: string; value: string; bare?: boolean; children: ReactNode; className?: string }) {
  return bare
    ? <div className={className}>{children}</div>
    : <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${value}`} className={className}>{children}</div>;
}
