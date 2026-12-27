'use client';

import type { CSSProperties, ReactNode } from 'react';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import './otto.css'; // plain CSS: Turbopack's Tailwind rule (next.config.ts) drops the class names of CSS modules

// Otto, the mascot: a pawn with a yellow cloth band, the blind spot, pushed up on the forehead (over the eyes on the
// blindfold pages). Always a white pawn with a dark line, in both schemes, like the white pieces on the board: never fill
// Otto with ink, a black head with white eyes and a band reads as a caricature. Otto stands left of the words and looks at them. Decorative: what Otto
// says is text beside it. Settings can switch Otto off (the `otto` flag); the words stay.
export type OttoPose = 'look' | 'point' | 'think' | 'band' | 'read' | 'rest';

const DARK = 'var(--on-now)', WHITE = 'var(--bubble)'; // the same in both schemes

/** An arm: `d` its outline, open at the shoulder, `hand` where it ends, `finger` one on from the hand. */
const Arm = ({ d, hand: [x, y], finger }: { d: string; hand: [number, number]; finger?: string }) => (
  <g className="otto-line">
    <path d={d} />
    {finger && <path d={finger} />}
    <circle cx={x} cy={y} r="7.600" />
  </g>
);

/** `tilt`: the head's, in degrees. `gaze`: where the pupils sit. `lid`: how much of each eye the lids cover, 0 to 1. */
const POSE: Record<OttoPose, { tilt: number; gaze?: [number, number]; lid?: [number, number]; mouth: string; behind?: ReactNode; front?: ReactNode }> = {
  look: { tilt: 3, gaze: [2, 1.4], lid: [0.12, 0.2], mouth: 'M65 60.500q5 1.500 9-.500' },
  point: { tilt: 5, gaze: [2.2, 1.6], lid: [0.08, 0.14], mouth: 'M66 60.500q5 1.500 9-1', behind: <Arm d="M74 95.6C85.1 95.5 93.9 91.8 100.6 86.3L93.4 77.7C88.1 82.2 82.9 84.5 74 84.4" hand={[97, 81]} finger="M98 74.500 111 69.500a4.200 4.200 0 0 1 3 7.800L101 83Z" /> },
  think: { tilt: -6, gaze: [1.6, -2.4], lid: [0.05, 0.1], mouth: 'M66 61h6', front: <Arm d="M77.1 99.5C100 101.8 106.3 82.3 88.4 67.5L81.6 76.5C95.7 85.7 94 92.2 78.9 88.5" hand={[82, 70]} /> },
  band: { tilt: -5, mouth: 'M64 59q5 1.500 9 0', front: <Arm d="M78 98.6C96.7 97.9 107.6 80.6 99.3 56.1L88.7 59.9C96.4 79.4 91.3 88.1 78 87.4" hand={[91, 54]} /> },
  read: {
    tilt: 6, gaze: [0, 3], lid: [0.16, 0.2], mouth: 'M61 62h6',
    front: (
      <g strokeLinejoin="round" transform="rotate(-3 60 90)">
        <path d="M35 76h52v31H35Z" className="otto-line" />
        <path d="M42 84h16M66 84h14M42 91h16M66 91h14M42 98h16M66 98h8" fill="none" stroke={DARK} strokeOpacity="0.5" strokeWidth="2" />
        <g className="otto-line"><ellipse cx="34" cy="93" rx="6" ry="7" /><ellipse cx="88" cy="93" rx="6" ry="7" /></g>
      </g>
    ),
  },
  rest: { tilt: 7, mouth: 'M65 59.500q3.500 2.500 7 0' },
};

/** An eye, its top cut by the lid. */
function eye(x: number, lid: number) {
  const rx = 7.5, ry = 9.5, dy = ry * (2 * lid - 1), dx = rx * Math.sqrt(1 - (dy / ry) ** 2);
  const [l, r, y] = [x - dx, x + dx, 46 + dy].map((n) => n.toFixed(2));
  return `M${l} ${y}A${rx} ${ry} 0 1 0 ${r} ${y}Q${x} ${(46 + dy - 3).toFixed(2)} ${l} ${y}Z`;
}
const EYES = [54, 74];

export function Otto({ pose = 'look', className = 'size-24' }: { pose?: OttoPose; className?: string }) {
  const { otto } = usePrefs();
  if (!otto) return null;
  const { tilt, gaze, lid = [0, 0], mouth, behind, front } = POSE[pose];
  const blind = pose === 'band';
  return (
    <svg viewBox="-3 0 123 116" preserveAspectRatio="xMidYMax" aria-hidden="true" focusable="false" data-otto={pose} className={`block shrink-0 ${className}`}>
      {behind}
      {/* the body: skirt, foot, and the collar the head sits in */}
      <g className="otto-line">
        <path d="M46 68c1 14-5 25-14 32h58c-9-7-15-18-14-32Z" />
        <path d="M29 116c-3.500 0-5-1.800-5-4.500 0-6.500 5-11 12-12h50c7 1 12 5.500 12 12 0 2.700-1.500 4.500-5 4.500Z" />
        <path d="M39 72c0-5 44-5 44 0 0 4.500-6 8-22 8s-22-3.500-22-8Z" />
      </g>
      <g transform={`rotate(${tilt} 61 70)`}>
        <g transform={blind ? 'translate(0 19)' : pose === 'rest' ? 'rotate(-5 60 30) translate(0 3)' : undefined}><Tails /></g>
        <path d="M61 7c18 0 30 13 31 31 1 19-12 32-31 32S29 57 30 38C31 20 43 7 61 7Z" className="otto-line" />
        <path d={mouth} fill="none" stroke={DARK} strokeWidth="2.400" strokeLinecap="round" />
        {gaze ? (
          <g>
            {EYES.map((x, i) => <path key={x} d={eye(x, lid[i])} fill={WHITE} stroke={DARK} strokeWidth="2" strokeLinejoin="round" />)}
            <g className="otto-pupils" style={{ '--glance': `${-1.6 * gaze[0]}px` } as CSSProperties}>
              {EYES.map((x) => <g key={x}><circle cx={x + gaze[0]} cy={46 + gaze[1]} r="4.600" fill={DARK} /><circle cx={x + gaze[0] + 1.6} cy={44.4 + gaze[1]} r="1.300" fill={WHITE} /></g>)}
            </g>
          </g>
        ) : !blind && <path d="M47.500 46c1.500 6.500 10.500 6.500 12 0M67.500 46c1.500 6.500 10.500 6.500 12 0" fill="none" stroke={DARK} strokeWidth="2.800" strokeLinecap="round" />}
        <g transform={blind ? 'translate(0 19)' : pose === 'rest' ? 'rotate(-5 60 30) translate(0 3)' : undefined}><Band down={blind} /></g>
      </g>
      {front}
    </svg>
  );
}

/** Otto as a piece on the board (components/otto): in the story Otto is there whatever Settings say. `queen`: with the crown of the last row. */
export const OttoPiece = ({ queen }: { queen?: boolean }) => (
  <svg viewBox={queen ? '-6 -22 134 140' : '-6 -6 134 124'} aria-hidden="true" focusable="false">
    <g className="otto-line">
      <path d="M46 68c1 14-5 25-14 32h58c-9-7-15-18-14-32Z" />
      <path d="M29 116c-3.500 0-5-1.800-5-4.500 0-6.500 5-11 12-12h50c7 1 12 5.500 12 12 0 2.700-1.500 4.500-5 4.500Z" />
      <path d="M39 72c0-5 44-5 44 0 0 4.500-6 8-22 8s-22-3.500-22-8Z" />
    </g>
    {queen && <path d="M34 16 28-14l16 13L61-19 78-1 94-14 88 16Z" className="otto-line otto-cloth" />}
    <Tails />
    <path d="M61 7c18 0 30 13 31 31 1 19-12 32-31 32S29 57 30 38C31 20 43 7 61 7Z" className="otto-line" />
    <Band down={false} />
    {EYES.map((x) => <g key={x}><path d={eye(x, 0.1)} fill={WHITE} stroke={DARK} strokeWidth="2" /><circle cx={x + 2} cy="47" r="4.600" fill={DARK} /><circle cx={x + 3.6} cy="45.400" r="1.300" fill={WHITE} /></g>)}
    <path d="M65 60.500q5 1.500 9-.500" fill="none" stroke={DARK} strokeWidth="2.600" strokeLinecap="round" />
  </svg>
);

const CLOTH = { className: 'otto-line otto-cloth' };

/** The band's two ends, hanging from the knot behind the head. */
const Tails = () => (
  <g {...CLOTH}>
    <path d="M32 27C22 25 15 32 4 31c2 4 2 8 1 12 12 1 21-4 29-10Z" />
    <path d="M31 30c-6 9-8 20-17 27 5 1 8 4 10 8 9-8 12-20 14-31Z" />
  </g>
);

const Band = ({ down }: { down: boolean }) => (
  <g {...CLOTH}>
    <path d={down
      ? 'M30 17c18-5 42-5 61 0 1.500 6 1.500 11 0 17-12-4-20-1-30-2-12-1-21 0-31 3-1.500-6-1.500-12 0-18Z'
      : 'M35 20c15-6 38-6 52 1 2.500 3.500 4 7 5 12-10-4-19-3-29-4-11-1-22 1-33 5 .500-5.500 2-10 5-14Z'} />
    <path d={down ? 'M42 21c9 3 20 4 32 2M46 28c5 1 9 1 13 0' : 'M47 20c8 2.500 17 3 26 1.500M44 25.500c4-1 8-1.500 12-1'} className="otto-crease" />
    <path d="M27 25c3-3 8-2 9 2s-1 8-5 8-7-6-4-10Z" />
  </g>
);
