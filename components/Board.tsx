"use client";

import { createElement, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Chess, type Square } from "chess.js";
import { Chessground } from "@lichess-org/chessground";
import type { Api } from "@lichess-org/chessground/api";
import type { Key } from "@lichess-org/chessground/types";
import { useT } from "@/components/i18n/I18nProvider";
import { usePrefs } from "@/components/prefs/PrefsProvider";
import { nearMove, playMove, soundFor } from "@/lib/sound";
import { needsPromotion } from "@/lib/blindfold/promotion";

const PIECES = ["q", "r", "b", "n"] as const;
const ROLE = { q: "queen", r: "rook", b: "bishop", n: "knight" } as const;
export type Promotion = (typeof PIECES)[number];

type Props = {
  fen: string;
  orientation?: "white" | "black";
  onMove?: (from: string, to: string, promotion?: Promotion) => void;
  interactive?: boolean;
  lastMove?: [string, string];
  /** `from` equal to `to` rings that square instead. */
  arrows?: { from: string; to: string }[];
  /** A drawing on the corner of a square, over the pieces. */
  mark?: { at: string; sign: ReactNode; colour: string };
  /** Announce drag moves in a live region; off when the parent announces moves itself. */
  announce?: boolean;
  /** No move sounds: a board that plays by itself. */
  silent?: boolean;
};

function view(chess: Chess) {
  const dests = new Map<Key, Key[]>();
  for (const m of chess.moves({ verbose: true })) {
    const list = dests.get(m.from) ?? [];
    list.push(m.to);
    dests.set(m.from, list);
  }
  const color = chess.turn() === "w" ? "white" : "black";
  return {
    fen: chess.fen(),
    turnColor: color,
    check: chess.inCheck(),
    movable: { color, dests },
  } as const;
}

const SQUARE = /^[a-h][1-8]$/;

export default function Board({ fen, orientation = "white", onMove, interactive = true, lastMove, arrows, mark, announce: speak = true, silent = false }: Props) {
  const t = useT();
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api>(null);
  const chess = useRef(new Chess());
  const [announce, setAnnounce] = useState("");
  const prefs = usePrefs();
  const lastFen = useRef<string | null>(null);
  const onMoveRef = useRef(onMove);
  useEffect(() => {
    onMoveRef.current = onMove;
  });
  // A pawn dropped on the last rank waits here, with the fen it was played in, until a piece is picked.
  const [promo, setPromo] = useState<{ from: string; to: string; fen: string } | null>(null);
  const promoRef = useRef(promo); // the fen effect reads it without re-running
  useEffect(() => { promoRef.current = promo; });
  const pickRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const backTo = useRef<Element | null>(null); // where focus was when the picker opened (the review's key handler)

  const finish = useCallback((from: string, to: string, promotion?: Promotion) => {
    const m = chess.current.move({ from: from as Square, to: to as Square, promotion });
    setAnnounce(m.san);
    api.current?.set(view(chess.current));
    onMoveRef.current?.(from, to, promotion);
  }, []);

  // Arrows only while the board has a size: on a hidden page (display none) chessground computes square positions
  // as 0 / 0 and draws lines at NaN. They come back when the board is shown again.
  const shapes = useRef<{ orig: Key; dest?: Key; brush: "green" }[]>([]);
  const shown = () => (el.current?.offsetWidth ?? 0) > 0;

  useEffect(() => {
    // observed before chessground mounts its own observer: callbacks run in creation order, so the arrows are
    // cleared before chessground redraws at zero size
    const ro = typeof ResizeObserver === "undefined" ? undefined
      : new ResizeObserver(() => api.current?.set({ drawable: { autoShapes: shown() ? shapes.current : [] } }));
    ro?.observe(el.current!);
    // born on the given position: chessground's default start position would show, then animate into this one
    api.current = Chessground(el.current!, {
      fen,
      orientation,
      movable: {
        free: false,
        showDests: true,
        events: {
          after(orig, dest) {
            if (!needsPromotion(chess.current.fen(), orig, dest)) return finish(orig, dest);
            api.current?.set({ movable: { color: undefined } });
            backTo.current = document.activeElement;
            setPromo({ from: orig, to: dest, fen: chess.current.fen() });
          },
        },
      },
    });
    // a call or a system gesture ends the touch without a "touchend", which is all chessground listens for: the piece hung in the air (276)
    const drop = () => api.current?.cancelMove();
    document.addEventListener("touchcancel", drop);
    // chessground keeps the board's place on the page and forgets it only on a scroll or a resize: when something above
    // the board comes or goes, presses and arrows would land on other squares (388)
    const box = el.current!;
    const forget = () => api.current?.state.dom.bounds.clear();
    box.addEventListener("pointerdown", forget, true);
    return () => { box.removeEventListener("pointerdown", forget, true); document.removeEventListener("touchcancel", drop); ro?.disconnect(); api.current?.destroy(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fen and orientation only seed the first draw; the effect below follows them
  }, [finish]);

  // a new position from the parent drops a pending pick
  const picking = promo && promo.fen === fen ? promo : null;
  useEffect(() => {
    if (picking) pickRefs.current[0]?.focus();
  }, [picking]);

  // focus goes back where it was, so keyboard shortcuts on the page keep working
  const refocus = () => (backTo.current instanceof HTMLElement && backTo.current.isConnected ? backTo.current : el.current)?.focus({ preventScroll: true });
  function pick(p: Promotion) {
    setPromo(null);
    finish(picking!.from, picking!.to, p);
    refocus();
  }
  function cancel() {
    setPromo(null);
    // the pawn goes back to its square
    api.current?.set({ ...view(chess.current), lastMove: lastMove as Key[] | undefined, selected: undefined });
    refocus();
  }

  // Animation follows the switch in Settings and the device's reduced-motion setting.
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    api.current?.set({ animation: { enabled: prefs.animation && !still, duration: 180 } });
  }, [prefs.animation]);

  useEffect(() => {
    // only real squares: an engine's "0000" or "(none)" in a finished position would draw a line at NaN
    // an arrow from a square to itself is a ring on that square (chessground draws a shape with no dest as a circle)
    shapes.current = (arrows ?? []).filter((a) => SQUARE.test(a.from) && SQUARE.test(a.to)).map((a) => ({ orig: a.from as Key, ...(a.to !== a.from && { dest: a.to as Key }), brush: "green" as const }));
    const drawable = { autoShapes: shown() ? shapes.current : [] };
    // a pick is pending in this very position: leave the pawn where it was dropped, update only the overlay bits
    if (promoRef.current?.fen === fen) return void api.current?.set({ orientation, drawable });
    // a new position drops a pending pick, so it can't come back when the player returns here
    if (promoRef.current) setPromo(null);
    chess.current = new Chess(fen);
    const v = view(chess.current);
    // a sound when the position moves by a move or two (lib/sound nearMove), not on the first draw, a reset or a jump
    if (prefs.sound && !silent && lastFen.current && lastFen.current !== fen && lastMove && nearMove(lastFen.current, fen))
      playMove(soundFor(lastFen.current, fen, chess.current.inCheck()));
    lastFen.current = fen;
    api.current?.set({
      ...v,
      ...(interactive ? {} : { movable: { color: undefined, dests: new Map() } }),
      orientation,
      lastMove: lastMove as Key[] | undefined,
      selected: undefined,
      drawable,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- arrays are compared by content via the key below
  }, [fen, orientation, interactive, lastMove?.join(), (arrows ?? []).map((a) => a.from + a.to).join()]);

  return (
    <>
      {/* the printed diagram: room around the squares for the coordinates, outside the frame (globals.css) */}
      <div dir="ltr" data-move-kind={mark && ""} style={mark && { "--move-kind": mark.colour } as React.CSSProperties}
        className="board-diagram relative w-full max-w-[var(--board-max,480px)] xl:max-w-[var(--board-max,600px)]">
        <div className="relative">
        <div ref={el} role="img" aria-label={t("ui.board")} className="board-frame aspect-square w-full" />
        {mark && <Corner at={mark.at} white={orientation === "white"}>{mark.sign}</Corner>}
        {picking && (
          <Picker
            col={orientation === "white" ? picking.to.charCodeAt(0) - 97 : 104 - picking.to.charCodeAt(0)}
            top={(picking.to[1] === "8") === (orientation === "white")}
            color={picking.to[1] === "8" ? "white" : "black"}
            label={t("blindfold.grid.promoteTo")}
            name={(p) => t(`blindfold.piece.${p}`)}
            refs={pickRefs}
            onPick={pick}
            onCancel={cancel}
          />
        )}
        </div>
      </div>
      {speak && (
        <p aria-live="polite" className="sr-only">
          {announce}
        </p>
      )}
    </>
  );
}

/** On the square's upper right corner, and still inside the board at its edges. */
function Corner({ at, white, children }: { at: string; white: boolean; children: ReactNode }) {
  const file = at.charCodeAt(0) - 97, rank = Number(at[1]);
  const left = ((white ? file : 7 - file) + 1) * 12.5 - 3.6, top = (white ? 8 - rank : rank - 1) * 12.5 - 2.6;
  return (
    <span className="pointer-events-none absolute z-10 w-[6.2%]" style={{ left: `${Math.min(left, 93.8)}%`, top: `${Math.max(top, 0)}%` }}>{children}</span>
  );
}

/** Four squares running from the promotion square toward the centre, over a dimmed board, as on lichess. */
function Picker({ col, top, color, label, name, refs, onPick, onCancel }: {
  col: number; top: boolean; color: "white" | "black"; label: string; name: (p: Promotion) => string;
  refs: React.RefObject<(HTMLButtonElement | null)[]>; onPick: (p: Promotion) => void; onCancel: () => void;
}) {
  // Escape closes only this, wherever the focus is: caught before the page's own Escape, which leaves the session (456)
  const escape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    onCancel();
  });
  useLayoutEffect(() => { // from the moment it is on the screen, not a moment later
    const h = (e: KeyboardEvent) => escape(e);
    document.addEventListener("keydown", h, true);
    return () => document.removeEventListener("keydown", h, true);
  }, []);
  function key(e: React.KeyboardEvent, i: number) {
    e.stopPropagation(); // the page's own shortcuts (the review's arrows, f, n…) must not act while choosing
    // Down walks away from a top-edge square, Up away from a bottom-edge one
    const d = { ArrowDown: top ? 1 : -1, ArrowUp: top ? -1 : 1, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (d === undefined) return;
    e.preventDefault();
    refs.current[(i + d + 4) % 4]?.focus();
  }
  return (
    // .cg-wrap scopes chessground's piece images; inline position because its own `relative` outranks utilities
    <div role="group" aria-label={label} className="cg-wrap z-20 bg-black/40"
      style={{ position: "absolute", inset: 0 }}
      onClick={(e) => e.target === e.currentTarget && onCancel()}>
      {PIECES.map((p, i) => (
        <button key={p} ref={(b) => { refs.current[i] = b; }} type="button" aria-label={name(p)} title={name(p)}
          onKeyDown={(e) => key(e, i)} onClick={() => onPick(p)}
          className="rounded-full bg-[var(--sq-light)] outline-offset-[-3px] hover:bg-now focus-visible:bg-now"
          style={{ position: "absolute", width: "12.5%", height: "12.5%", insetInlineStart: `${col * 12.5}%`, top: `${(top ? i : 7 - i) * 12.5}%` }}>
          {createElement("piece", { className: `${ROLE[p]} ${color}`, style: { width: "100%", height: "100%" } })}
        </button>
      ))}
    </div>
  );
}
