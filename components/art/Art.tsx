'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';

// One drawing per area, 120x120, line art in the house style (.art in globals.css): ink-soft lines at one
// weight, square tones for fills, one accent detail. The server HTML carries .art-play, so a picture in view
// plays once on first paint even without JS; one below the fold waits for the viewport; hovering the
// nearest .group (a tile) plays it again. Reduced motion: the global override shows the last frame.
export type ArtArea = 'games' | 'puzzles' | 'memory' | 'play' | 'blindfold' | 'profile' | 'masters' | 'plan' | 'import';

export function Art({ area, className = '' }: { area: ArtArea; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const play = () => {
      el.classList.remove('art-play');
      void el.getBoundingClientRect(); // restart the CSS animations
      el.classList.add('art-play');
    };
    let io: IntersectionObserver | undefined;
    if (el.getBoundingClientRect().top >= innerHeight) {
      el.classList.remove('art-play');
      io = new IntersectionObserver(([e]) => {
        if (!e.isIntersecting) return;
        io?.disconnect();
        play();
      }, { rootMargin: '0px 0px -10% 0px' });
      io.observe(el);
    }
    const host = el.closest('.group');
    host?.addEventListener('pointerenter', play);
    return () => { io?.disconnect(); host?.removeEventListener('pointerenter', play); };
  }, []);
  return (
    <svg ref={ref} viewBox="0 0 120 120" aria-hidden="true" focusable="false" className={`art art-play block ${className}`.trim()}>
      {DRAW[area]}
    </svg>
  );
}

const d = (ms: number) => ({ '--d': `${ms}ms` }) as CSSProperties;

// Pieces on a 24-unit box, base on y=20.5. `x, y` place the box, `s` scales it; the stroke keeps the house weight.
const PIECE = {
  pawn: <><circle cx="12" cy="7.4" r="3" /><path d="M6.5 20.5h11v-1.3c-1.8-.7-3-3.2-3.2-5.9h1.3v-1.8H8.4v1.8h1.3c-.2 2.7-1.4 5.2-3.2 5.9Z" /></>,
  king: <><path d="M6.5 20.5h11v-1.6c0-1.9.8-3.3 2-5.1 1.4-2.2.3-4.8-2.3-4.8-2.2 0-3.7 1.7-5.2 3.8-1.5-2.1-3-3.8-5.2-3.8-2.6 0-3.7 2.6-2.3 4.8 1.2 1.8 2 3.2 2 5.1Z" /><path className="det" d="M6.5 17.2h11" /><path d="M12 2.4V9M9.6 4.8h4.8" /></>,
  knight: <><path d="M7.6 20.5h11c.4-5.7-.3-10.2-3-13-1.4-1.4-3.1-2.3-4.9-2.6l-1-2.2-1.3 2.7C6.3 6.6 4.9 8.9 4.2 11.7c-.3 1.1.4 1.9 1.4 1.6l1.5-.5c1-.3 1.8-1 2.4-1.8l1.7-.4c.2 2.4-.8 4.3-2.4 5.9-.9 1-.9 2.6-1.2 4Z" /><circle className="dot" cx="9.6" cy="8.1" r=".6" /></>,
  rook: <><path d="M6.5 20.5h11v-2.1h-1.3l-.8-7.4h1.6V4.8h-2.5v2h-1.6v-2h-1.8v2H9.5v-2H7v6.2h1.6l-.8 7.4H6.5Z" /><path className="det" d="M8.6 11h6.8" /></>,
};
type Kind = keyof typeof PIECE;

function Piece({ k, x, y, s = 1, dark, className, style }: {
  k: Kind; x: number; y: number; s?: number; dark?: boolean; className?: string; style?: CSSProperties;
}) {
  return (
    <g className={className} style={style}>
      <g transform={`translate(${x} ${y}) scale(${s})`} className={dark ? 'pc-dark' : 'pc-light'} style={{ strokeWidth: 2 / s }}>
        {PIECE[k]}
      </g>
    </g>
  );
}

// Board squares: n columns x m rows of size q from (x, y); a1-style colouring, `darkFirst` for the top-left.
function Squares({ x, y, n, m, q, darkFirst = false }: { x: number; y: number; n: number; m: number; q: number; darkFirst?: boolean }) {
  const out: ReactNode[] = [];
  for (let r = 0; r < m; r++)
    for (let c = 0; c < n; c++)
      out.push(<rect key={`${c}.${r}`} x={x + c * q} y={y + r * q} width={q} height={q} className={(r + c) % 2 === (darkFirst ? 0 : 1) ? 'sq-dark' : 'sq-light'} />);
  return <g className="no-stroke">{out}</g>;
}

const Arrowhead = ({ x, y, angle, className, style }: { x: number; y: number; angle: number; className?: string; style?: CSSProperties }) => (
  <g className={className} style={style}><path className="acc-fill no-stroke" transform={`translate(${x} ${y}) rotate(${angle})`} d="M0 0-9-5.2v10.4Z" /></g>
);

const DRAW: Record<ArtArea, ReactNode> = {
  // A score sheet beside the eval graph: one row is shaded, and there the curve falls.
  games: <>
    <rect x="12" y="16" width="40" height="88" rx="3" className="paper" />
    <rect x="16" y="66" width="32" height="10" rx="1.5" className="sq-dark no-stroke" />
    {[0, 1, 2, 3, 4, 5, 6].map((i) => {
      const y = 31 + i * 10;
      return <path key={i} d={`M19 ${y}h3M26 ${y}h${[9, 11, 8, 10, 9, 7, 10][i]}M40 ${y}h${[7, 5, 8, 6, 7, 4, 6][i]}`} className={i > 5 ? 'faint' : undefined} />;
    })}
    <path d="M60 20v84M60 62h50" className="faint" />
    <path d="M60 58C64 56 66 50 70 52S78 44 82 46 88 42 90 46C92 56 94 74 98 76S106 70 110 72" pathLength={1} className="acc-line a-draw" />
    <circle cx="95.4" cy="71.9" r="3.2" className="acc-fill no-stroke a-pop" style={d(700)} />
  </>,

  // The corner of the board, a1 to c3: the knight on b1 forks the king on a3 and the rook on c3.
  puzzles: <>
    <Squares x={22} y={12} n={3} m={3} q={28} />
    <path d="M22 12v84h84" />
    <g className="label">
      {['a', 'b', 'c'].map((f, i) => <text key={f} x={36 + i * 28} y={110} textAnchor="middle">{f}</text>)}
      {['3', '2', '1'].map((r, i) => <text key={r} x={13} y={29 + i * 28} textAnchor="middle">{r}</text>)}
    </g>
    <Piece k="king" x={24} y={14} dark />
    <Piece k="rook" x={80} y={14} dark />
    <Piece k="knight" x={52} y={70} />
    <path d="M58.5 72.5 46.5 46.4" pathLength={1} className="acc-line a-draw" />
    <path d="M69.5 72.5 81.5 46.4" pathLength={1} className="acc-line a-draw" style={d(120)} />
    <Arrowhead x={43.3} y={40.2} angle={245.5} className="a-fade" style={d(500)} />
    <Arrowhead x={84.7} y={40.2} angle={-65.5} className="a-fade" style={d(620)} />
  </>,

  // A 3x3 patch to remember: the pieces vanish and come back; the accent square is the one you are asked about.
  memory: <>
    <Squares x={18} y={18} n={3} m={3} q={28} darkFirst />
    <rect x="18" y="18" width="84" height="84" />
    <rect x="49" y="49" width="22" height="22" rx="2" className="acc-line" />
    <Piece k="rook" x={20} y={20} dark />
    <Piece k="king" x={76} y={20} dark />
    <Piece k="pawn" x={48} y={48} />
    <Piece k="knight" x={20} y={76} />
    <Piece k="pawn" x={76} y={76} />
  </>,

  // The board seen from the side, a king at each end; the last move (a pawn, one square) is shaded in the accent.
  play: <>
    <g className="no-stroke">
      {[0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3].map((c) => {
        const x = 10 + c * 20 + r * 5, y = 90 - r * 11;
        const last = c === 1 && (r === 1 || r === 2);
        return <path key={`${c}.${r}`} d={`M${x} ${y}h20l5-11h-20Z`} className={last ? 'acc-soft' : (r + c) % 2 ? 'sq-light' : 'sq-dark'} />;
      }))}
    </g>
    <path d="M10 90v6h80v-6M90 96l20-44v-6" className="faint" />
    <path d="M10 90h80l20-44H30Z" />
    <Piece k="king" x={60.7} y={24.8} s={1.4} dark />
    <Piece k="pawn" x={38.7} y={40.9} s={1.15} className="a-slide" />
    <Piece k="king" x={5.7} y={57.8} s={1.4} />
  </>,

  // An empty board with its coordinates; one square lights up, the one you hold in your head.
  blindfold: <>
    <g className="dots">
      {[1, 2, 3, 4, 5, 6, 7].flatMap((r) => [1, 2, 3, 4, 5, 6, 7].map((c) => <circle key={`${c}.${r}`} cx={22 + c * 10} cy={12 + r * 10} r="1" />))}
    </g>
    <rect x="62" y="52" width="10" height="10" className="acc-fill no-stroke" />
    <rect x="22" y="12" width="80" height="80" rx="1" />
    <g className="label">
      {'abcdefgh'.split('').map((f, i) => <text key={f} x={27 + i * 10} y={104} textAnchor="middle">{f}</text>)}
      {'87654321'.split('').map((r, i) => <text key={r} x={14} y={20 + i * 10} textAnchor="middle">{r}</text>)}
    </g>
  </>,

  // Mistakes by kind, each under its annotation glyph; the tallest bar, your blind spot, is the accent one.
  profile: <>
    <path d="M12 40h96M12 62h96" className="faint dash" />
    {[[20, 40, '?!'], [50, 28, '?'], [80, 62, '??']].map(([x, h, g], i) => (
      <g key={i}>
        <rect x={x as number - 1} y={84 - (h as number)} width="20" height={h as number} rx="1.5" className={`${i === 2 ? 'acc-fill acc-line' : 'sq-dark'} a-grow`} style={d(i * 90)} />
        <text x={(x as number) + 9} y="101" textAnchor="middle" className="label">{g}</text>
      </g>
    ))}
    <path d="M12 84h96" />
  </>,

  // An open book: a diagram on the left page, moves on the right, which settles as if just turned.
  masters: <>
    <path d="M60 30c-12-6-30-7-46-3v70c16-4 34-3 46 3Z" className="paper" />
    <Squares x={24} y={40} n={4} m={4} q={6.5} />
    <rect x="24" y="40" width="26" height="26" className="thin" />
    <circle cx="30.5" cy="49.8" r="2" className="ink-fill no-stroke" />
    <circle cx="43.5" cy="56.3" r="2" className="paper thin" />
    <path d="M24 76h26M24 84h18" className="faint" />
    <g className="a-turn">
      <path d="M60 30c12-6 30-7 46-3v70c-16-4-34-3-46 3Z" className="paper" />
      <path d="M68 42h8M80 42h6M68 51h6M78 51h10M68 60h9M81 60h7M68 69h7M79 69h10M68 78h14M68 87h9" className="faint" />
    </g>
    <path d="M60 30v70" />
    <path d="M93 27v24l4-4 4 4V27" className="acc-fill acc-line" />
  </>,

  // A calendar with three weeks of squares: the days done are filled, today fills in the accent.
  plan: <>
    <rect x="12" y="22" width="96" height="78" rx="4" className="paper" />
    <path d="M12 38h96" />
    <path d="M36 15v13M84 15v13" />
    <g className="no-stroke">
      {[0, 1, 2].flatMap((w) => [0, 1, 2, 3, 4, 5, 6].map((c) => {
        const day = w * 7 + c, today = 10;
        if (day === today) return null;
        return <rect key={day} x={19 + c * 12.4} y={46 + w * 16} width="9.5" height="9.5" rx="1.5" className={day < today ? 'sq-dark' : 'future'} />;
      }))}
    </g>
    <rect x={19 + 3 * 12.4} y={62} width="9.5" height="9.5" rx="1.5" className="acc-fill no-stroke a-pop" style={d(150)} />
  </>,

  // Game sheets on a pile; the arrow brings in one more, which drops onto the top.
  import: <>
    <rect x="30" y="66" width="60" height="34" rx="2.5" className="paper" />
    <rect x="26" y="72" width="68" height="34" rx="2.5" className="paper" />
    <g className="a-drop" style={d(250)}>
      <rect x="22" y="78" width="76" height="34" rx="2.5" className="paper" />
      <path d="M29 88h3M36 88h12M53 88h11M29 96h3M36 96h9M53 96h13M29 104h3M36 104h11" className="faint" />
      <path d="M72 86v20M78 93h14" className="faint" />
    </g>
    <path d="M60 10v42" pathLength={1} className="acc-line a-draw" />
    <path d="m50 44 10 10 10-10" className="acc-line a-fade" style={d(350)} />
  </>,
};
