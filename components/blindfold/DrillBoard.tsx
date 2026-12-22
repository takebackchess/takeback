"use client";

import { createElement, Fragment } from "react";
import type { Aid } from "@/lib/blindfold/aids";
import { squareColour, SQUARES, xy, type Pieces } from "@/lib/blindfold/tasks";
import { useSquareGrid } from "./useSquareGrid";

const ROLE = { k: "king", q: "queen", r: "rook", b: "bishop", n: "knight", p: "pawn" } as const;

type Props = {
  /** What is left of the board: see lib/blindfold/aids.ts. `pieces` are drawn whenever they are given. */
  aid: Aid;
  label: string;
  pieces?: Pieces;
  /** ringed squares */
  marks?: string[];
  /** strokes through the middle of each square in order */
  lines?: string[][];
  /** the square answered by mistake: a red cross */
  wrong?: string;
  /** the cut into quarters in ink (on a bare frame it is always there, thin) */
  cross?: boolean;
  onTap?: (sq: string) => void;
};

const mid = (sq: string) => [xy(sq)[0] + 0.5, 7.5 - xy(sq)[1]] as const;

/** A board that can lose its coordinates, its squares and its quarters, with strokes and rings drawn on it. Board.tsx
 *  needs a legal position and its own squares, so this one is drawn here. The sheet stays the light square's colour
 *  as it empties, so the ink reads the same in both schemes. */
export default function DrillBoard({ aid, label, pieces = {}, marks = [], lines = [], wrong, cross = false, onTap }: Props) {
  const grid = useSquareGrid();
  const ink = { fill: "none", stroke: "var(--arrow)", strokeLinecap: "round", strokeLinejoin: "round" } as const;
  const halo = { ...ink, stroke: "var(--sq-light)" } as const;
  return (
    <div dir="ltr" data-testid="drill-board" data-aid={aid} role={onTap ? "group" : "img"} aria-label={label}
      className="board-frame relative aspect-square w-full max-w-[var(--board-max,480px)]">
      <div className="grid h-full grid-cols-8 grid-rows-8">
        {SQUARES.map((sq, i) => {
          const light = squareColour(sq) === "light";
          const look = `relative min-w-0 text-xs font-semibold ${aid >= 2 && !light ? "bg-[var(--sq-dark)] text-[var(--coord-on-dark)]" : "bg-[var(--sq-light)] text-[var(--coord-on-light)]"}`;
          const coords = aid === 3 && <>
            {sq[0] === "a" && <span aria-hidden="true" className="absolute start-1 top-0.5">{sq[1]}</span>}
            {sq[1] === "1" && <span aria-hidden="true" className="absolute bottom-0.5 end-1">{sq[0]}</span>}
          </>;
          return onTap ? (
            <button key={sq} type="button" {...grid.cell(i)} aria-label={sq} data-square={sq} onKeyDown={(e) => grid.onKeyDown(e, i)} onClick={() => onTap(sq)}
              className={`${look} focus-visible:z-10 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--mark)]`}>{coords}</button>
          ) : <div key={sq} className={look}>{coords}</div>;
        })}
      </div>
      <svg viewBox="0 0 8 8" aria-hidden="true" className="pointer-events-none absolute inset-0 z-[1] size-full">
        {(cross || aid === 1) && <path d="M4 0V8M0 4H8" {...ink} strokeWidth={cross ? 0.08 : 0.03} strokeLinecap="butt" />}
        {lines.map((l) => {
          const points = l.map((s) => mid(s).join()).join(" ");
          return (
            <Fragment key={l.join()}>
              <polyline points={points} {...halo} strokeWidth={0.26} />
              <polyline points={points} {...ink} strokeWidth={0.11} />
              {l.map((s) => <circle key={s} cx={mid(s)[0]} cy={mid(s)[1]} r={0.13} fill="var(--arrow)" stroke="var(--sq-light)" strokeWidth={0.05} />)}
            </Fragment>
          );
        })}
      </svg>
      {/* .cg-wrap scopes chessground's piece images; inline position because its own `relative` outranks utilities */}
      <div aria-hidden="true" className="cg-wrap pointer-events-none" style={{ position: "absolute", inset: 0 }}>
        {Object.entries(pieces).map(([sq, man]) => createElement("piece", {
          key: sq, className: `${ROLE[man[1] as keyof typeof ROLE]} ${man[0] === "w" ? "white" : "black"}`,
          style: { left: `${xy(sq)[0] * 12.5}%`, top: `${(7 - xy(sq)[1]) * 12.5}%` },
        }))}
      </div>
      <svg viewBox="0 0 8 8" aria-hidden="true" className="pointer-events-none absolute inset-0 z-[3] size-full">
        {marks.map((s) => {
          const box = { x: mid(s)[0] - 0.42, y: mid(s)[1] - 0.42, width: 0.84, height: 0.84 };
          return <Fragment key={s}><rect {...box} {...halo} strokeWidth={0.17} /><rect {...box} {...ink} strokeWidth={0.09} /></Fragment>;
        })}
        {wrong && [halo, { ...ink, stroke: "#b3261a" }].map((s, n) => (
          <path key={n} d="M-.25 -.25L.25 .25M.25 -.25L-.25 .25" transform={`translate(${mid(wrong).join()})`} {...s} strokeWidth={n ? 0.12 : 0.24} />
        ))}
      </svg>
    </div>
  );
}
