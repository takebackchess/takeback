import { fromFen, type Placement } from './positions';
import { score, type Diff } from './score';

export type Phase = 'settings' | 'study' | 'rebuild' | 'result';
export type RunState =
  | { phase: 'settings' }
  | { phase: 'study'; fen: string; count: number; left?: number }
  | { phase: 'rebuild'; fen: string; count: number; timedOut: boolean }
  | { phase: 'result'; fen: string; count: number; answer: Placement; diff: Diff };
export type RunEvent =
  | { type: 'start'; fen: string; count: number; seconds: number } // seconds 0 = unlimited
  | { type: 'tick' }
  | { type: 'ready' }
  | { type: 'submit'; answer: Placement }
  | { type: 'again' }
  | { type: 'abandon' };

/** Pure run state machine. Only `submit` produces a Diff, so an abandoned run has nothing to record. */
export function reduce(s: RunState, e: RunEvent): RunState {
  switch (e.type) {
    case 'start':
      return s.phase === 'settings' || s.phase === 'result'
        ? { phase: 'study', fen: e.fen, count: e.count, left: e.seconds || undefined }
        : s;
    case 'tick':
      if (s.phase !== 'study' || s.left === undefined) return s;
      return s.left > 1 ? { ...s, left: s.left - 1 } : { phase: 'rebuild', fen: s.fen, count: s.count, timedOut: true };
    case 'ready':
      return s.phase === 'study' ? { phase: 'rebuild', fen: s.fen, count: s.count, timedOut: false } : s;
    case 'submit':
      return s.phase === 'rebuild'
        ? { phase: 'result', fen: s.fen, count: s.count, answer: e.answer, diff: score(fromFen(s.fen), e.answer) }
        : s;
    case 'again':
    case 'abandon':
      return { phase: 'settings' };
  }
}
