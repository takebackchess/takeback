// A square tile holding a 16px glyph in currentColor (D11): the plan's step tiles, a page's sections, a list's kinds.
// Pass one of GLYPH's names or your own 16-unit path. Decorative: the words beside it carry the meaning.
export const GLYPH = {
  clock: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm.8 3.5v3.2l2.6 1.5-.8 1.3-3.4-2V4.5z',
  chart: 'M2 13h12v1.5H2zM3 12V8h2.5v4zm3.75 0V3h2.5v9zM10.5 12V6H13v6z',
  target: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 2a5 5 0 1 1 0 10A5 5 0 0 1 8 3zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  book: 'M3 2h8l2 2v10H3zm2 4v1h6V6zm0 3v1h6V9z',
  search: 'M7 1a6 6 0 1 0 3.5 10.9l3.3 3.3 1.4-1.4-3.3-3.3A6 6 0 0 0 7 1zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8z',
  star: 'M8 1l2 5h5l-4 3 2 6-5-4-5 4 2-6-4-3h5z',
  grid: 'M2 2h5v5H2zm7 0h5v5H9zM2 9h5v5H2zm7 0h5v5H9z',
  pawn: 'M8 2a2.5 2.5 0 0 0-1.6 4.4C5.6 7 5 7.8 5 9h1.5l-1 3.5H4V14h8v-1.5h-1.5L9.5 9H11c0-1.2-.6-2-1.4-2.6A2.5 2.5 0 0 0 8 2z',
  king: 'M7.25 1h1.5v1.5h1.5V4h-1.5v1.6A3 3 0 0 1 11 8.5c0 1-.5 1.9-1.2 2.5H12v1.5H4V11h2.2A3.2 3.2 0 0 1 5 8.5a3 3 0 0 1 2.25-2.9V4h-1.5V2.5h1.5zM3 13.5h10V15H3z',
  eye: 'M1 8s2.5-5 7-5 7 5 7 5-2.5 5-7 5-7-5-7-5zm7 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  bolt: 'M9 1 3 9h4l-1 6 6-8H8z',
  tick: 'M6.5 11.2 3.3 8l-1.1 1.1 4.3 4.3 7.3-7.3-1.1-1.1z',
  gear: 'M7 1h2l.4 2 1.5.7 1.7-1.2 1.4 1.4-1.2 1.7.7 1.5 2 .4v2l-2 .4-.7 1.5 1.2 1.7-1.4 1.4-1.7-1.2-1.5.7L9 15H7l-.4-2-1.5-.7-1.7 1.2L2 12.1l1.2-1.7-.7-1.5L.5 8.5v-2l2-.4.7-1.5L2 2.9 3.4 1.5l1.7 1.2 1.5-.7zm1 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  download: 'M7 1h2v7l2.5-2.5 1.4 1.4L8 11.8 3.1 6.9l1.4-1.4L7 8zM2 13h12v2H2z',
  flag: 'M3 1h1.5v14H3zm2.5 1H13l-2 3 2 3H5.5z',
} as const;

export type Glyph = keyof typeof GLYPH;
const TONE = {
  plain: 'bg-surface-2 text-ink-soft',
  accent: 'bg-[color-mix(in_srgb,var(--accent)_16%,var(--surface))] text-accent',
  solid: 'bg-accent text-accent-ink',
  danger: 'bg-[color-mix(in_srgb,var(--danger)_14%,var(--surface))] text-danger',
  gold: 'bg-[color-mix(in_srgb,var(--mark)_18%,var(--surface))] text-ink',
} as const;

export function GlyphTile({ glyph, d, tone = 'plain', size = 'md', className = '' }: {
  glyph?: Glyph; d?: string; tone?: keyof typeof TONE; size?: 'sm' | 'md' | 'lg'; className?: string;
}) {
  const box = size === 'sm' ? 'size-7 rounded-sm' : size === 'lg' ? 'size-11 rounded-md' : 'size-9 rounded-md';
  const icon = size === 'lg' ? 'size-5' : size === 'sm' ? 'size-3.5' : 'size-4';
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center ${box} ${TONE[tone]} ${className}`.trim()}>
      <svg viewBox="0 0 16 16" className={icon} fill="currentColor"><path fillRule="evenodd" d={d ?? GLYPH[glyph ?? 'pawn']} /></svg>
    </span>
  );
}
