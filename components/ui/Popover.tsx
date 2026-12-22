'use client';

import { useId, useRef, type ReactNode } from 'react';
import { buttonClass } from './Button';

// A non-modal panel anchored to its trigger, adapted from 21st.dev (@pearpages/popover) onto the browser's own
// Popover API: the top layer, Escape and outside-click dismissal and focus return come from the platform.
// `label` is the trigger's content; pass `name` when that content is an icon.
export function Popover({ label, name, title, close, children, className = '' }: {
  label: ReactNode; name?: string; title: string; close: string; children: ReactNode; className?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  // Opens under the trigger, aligned to its end edge, kept inside the viewport.
  const place = (e: React.ToggleEvent<HTMLDivElement>) => {
    if (e.newState !== 'open' || !trigger.current) return;
    const el = e.currentTarget, r = trigger.current.getBoundingClientRect(), rtl = getComputedStyle(el).direction === 'rtl';
    const left = rtl ? r.left : r.right - el.offsetWidth;
    el.style.left = `${Math.max(8, Math.min(left, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${Math.max(8, r.bottom + 8 + el.offsetHeight > innerHeight ? r.top - el.offsetHeight - 8 : r.bottom + 8)}px`;
    el.querySelector<HTMLElement>('input, select, button')?.focus();
  };
  return (
    <>
      <button ref={trigger} type="button" popoverTarget={id} aria-haspopup="dialog" aria-label={name} title={name} className={buttonClass('secondary', className)}>{label}</button>
      <div id={id} popover="auto" role="dialog" aria-labelledby={`${id}-t`} onToggle={place}
        className="fixed m-0 w-[min(26rem,calc(100vw-16px))] rounded-md border border-rule-strong bg-surface p-4 text-ink">
        <h2 id={`${id}-t`} className="font-semibold">{title}</h2>
        <div className="mt-3">{children}</div>
        <div className="mt-4 flex justify-end">
          <button type="button" popoverTarget={id} popoverTargetAction="hide" className={buttonClass('secondary')}>{close}</button>
        </div>
      </div>
    </>
  );
}
