'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { db } from '@/lib/db';
import { DAYS, EMPTY } from '@/lib/otto/play';
import { getOtto } from '@/lib/otto/book';
import { ottoSkipped } from '@/lib/settings';
import { RETURNING_KEY } from '@/lib/theme';

const FLAG = 'data-returning';
const watch = (f: () => void) => { const o = new MutationObserver(f); o.observe(document.documentElement, { attributeFilter: [FLAG] }); return () => o.disconnect(); };
/** Whether games or solved work are stored here, as the attribute on <html> says. CSS hides the other half of the home page; this keeps
 *  its main heading out of the document too, so there is one h1. */
export const useReturning = () => useSyncExternalStore(watch, () => document.documentElement.hasAttribute(FLAG), () => false);

/** Keeps the returning-player flag (read before paint by the layout's script) in step with what is stored here: games, or
 *  anything solved without them. In the middle of Otto's week a solved puzzle does not take Otto's page away; games do, and so does skipping it. */
export default function ReturningFlag() {
  useEffect(() => {
    void Promise.all([getOtto().catch(() => EMPTY), ottoSkipped(), ...[db.games, db.puzzleAttempts, db.puzzleRuns, db.blindfoldRuns, db.memoryRuns, db.masterGuesses].map((t) => t.count())] as const).then(([otto, skipped, games, ...solved]) => {
      const n = games || +skipped || (otto.days.length % DAYS || otto.now ? 0 : Math.max(...solved));
      try { if (n) localStorage.setItem(RETURNING_KEY, '1'); else localStorage.removeItem(RETURNING_KEY); } catch { /* storage blocked: the attribute alone */ }
      document.documentElement.toggleAttribute(FLAG, n > 0);
    }).catch(() => {});
  }, []);
  return null;
}
