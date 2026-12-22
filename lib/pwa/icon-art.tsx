// The mark from the top bar (D13): four squares of a board on hall green, the last one yellow: where you are.
export function IconArt({ size, inset = 0 }: { size: number; inset?: number }) {
  // inset keeps the squares inside a maskable icon's safe zone.
  const sq = Math.round(size * (0.27 - inset * 0.6));
  const gap = Math.round(sq * 0.14);
  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#1d5a3c' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', width: sq * 2 + gap, height: sq * 2 + gap, gap }}>
        {['#ffffff', '#7fa992', '#7fa992', '#ffe14a'].map((c, i) => <div key={i} style={{ width: sq, height: sq, background: c }} />)}
      </div>
    </div>
  );
}
