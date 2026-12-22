import { useSyncExternalStore } from 'react';
import type { WeekId } from '@/lib/firstWeek';

// The first-week step whose button was pressed last, for this tab: its page greets you with what to do there.
const KEY = 'blindspot:step';
const subs = new Set<() => void>();
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const stepSent = (): WeekId | null => { try { return sessionStorage.getItem(KEY) as WeekId | null; } catch { return null; } };
export function sendStep(id: WeekId | null) {
  try { if (id) sessionStorage.setItem(KEY, id); else sessionStorage.removeItem(KEY); } catch { /* storage blocked: no note */ }
  subs.forEach((f) => f());
}
export const useStepSent = () => useSyncExternalStore(subscribe, stepSent, () => null);
