import { WIN_GONE } from '@/lib/analysis/classify';
import type { Bad } from '@/lib/analysis/mark';
import type { MoveClass } from '@/lib/types';
import type { Sign } from './MoveSign';

/** One sign, one kind (The Move Kind Rule). */
export const GLYPH: Record<Bad, Sign> = { inaccuracy: '?!', mistake: '?', blunder: '??', missedWin: 'missed' };
/** A move's sign: a won game thrown away whole gets the blunder's. */
export const signOf = (cls: MoveClass, drop: number) => (cls === 'missedWin' && drop >= WIN_GONE ? '??' : GLYPH[cls as Bad] as Sign | undefined);
// Glyph and label text in ink; only the blunder in the spot red (the one-red rule). The glyph and label text
// always go with it. Full literals so Tailwind sees them.
export const TEXT: Partial<Record<MoveClass, string>> = {
  inaccuracy: 'text-ink',
  mistake: 'text-ink',
  blunder: 'text-danger',
  missedWin: 'text-ink',
};
// Graph markers, told apart by shape (EvalGraph). Also the set of classes that count as mistakes.
export const MARK: Partial<Record<MoveClass, 'ring' | 'dot' | 'cross' | 'triangle'>> = {
  inaccuracy: 'ring',
  mistake: 'dot',
  blunder: 'cross',
  missedWin: 'triangle',
};
