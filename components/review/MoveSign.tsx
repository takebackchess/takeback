import type { Mark } from '@/lib/analysis/mark';

/** `right` and `wrong` judge an answer on a board you solve: a tick and a cross in a box. The others, in a circle, are
 *  the kinds of move in a game: one sign, one kind. */
export type Sign = Mark | '?!' | '?' | '??' | 'missed' | 'right' | 'wrong';
/** The colour of each kind of move: its icon's here, both its squares' on the board. The same by day and by night. */
export const COLOUR: Record<Sign, string> = {
  brilliant: '#2457e6', great: '#0b8f8a', best: '#2e8b3d', excellent: '#2e8b3d', good: '#7a9a2e',
  '?!': '#f2c200', '?': '#f07f13', '??': '#d92b2b', missed: '#a23a78', right: '#2e8b3d', wrong: '#d92b2b',
};
const BAR = 'M-2.1-7h4.2l-.9 8.6h-2.4z', DOT = 'M-1.9 4h3.8v3.6h-3.8z', HOOK = 'M-3.3-3.4C-3.3-7.6 3.5-7.6 3.5-3.3 3.5-.7 0-.8 0 2.2';
/** A star with `n` points around the middle, from `r` out to `to`. */
const star = (n: number, r: number, to: number) => `M${Array.from({ length: n * 2 }, (_, i) => {
  const a = (i * Math.PI) / n - Math.PI / 2, d = i % 2 ? r : to;
  return `${(Math.cos(a) * d).toFixed(2)} ${(Math.sin(a) * d).toFixed(2)}`;
}).join('L')}z`;
const STAR = star(5, 3.7, 8.4), TICK = 'M-6.4.4-2 5 6.6-4.8';
const THUMB = 'M-7.6-1.2h3v8h-3zM-3.4-1.4-.6-7.4C1.6-7.8 2.4-6 2-4.2L1.5-2H6.2C7.6-2 8.2-.8 7.9.4L6.5 5.4C6.2 6.4 5.5 6.8 4.6 6.8H-3.4z';
/** The winner's cup, for the win that got away: the crack is drawn over it. */
const CUP = 'M-4.6-7.4h9.2v4.6C4.6.4 2.6 2 1.3 2.4V4.6h2.6v2.6h-7.8V4.6h2.6V2.4C-2.6 2-4.6.4-4.6-2.8z';
const EARS = 'M-4.6-5.8h-3c0 3 1 4.4 3.6 4.8M4.6-5.8h3c0 3-1 4.4-3.6 4.8', CRACK = 'M1.4-8-1.4-4.4 1.6-2.2-.8 2';

const Bang = ({ x = 0 }) => <path d={`${BAR}${DOT}`} transform={`translate(${x})`} fill="currentColor" />;
const Ask = ({ x = 0 }) => (
  <g transform={`translate(${x})`}><path d={HOOK} fill="none" stroke="currentColor" strokeWidth="3" /><path d={DOT} fill="currentColor" /></g>
);

/** A move's sign, drawn, in the colour of its kind. The drawing tells it apart as well; the name always stands beside it or is read out. */
export default function MoveSign({ sign, className }: { sign: Sign; className?: string }) {
  return (
    <svg viewBox="-15.5 -15.5 31 31" aria-hidden="true" focusable="false" data-sign={sign} className={className}
      style={{ color: sign === '?!' || sign === '?' ? '#10231a' : '#fff' }}>
      {sign === 'right' || sign === 'wrong'
        ? <rect x="-13" y="-13" width="26" height="26" rx="3" fill={COLOUR[sign]} stroke="var(--ink)" strokeWidth="2" />
        : <circle r="13.5" fill={COLOUR[sign]} stroke="var(--ink)" strokeWidth="2" />}
      {sign === 'brilliant' && <><Bang x={-3.2} /><Bang x={3.2} /></>}
      {sign === 'best' && <path d={STAR} fill="currentColor" />}
      {sign === 'great' && <Bang />}
      {sign === 'excellent' && <path d={THUMB} fill="currentColor" />}
      {(sign === 'good' || sign === 'right') && <path d={TICK} fill="none" stroke="currentColor" strokeWidth="3.2" />}
      {sign === 'wrong' && <path d="M-5-5 5 5M5-5-5 5" fill="none" stroke="currentColor" strokeWidth="3.2" />}
      {sign === 'missed' && (
        <g fill="none">
          <path d={CUP} fill="currentColor" />
          <path d={EARS} stroke="currentColor" strokeWidth="1.8" />
          <path d={CRACK} stroke={COLOUR.missed} strokeWidth="2" />
        </g>
      )}
      {sign === '?!' && <><Ask x={-3.6} /><Bang x={4.4} /></>}
      {sign === '?' && <Ask />}
      {sign === '??' && <><Ask x={-4.6} /><Ask x={4.6} /></>}
    </svg>
  );
}

/** What a board needs to colour a move: both squares in the sign's colour, the sign on the square it went to. */
export const markOn = (last: readonly string[] | undefined, sign: Sign | undefined) =>
  sign && last && { at: last[1], sign: <MoveSign sign={sign} className="block w-full" />, colour: COLOUR[sign] };
