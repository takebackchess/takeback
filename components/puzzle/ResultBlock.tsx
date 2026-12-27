'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';

type Props = {
  verdict: ReactNode;
  /** on the verdict line */
  verdictTestid?: string;
  /** on the ruled block */
  testid?: string;
  /** the verdict's colour, if any */
  tone?: string;
  /** the figures and detail under the verdict, inside the rules */
  children?: ReactNode;
  /** one primary next action first, then a quiet way back */
  actions?: ReactNode;
  className?: string;
  /** false keeps the page where it is (a streak's board stays put under its miss) */
  scroll?: boolean;
  /** one column: the actions stay at the foot of the screen, in thumb reach, while the detail runs on behind them */
  stick?: boolean;
  /** small print after the actions */
  after?: ReactNode;
};

/** Every result after a drill or run has this shape (D13): the verdict line, its figures between two ink rules, then
 *  the actions. Once up, the block takes focus (a group named by the verdict, so a screen reader says the verdict) and
 *  the result scrolls into view below the sticky nav, without smooth scrolling, so reduced motion holds. */
export default function ResultBlock({ verdict, verdictTestid, testid, tone = '', children, actions, className = '', scroll = true, stick, after }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const block = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    block.current?.focus({ preventScroll: true });
    if (scroll) box.current?.scrollIntoView({ block: 'nearest' });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, as it comes up
  useEffect(() => {
    if (!stick) return;
    const { style } = document.documentElement;
    style.setProperty('--foot', '5rem'); // what else stands at the foot of the screen keeps clear of the actions (SaveFailed)
    return () => { style.removeProperty('--foot'); };
  }, [stick]);
  return (
    <div ref={box} className={`scroll-mt-16 scroll-mb-4 space-y-4 ${className}`}>
      <div ref={block} tabIndex={-1} role="group" aria-labelledby={id} data-testid={testid} className={`space-y-2 border-t-[1.5px] border-ink py-4 outline-none ${stick ? 'stack:pt-3 side:border-b-[1.5px]' : 'border-b-[1.5px]'}`}>
        <p id={id} data-testid={verdictTestid} className={`text-title font-semibold tabular-nums ${tone}`}>{verdict}</p>
        {children}
      </div>
      {actions && <div className={`flex flex-wrap items-center gap-x-5 gap-y-3 ${stick ? 'stack:sticky stack:bottom-0 stack:z-10 stack:!mt-0 stack:border-t-[1.5px] stack:border-ink stack:bg-[var(--ground)] stack:py-2' : ''}`}>{actions}</div>}
      {after}
    </div>
  );
}
