// The mark: a pawn in a speech bubble, because in the comic the pieces talk. Yellow and ink, a 64 by 64 drawing.
export const MARK = {
  bubble: 'M32 4C50 4 61 14 61 28S50 52 32 52c-2.500 0-5-.200-7.400-.600L10 61l1.600-14.800C6.500 42 3 35.600 3 28 3 14 14 4 32 4Z',
  pawn: 'M32 9.500a8 8 0 0 1 5.300 14c2.200.300 3.700 1.300 3.700 2.700 0 1.300-1.300 2.200-3.300 2.600.6 5.400 3.400 9 7.300 11.700V46H19v-5.500c3.900-2.700 6.700-6.300 7.300-11.700-2-.400-3.300-1.300-3.300-2.600 0-1.400 1.500-2.400 3.700-2.700a8 8 0 0 1 5.300-14Z',
};

/** The app's icon: the mark on the comic's sky. `inset` keeps it inside a maskable icon's safe zone. */
export function IconArt({ size, inset = 0 }: { size: number; inset?: number }) {
  const s = Math.round(size * (0.78 - inset * 1.6));
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#7cc8ff' }}>
      <svg width={s} height={s} viewBox="0 1 64 63">
        <path d={MARK.bubble} fill="#ffd91a" stroke="#14110f" strokeWidth="5" strokeLinejoin="round" />
        <path d={MARK.pawn} fill="#14110f" />
      </svg>
    </div>
  );
}
