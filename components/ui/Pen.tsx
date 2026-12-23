import type { ReactNode } from 'react';

// D13: the coach's red pen. It marks two things only: the game move after a miss (components/home/Session.tsx) and
// the moves that decided a game (components/review/Moments.tsx); the landing page shows invented examples of both. Strokes are drawn by hand, so no two rings match a
// border; the ring draws itself once (globals.css `draw`), and stands finished under reduced motion and in lists.
const INK = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

/** A ring around a move. */
export function Circled({ children }: { children: ReactNode }) {
  return (
    <span className="relative inline-block">
      {children}
      <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none" className="pointer-events-none absolute -start-[0.6em] -top-[0.3em] h-[calc(100%+0.6em)] w-[calc(100%+1.2em)] overflow-visible text-danger">
        {/* in a list (a table row, a list item) it stands drawn: rows mount as their data lands, and a ring caught
            mid-stroke reads as a broken mark */}
        <path {...INK} pathLength={1} strokeDasharray={1} strokeDashoffset={1} className="animate-draw in-[tr,li]:animate-none in-[tr,li]:[stroke-dashoffset:0]" d="M52 4 C24 2 5 10 6 21 C7 33 30 38 56 36 C80 34 96 28 94 17 C92 7 70 1 40 6" />
      </svg>
    </span>
  );
}

/** A ring around a square of the board it is laid over (White below). */
export function RingSquare({ square }: { square: string }) {
  const at = { left: `${(square.charCodeAt(0) - 97) * 12.5 - 3}%`, top: `${(8 - Number(square[1])) * 12.5 - 3}%` };
  return (
    <span key={square} aria-hidden="true" dir="ltr" className="board-over pointer-events-none">
      <svg viewBox="0 0 100 100" style={at} className="absolute size-[18.5%] overflow-visible text-(--on-now-danger)">
        <path {...INK} strokeWidth={5} pathLength={1} strokeDasharray={1} strokeDashoffset={1} className="animate-draw" d="M20 26C44 2 88 10 93 44C98 82 58 99 30 90C2 80 0 42 26 18" />
      </svg>
    </span>
  );
}

/** Two strokes under a time: this is what went wrong. */
export function Twice({ children }: { children: ReactNode }) {
  return (
    <span className="relative inline-block">
      {children}
      <svg aria-hidden="true" viewBox="0 0 40 10" preserveAspectRatio="none" className="pointer-events-none absolute -start-[0.1em] top-full h-[0.4em] w-[calc(100%+0.2em)] overflow-visible text-danger">
        <path {...INK} d="M1 2 C12 0 26 3 39 1 M3 7 C14 5 27 8 38 6" />
      </svg>
    </span>
  );
}

/** The correction: an arrow, then the move that was there. */
export function Corrected({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-[0.35em] font-bold text-danger">
      <svg aria-hidden="true" viewBox="0 0 24 16" className="h-[0.7em] w-[1.05em] shrink-0 overflow-visible"><path {...INK} d="M1 9 C7 6 13 6 20 8 M15 3 L21 8 L14 13" /></svg>
      {children}
    </span>
  );
}
