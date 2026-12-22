"use client";

import { useEffect, useRef, useState } from "react";
import { needsPromotion } from "@/lib/blindfold/promotion";
import { buttonClass } from "@/components/ui";
import { useT } from "@/components/i18n/I18nProvider";
import { SQUARES, squareColour } from "@/lib/blindfold/tasks";
import { useSquareGrid } from "./useSquareGrid";

type Props = {
  fen: string;
  onMove: (uci: string) => void;
  disabled?: boolean;
  /** The side at the bottom: the same as on the board that was shown. */
  orientation?: "white" | "black";
  /** How much of the board is drawn: a bare frame, squares with coordinates, or those with the last move marked. */
  mode?: "hidden" | "coords" | "lastMove";
  lastMove?: [string, string];
};

const PIECES = ["q", "r", "b", "n"] as const;

export default function ClickGrid({ fen, onMove, disabled = false, orientation = "white", mode = "coords", lastMove }: Props) {
  const t = useT();
  const [from, setFrom] = useState<string | null>(null);
  const [promo, setPromo] = useState<string | null>(null); // from+to awaiting a piece
  const grid = useSquareGrid();
  const [say, setSay] = useState("");
  const firstPiece = useRef<HTMLButtonElement>(null);
  const [seen, setSeen] = useState(`${fen}|${disabled}`);
  if (seen !== `${fen}|${disabled}`) {
    // a new position or a disable invalidates any half-entered move
    setSeen(`${fen}|${disabled}`);
    setFrom(null);
    setPromo(null);
    setSay("");
  }
  useEffect(() => {
    if (promo) firstPiece.current?.focus();
  }, [promo]);

  function cancel() {
    setFrom(null);
    setPromo(null);
    setSay(t("blindfold.grid.cancelled"));
    grid.refocus();
  }

  function press(sq: string) {
    if (disabled || promo) return;
    if (!from) {
      setFrom(sq);
      setSay(t("blindfold.grid.selected", { sq }));
    } else if (from === sq) {
      setFrom(null);
      setSay(t("blindfold.grid.deselected", { sq }));
    } else if (needsPromotion(fen, from, sq)) {
      setPromo(from + sq);
      setSay(t("blindfold.grid.choosePromotion", { from, to: sq }));
    } else {
      setSay(t("blindfold.grid.move", { from, to: sq }));
      setFrom(null);
      onMove(from + sq);
    }
  }

  function choose(piece: string) {
    setSay(t("blindfold.grid.promote", { from: promo!.slice(0, 2), to: promo!.slice(2), piece }));
    onMove(promo! + piece);
    setPromo(null);
    setFrom(null);
    grid.refocus();
  }

  return (
    <div className="board-frame relative aspect-square w-full max-w-[var(--board-max,480px)]">
      <div dir="ltr" role="group" data-testid="blind-board" aria-label={t(disabled ? "blindfold.grid.waiting" : "blindfold.grid.label")} className="grid h-full grid-cols-8 grid-rows-8">
        {(orientation === "white" ? SQUARES : SQUARES.toReversed()).map((sq, i) => {
          const last = mode === "lastMove" && lastMove?.includes(sq);
          const look = mode !== "hidden" && squareColour(sq) === "dark" ? "bg-[var(--sq-dark)] text-[var(--coord-on-dark)]" : "bg-[var(--sq-light)] text-[var(--coord-on-light)]";
          return (
            <button
              key={sq}
              {...grid.cell(i)}
              type="button"
              aria-label={sq}
              aria-pressed={from === sq}
              aria-disabled={disabled}
              onKeyDown={(e) => e.key === "Escape" && (from || promo) ? cancel() : grid.onKeyDown(e, i)}
              onClick={() => press(sq)}
              className={`relative min-w-0 text-xs font-semibold ${last ? "bg-[var(--last-move-fill)] text-[var(--coord-on-light)]" : look} focus-visible:z-10 focus-visible:outline-offset-[-3px] focus-visible:outline-[var(--mark)] aria-pressed:ring-4 aria-pressed:ring-inset aria-pressed:ring-[#1c2024] aria-disabled:cursor-not-allowed`}
            >
              {mode !== "hidden" && <>
                {i % 8 === 0 && <span aria-hidden="true" className="absolute start-1 top-0.5">{sq[1]}</span>}
                {i > 55 && <span aria-hidden="true" className="absolute bottom-0.5 end-1">{sq[0]}</span>}
              </>}
            </button>
          );
        })}
      </div>
      {promo && (
        <div role="group" aria-label={t("blindfold.grid.promoteTo")} className="absolute inset-x-2 bottom-2 z-20 flex flex-wrap gap-2 border-2 border-ink bg-paper p-2" onKeyDown={(e) => e.key === "Escape" && cancel()}>
          {PIECES.map((p, n) => (
            <button key={p} ref={n === 0 ? firstPiece : undefined} type="button" className={buttonClass()} onClick={() => choose(p)}>{t(`blindfold.piece.${p}`)}</button>
          ))}
          <button type="button" className={buttonClass()} onClick={cancel}>{t("blindfold.grid.cancel")}</button>
        </div>
      )}
      <p aria-live="polite" className="sr-only">{say}</p>
    </div>
  );
}
