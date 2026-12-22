'use client';

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { db } from '@/lib/db';
import { RETURNING_KEY } from '@/lib/theme';

const FLAG = 'data-returning';
const watch = (f: () => void) => { const o = new MutationObserver(f); o.observe(document.documentElement, { attributeFilter: [FLAG] }); return () => o.disconnect(); };
/** Whether games or solved work are stored here, as the attribute on <html> says. CSS hides the other half of the home page; this keeps
 *  its main heading out of the document too, so there is one h1. */
export const useReturning = () => useSyncExternalStore(watch, () => document.documentElement.hasAttribute(FLAG), () => false);
export const NewVisitor = ({ children }: { children: ReactNode }) => (useReturning() ? null : children);

/** Keeps the returning-player flag (read before paint by the layout's script) in step with what is stored here: games, or
 *  anything solved without them. */
export default function ReturningFlag() {
  useEffect(() => {
    void Promise.all([db.games, db.puzzleAttempts, db.puzzleRuns, db.blindfoldRuns, db.memoryRuns, db.masterGuesses].map((t) => t.count())).then((all) => {
      const n = Math.max(...all);
      try { if (n) localStorage.setItem(RETURNING_KEY, '1'); else localStorage.removeItem(RETURNING_KEY); } catch { /* storage blocked: the attribute alone */ }
      document.documentElement.toggleAttribute(FLAG, n > 0);
    }).catch(() => {});
  }, []);
  return null;
}
