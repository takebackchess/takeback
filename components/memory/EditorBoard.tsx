"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Square } from "chess.js";
import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { DrawShape } from "@lichess-org/chessground/draw";
import type { Color, Role } from "@lichess-org/chessground/types";
import { movePlacement, toBoardFen, pieceCount, type PieceChar, type Placement } from "@/lib/memory/positions";
import { applyTyped, words } from "@/lib/memory/score";
import { buttonClass } from "@/components/ui";
import { useLocale, useT } from "@/components/i18n/I18nProvider";

type Props = {
  value: Placement;
  onChange: (p: Placement) => void;
  shapes?: DrawShape[];
  interactive: boolean;
  /** Filled with a function that applies pending typed text; null means it has bad tokens. */
  pendingRef?: RefObject<(() => Placement | null) | null>;
  /** Places of the board and of the pieces with the text box, in the caller's grid. */
  boardClass?: string;
  toolsClass?: string;
  /** Under the text box: the buttons that end the rebuild. */
  children?: ReactNode;
};

const ROLES: [PieceChar, Role][] = [
  ["K", "king"],
  ["Q", "queen"],
  ["R", "rook"],
  ["B", "bishop"],
  ["N", "knight"],
  ["P", "pawn"],
];
const COLORS: Color[] = ["white", "black"];
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// chessground styles the <piece> element by tag name
const Piece = "piece" as unknown as "span";

function read(api: Api): Placement {
  const p: Placement = {};
  for (const [k, pc] of api.state.pieces) {
    if (k === "a0") continue; // pseudo-key while dragging from the palette
    const l = { king: "k", queen: "q", rook: "r", bishop: "b", knight: "n", pawn: "p" }[pc.role];
    p[k as Square] = (pc.color === "white" ? l.toUpperCase() : l) as PieceChar;
  }
  return p;
}

export default function EditorBoard({ value, onChange, shapes, interactive, pendingRef, boardClass = "", toolsClass = "", children }: Props) {
  const t = useT();
  const locale = useLocale();
  const el = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // the page loads this board lazily, after its own focus effect has run; autoFocus would scroll the board away
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);
  const api = useRef<Api>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const onChangeRef = useRef(onChange);
  const valueRef = useRef(value);
  const last = useRef(value); // last known placement, before any chessground side effect
  const moving = useRef<[Square, Square] | null>(null);
  useEffect(() => {
    onChangeRef.current = onChange;
    valueRef.current = value;
    last.current = value;
  });

  useEffect(() => {
    const a = Chessground(el.current!, {
      fen: toBoardFen(valueRef.current),
      movable: { free: true, color: "both" },
      premovable: { enabled: false },
      draggable: { deleteOnDropOff: true },
      drawable: { enabled: false },
      animation: { enabled: false },
      events: {
        move: (orig, dest) => {
          moving.current = [orig as Square, dest as Square];
        },
        change: () => {
          const m = moving.current;
          moving.current = null;
          // chessground applies en passant/castling even in free mode; keep exactly one piece moved
          let p = read(a);
          if (m) {
            p = movePlacement(last.current, m[0], m[1]);
            if (toBoardFen(read(a)) !== toBoardFen(p)) a.set({ fen: toBoardFen(p) });
          }
          last.current = p;
          onChangeRef.current(p);
        },
      },
    });
    api.current = a;
    const drop = () => a.cancelMove(); // as in Board.tsx (276)
    document.addEventListener("touchcancel", drop);
    const box = el.current!, forget = () => a.state.dom.bounds.clear(); // as in Board.tsx (388)
    box.addEventListener("pointerdown", forget, true);
    return () => { box.removeEventListener("pointerdown", forget, true); document.removeEventListener("touchcancel", drop); a.destroy(); };
  }, []);

  // Apply outside changes only when they differ from the board, so editing is never reset.
  useEffect(() => {
    const a = api.current;
    if (a && toBoardFen(read(a)) !== toBoardFen(value)) a.set({ fen: toBoardFen(value) });
  }, [value]);

  useEffect(() => {
    api.current?.set({
      movable: { free: true, color: interactive ? "both" : undefined },
      draggable: { enabled: interactive, deleteOnDropOff: true },
      selectable: { enabled: interactive },
    });
  }, [interactive]);

  useEffect(() => {
    api.current?.set({ drawable: { autoShapes: shapes ?? [] } });
  }, [shapes]);

  function apply(): Placement | null {
    if (!text.trim()) return value;
    const r = applyTyped(value, text, locale);
    if (!r.ok) {
      setError(t("memory.editor.bad", { tokens: r.bad.join(", ") }));
      return null;
    }
    const c = pieceCount(r.placement);
    setError(t("memory.editor.placed", { pieces: t("memory.pieceCount", { count: c }) }));
    setText("");
    last.current = r.placement;
    api.current?.set({ fen: toBoardFen(r.placement) });
    onChange(r.placement);
    return r.placement;
  }
  useEffect(() => {
    if (pendingRef) pendingRef.current = apply;
  });

  const n = pieceCount(value);
  const listed = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return (
    <div data-testid="editor-board" data-fen={toBoardFen(value)} className="contents">
      <div className={boardClass}><div ref={el} dir="ltr" role="application" aria-label={t(interactive ? "memory.editor.rebuildLabel" : "memory.editor.answerLabel")} className="aspect-square w-full max-w-[var(--board-max,480px)]" /></div>
      {interactive && (<div className={toolsClass}>
      <div className="flex flex-col gap-1">
        <p id="palette-hint" className="sr-only">
          {t("memory.editor.hint")}
        </p>
        {COLORS.map((color) => (
          <div key={color} className="grid grid-cols-6 gap-1">
            {ROLES.map(([letter, role]) => (
              <button
                key={role}
                type="button"
                tabIndex={-1}
                aria-label={capitalize(words((color === "white" ? letter : letter.toLowerCase()) as PieceChar, t))}
                aria-describedby="palette-hint"
                onPointerDown={(e) => e.button === 0 && api.current?.dragNewPiece({ role, color }, e.nativeEvent, true)}
                className="cg-wrap relative aspect-square touch-none rounded-md border border-rule bg-[var(--sq-light)]"
              >
                <Piece className={`${color} ${role}`} style={{ position: "relative", display: "block", width: "100%", height: "100%" }} />
              </button>
            ))}
          </div>
        ))}
      </div>
      <label className="flex flex-col gap-1 font-bold">
        {t("memory.editor.typeLabel")}
        <input
          ref={input}
          value={text}
          disabled={!interactive}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              apply();
            }
          }}
          className="min-h-11 rounded-sm border border-ink-soft bg-surface px-3 py-2 font-normal text-ink disabled:opacity-50"
        />
      </label>
      <p aria-live="polite" className="min-h-5 text-sm">
        {error}
      </p>
      <p className="sr-only">
        {listed.length ? t("memory.editor.board", { list: listed.map(([sq, c]) => `${words(c as PieceChar, t)} ${sq}`).join(", ") }) : t("memory.editor.empty")}
      </p>
      <div className="flex items-center justify-between text-sm">
        <span className="tabular-nums text-ink-soft">
          {t("memory.editor.count", { pieces: t("memory.pieceCount", { count: n }) })}
        </span>
        <button
          type="button"
          disabled={!interactive}
          onClick={() => {
            setError("");
            last.current = {};
            api.current?.set({ fen: "8/8/8/8/8/8/8/8" });
            onChange({});
          }}
          className={buttonClass("quiet")}
        >
          {t("memory.editor.clear")}
        </button>
      </div>
      {children}
      </div>)}
    </div>
  );
}
