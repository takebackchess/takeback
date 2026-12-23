import type { MoveClass } from '@/lib/types';

export const GLYPH: Partial<Record<MoveClass, string>> = { inaccuracy: '?!', mistake: '?', blunder: '??', missedWin: '?' };
/** A move's sign: a won game thrown away whole gets the blunder's. */
export const signOf = (cls: MoveClass, drop: number) => (cls === 'missedWin' && drop >= 30 ? '??' : GLYPH[cls]);
// Glyph and label text in ink; only the blunder in the spot red (the one-red rule). The glyph and label text
// always go with it. Full literals so Tailwind sees them.
export const TEXT: Partial<Record<MoveClass, string>> = {
  inaccuracy: 'text-ink',
  mistake: 'text-ink',
  blunder: 'text-danger',
  missedWin: 'text-ink',
};
// The glyph as a chip (D11): the blunder in the danger tint, the mistake and the missed win in gold, the inaccuracy plain.
export const CHIP: Partial<Record<MoveClass, string>> = {
  inaccuracy: 'bg-surface-2 text-ink',
  mistake: 'bg-[color-mix(in_srgb,var(--mark)_16%,var(--surface))] text-ink',
  blunder: 'bg-[color-mix(in_srgb,var(--danger)_12%,var(--surface))] text-danger',
  missedWin: 'bg-[color-mix(in_srgb,var(--mark)_16%,var(--surface))] text-ink',
};
// Graph markers, told apart by shape (EvalGraph). Also the set of classes that count as mistakes.
export const MARK: Partial<Record<MoveClass, 'ring' | 'dot' | 'cross' | 'triangle'>> = {
  inaccuracy: 'ring',
  mistake: 'dot',
  blunder: 'cross',
  missedWin: 'triangle',
};
