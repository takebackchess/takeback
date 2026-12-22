"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import Board from "@/components/Board";
import ClickGrid from "./ClickGrid";
import { describePosition } from "@/lib/puzzles/describe";
import { Button } from "@/components/ui";
import { useT } from "@/components/i18n/I18nProvider";

/** Two seconds of the real position: `on` goes to BlindBoard, the button stands beside the move box. */
export function usePeek(fen: string, onPeek: () => void) {
  const t = useT();
  const [on, setOn] = useState(false);
  const [spoken, setSpoken] = useState("");
  const [spokenFen, setSpokenFen] = useState(fen);
  if (spokenFen !== fen) {
    setSpokenFen(fen);
    setSpoken("");
  }
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  function peek() {
    if (on) return;
    setOn(true);
    setSpoken(describePosition(fen, t));
    onPeek();
    timer.current = setTimeout(() => {
      setOn(false);
      setSpoken(""); // the description must not outlive the peek
    }, 2000);
  }

  return {
    on,
    button: <Button onClick={peek} aria-disabled={on}>{t("blindfold.peek")}</Button>,
    live: <p role="status" className="sr-only">{spoken}</p>,
  };
}

/** The board without its pieces: moves are entered on it, and a peek puts the pieces back for a moment. */
export default function BlindBoard({ peeking, ...grid }: ComponentProps<typeof ClickGrid> & { peeking: boolean }) {
  return (
    <>
      {peeking && <Board fen={grid.fen} orientation={grid.orientation} interactive={false} announce={false} lastMove={grid.lastMove} />}
      {/* hidden, not removed: a square already chosen stays chosen */}
      <div className={peeking ? "hidden" : ""}><ClickGrid {...grid} /></div>
    </>
  );
}
