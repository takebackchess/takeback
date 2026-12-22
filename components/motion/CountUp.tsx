'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { countable } from '@/lib/motion';

const MS = 600;

// A number that counts up from 0 the first time it is seen. The real value is the element's text all along
// (for screen readers, find-in-page and tests); the counting copy is a pseudo-element drawn over it.
export function CountUp({ value, className }: { value: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const el = ref.current;
    const c = typeof value === 'number' || typeof value === 'string' ? countable(String(value)) : undefined;
    if (!el || done.current || !c || !c.n || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let raf = 0;
    const stop = () => { cancelAnimationFrame(raf); el.classList.remove('count-up'); delete el.dataset.n; };
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      done.current = true;
      const t0 = performance.now();
      const tick = (now: number) => {
        const p = Math.min(1, (now - t0) / MS);
        el.dataset.n = (c.n * (1 - (1 - p) ** 3)).toFixed(c.dec);
        el.classList.add('count-up');
        if (p < 1) raf = requestAnimationFrame(tick);
        else stop();
      };
      tick(t0);
    });
    io.observe(el);
    return () => { io.disconnect(); stop(); };
  }, [value]);
  return <span ref={ref} className={`relative ${className ?? ''}`.trim()}>{value}</span>;
}
