import { useRef, useState, type KeyboardEvent } from "react";

/** One tab stop for a grid of 64 buttons drawn a8 … h1: arrows, Home and End move the focus, a1 has it first. */
export function useSquareGrid() {
  const [focus, setFocus] = useState(56);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  function go(next: number) {
    setFocus(next);
    cells.current[next]?.focus();
  }
  function onKeyDown(e: KeyboardEvent, i: number) {
    if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      return go(i - (i % 8) + (e.key === "End" ? 7 : 0));
    }
    const d = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -8, ArrowDown: 8 }[e.key];
    if (d === undefined) return;
    const col = i % 8 + (e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0);
    if (col < 0 || col > 7 || i + d < 0 || i + d > 63) return;
    e.preventDefault();
    go(i + d);
  }
  const cell = (i: number) => ({
    ref: (b: HTMLButtonElement | null) => { cells.current[i] = b; },
    tabIndex: i === focus ? 0 : -1,
    onFocus: () => setFocus(i),
  });
  return { cell, onKeyDown, refocus: () => cells.current[focus]?.focus() };
}
