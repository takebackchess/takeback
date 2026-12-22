'use client';

import { useEffect, useRef } from 'react';
import { PIECES, type PieceCode } from '@/lib/art/pieces';
import { PLIES, START_BOARD, type Board } from '@/lib/art/backgroundGame';

// The home hero's background: the game next door. A flat, faint board sits just behind the demo board,
// up and to the side of it, and a real game plays out on it one move at a time, with the last move lit and
// now and then an engine arrow for the move about to come.

const PLY = 2400; // ms between moves
const GLIDE = 280; // ms a piece takes to slide
const TAKE = 200; // ms a captured piece takes to fade
const ARROW = 900; // ms the arrow shows before its move
// The moves that get an arrow: about every fifth, picked from those the eye can see beside the demo board.
const ARROWS = new Set([1, 7, 12, 16, 21, 26, 34]);
const HOLD = 4000; // ms the final position holds
const BACK = 800; // ms the cross-fade back to the start takes
const END = PLIES.length * PLY + HOLD;
const LOOP = END + BACK;

// Shapes clear of every text box use the first alpha; shapes touching one the second. All in ink at about half
// the first field's contrast, and the last move and arrow in ink too, not the spot red: the demo diagram in
// front is the picture, this only a watermark behind it (V28).
const ALPHA = {
  light: { square: [0.025, 0.02], piece: [0.065, 0.045], lit: [0.06, 0.04], arrow: [0.08, 0.05] },
  dark: { square: [0.03, 0.025], piece: [0.06, 0.045], lit: [0.07, 0.045], arrow: [0.08, 0.05] },
};

type Colors = { ink: string; dark: boolean };
function readColors(el: Element): Colors {
  const cs = getComputedStyle(el);
  return { ink: cs.getPropertyValue('--ink').trim(), dark: cs.colorScheme === 'dark' };
}

// What the board shows at time t of the loop: k moves played, the last one's glide (0-1), the move an arrow
// points at (0 for none), and the cross-fade back to the start (0-1).
type Frame = { k: number; glide: number; arrow: number; back: number };
function frameAt(t: number): Frame {
  if (t >= END) return { k: PLIES.length, glide: 1, arrow: 0, back: Math.min(1, (t - END) / BACK) };
  const k = Math.floor(t / PLY), next = k + 1;
  const arrow = ARROWS.has(next) && t - k * PLY >= PLY - ARROW ? next : 0;
  return { k, glide: k ? Math.min(1, (t - k * PLY) / GLIDE) : 1, arrow, back: 0 };
}
// When the picture next changes after time t: the next move, its arrow, the hold's end, the loop.
function nextEvent(t: number) {
  if (t >= END) return LOOP;
  const next = Math.floor(t / PLY) + 1;
  const arrow = ARROWS.has(next) ? next * PLY - ARROW : Infinity;
  return Math.min(...[next * PLY, arrow, END].filter((x) => x > t));
}
// Reduced motion: one frame after move 33 (lit), with the arrow for 34...Rc8 along the visible back rank.
const STILL: Frame = { k: 33, glide: 1, arrow: 34, back: 0 };

export default function BoardField() {
  const wrap = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current, box = wrap.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !box || !ctx) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)');

    let dpr = 1, colors = readColors(canvas), shown = '';
    let cw = 0, ch = 0; // the canvas covers only the part of the board that can show, never the whole hero
    let S = 0, bx = 0, on = false; // square size, the board's left edge in the canvas, whether to draw at all

    // Text boxes, in canvas coordinates (padded): a shape touching one keeps the AA-safe alpha.
    type Box = [number, number, number, number];
    let boxes: Box[] = [];
    const demo = () => document.querySelector('main [role=application]');
    const layout = () => {
      const W = box.getBoundingClientRect(), d = demo()?.getBoundingClientRect();
      on = !!d?.width && W.width >= 768;
      if (!d || !on) return;
      // Top-left corner 1.5 squares in from the demo's start edge and 1.75 squares above it (but below the site
      // header), so the demo covers most of the board and ranks 7-8 and the far files show. It bleeds off the
      // end edge and never sits under the text column.
      S = d.width * (72 / 384);
      const rtl = getComputedStyle(box).direction === 'rtl';
      const L = rtl ? d.right - W.left - 9.5 * S : d.left - W.left + 1.5 * S;
      // never up into the masthead: its dateline rules would cut through the faint pieces
      const dl = document.querySelector('main [data-dateline]')?.getBoundingClientRect();
      const T = Math.max(d.top - W.top - 1.75 * S, dl ? dl.bottom - W.top + 24 : 16);
      const left = Math.max(0, L), right = Math.min(W.width, L + 8 * S);
      cw = Math.max(0, right - left);
      ch = Math.max(0, Math.min(8 * S, W.height - T));
      bx = L - left;
      dpr = Math.min(devicePixelRatio || 1, 2);
      Object.assign(canvas.style, { left: `${left}px`, top: `${T}px`, width: `${cw}px`, height: `${ch}px` });
      if (Math.round(cw * dpr) !== canvas.width || Math.round(ch * dpr) !== canvas.height) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Fade in from the board's start edge, and out over its last two ranks.
      const inner = rtl ? `to left, transparent ${cw - bx - 8 * S}px, #000 ${cw - bx - 6.5 * S}px` : `to right, transparent ${bx}px, #000 ${bx + 1.5 * S}px`;
      canvas.style.maskImage = `linear-gradient(${inner}), linear-gradient(to bottom, #000 ${6 * S}px, transparent ${8 * S}px)`;
      canvas.style.maskComposite = 'intersect';
      const ox = W.left + left, oy = W.top + T;
      boxes = [...document.querySelectorAll('main h1, main h2, main p, main a, main button, main label')].flatMap((el) => {
        const r = el.getBoundingClientRect();
        return r.width ? [[r.left - ox - 12, r.top - oy - 12, r.right - ox + 12, r.bottom - oy + 12] as Box] : [];
      });
      rasterize();
      shown = '';
    };
    const touches = (x0: number, y0: number, x1: number, y1: number) => boxes.some(([a, b, c, d]) => x0 < c && x1 > a && y0 < d && y1 > b);

    // Each piece, decoded once, then drawn at the square size so drawImage never rescales an SVG per frame.
    const images = new Map<PieceCode, HTMLImageElement>();
    const sprites = new Map<PieceCode, HTMLCanvasElement>();
    let spriteSize = 0;
    const rasterize = () => {
      const px = Math.round(S * dpr);
      if (px === spriteSize && sprites.size === images.size) return;
      spriteSize = px;
      for (const [code, img] of images) {
        const s = sprites.get(code) ?? document.createElement('canvas');
        s.width = s.height = px;
        s.getContext('2d')?.drawImage(img, 0, 0, px, px);
        sprites.set(code, s);
      }
    };

    const at = (i: number): [number, number] => [bx + (i % 8) * S, (i >> 3) * S];
    const piece = (p: PieceCode, x: number, y: number, alpha: number) => {
      const s = sprites.get(p);
      if (!s) return;
      const a = (colors.dark ? ALPHA.dark : ALPHA.light).piece;
      ctx.globalAlpha = (touches(x, y, x + S, y + S) ? a[1] : a[0]) * alpha;
      ctx.drawImage(s, x, y, S, S);
    };
    const pieces = (board: Board, alpha: number, skip?: Set<number>) =>
      board.forEach((p, i) => { if (p && !skip?.has(i)) piece(p, ...at(i), alpha); });

    const draw = (f: Frame) => {
      const key = `${on}|${f.k}|${f.glide}|${f.arrow}|${f.back}|${colors.dark}`;
      if (key === shown) return;
      shown = key;
      ctx.clearRect(0, 0, cw, ch);
      if (!on) return;
      const A = colors.dark ? ALPHA.dark : ALPHA.light;
      const ply = f.k ? PLIES[f.k - 1] : undefined;
      const fade = 1 - f.back; // the final position and its last move, while it cross-fades to the start
      const lit = ply && fade > 0 ? [ply.from, ply.to] : [];

      // Dark squares, minus the lit ones, so the lit tint replaces them instead of stacking on them.
      ctx.fillStyle = colors.ink;
      for (let i = 0; i < 64; i++) {
        if (!(((i % 8) + (i >> 3)) % 2) || lit.includes(i)) continue;
        const [x, y] = at(i);
        ctx.globalAlpha = touches(x, y, x + S, y + S) ? A.square[1] : A.square[0];
        ctx.fillRect(x, y, S, S);
      }
      for (const i of lit) {
        const [x, y] = at(i);
        ctx.globalAlpha = (touches(x, y, x + S, y + S) ? A.lit[1] : A.lit[0]) * fade;
        ctx.fillRect(x, y, S, S);
      }

      if (f.back > 0) {
        pieces(PLIES[PLIES.length - 1].board, fade);
        pieces(START_BOARD, f.back);
      } else if (!ply || f.glide >= 1) {
        pieces(ply?.board ?? START_BOARD, 1);
      } else {
        // Mid-move: the position before it, its moving pieces sliding (ease-out), any captured piece fading.
        const before = f.k > 1 ? PLIES[f.k - 2].board : START_BOARD;
        const e = 1 - (1 - f.glide) ** 3;
        const moving = new Set(ply.slides.map(([a]) => a));
        const taken = before[ply.to] && !moving.has(ply.to) ? ply.to : -1;
        pieces(before, 1, new Set([...moving, taken]));
        if (taken >= 0) piece(before[taken]!, ...at(taken), Math.max(0, 1 - (f.glide * GLIDE) / TAKE));
        for (const [a, b] of ply.slides) {
          const [x0, y0] = at(a), [x1, y1] = at(b);
          piece(before[a]!, x0 + (x1 - x0) * e, y0 + (y1 - y0) * e, 1);
        }
      }

      // The engine arrow: a flat-ended shaft and a head, from the centre of one square to the next move's.
      if (f.arrow) {
        const m = PLIES[f.arrow - 1];
        const [x0, y0] = at(m.from), [x1, y1] = at(m.to);
        const ax = x0 + S / 2, ay = y0 + S / 2, dx = x1 - x0, dy = y1 - y0;
        const len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
        const half = S * 0.075, head = S * 0.45, wing = S * 0.2, tip = len - S * 0.1;
        const pt = (s: number, n: number): [number, number] => [ax + ux * s + nx * n, ay + uy * s + ny * n];
        ctx.beginPath();
        ctx.moveTo(...pt(0, -half));
        ctx.lineTo(...pt(tip - head, -half));
        ctx.lineTo(...pt(tip - head, -wing));
        ctx.lineTo(...pt(tip, 0));
        ctx.lineTo(...pt(tip - head, wing));
        ctx.lineTo(...pt(tip - head, half));
        ctx.lineTo(...pt(0, half));
        ctx.closePath();
        const x = Math.min(ax, ax + dx), y = Math.min(ay, ay + dy);
        ctx.globalAlpha = touches(x - wing, y - wing, x + Math.abs(dx) + wing, y + Math.abs(dy) + wing) ? A.arrow[1] : A.arrow[0];
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    // A virtual clock that only runs while the field is visible, so it resumes where it paused. Frames are
    // drawn only while something moves (a glide, the cross-fade); between moves a timeout waits for the next
    // change and the canvas is left alone.
    let acc = 0, since = 0, raf = 0, timer = 0, onScreen = true, k = -1;
    const clock = () => acc + (since ? performance.now() - since : 0);
    const current = () => (still.matches ? STILL : frameAt(clock() % LOOP));
    const tick = () => {
      raf = 0; timer = 0;
      const t = clock() % LOOP, f = current();
      if (f.k !== k) { k = f.k; colors = readColors(canvas); layout(); } // follows a theme switch and layout
      draw(f);
      if (!since) return;
      if ((f.k && f.glide < 1) || (f.back > 0 && f.back < 1)) raf = requestAnimationFrame(tick);
      else timer = window.setTimeout(tick, nextEvent(t) - t + 1);
    };
    const schedule = () => {
      const run = !still.matches && onScreen && !document.hidden;
      if (run && !since) { since = performance.now(); tick(); }
      if (!run && since) { acc = clock(); since = 0; cancelAnimationFrame(raf); clearTimeout(timer); raf = timer = 0; }
    };
    const redraw = () => { colors = readColors(canvas); layout(); draw(current()); schedule(); };

    for (const [code, uri] of Object.entries(PIECES) as [PieceCode, string][]) {
      const img = new Image();
      img.src = uri;
      img.decode().then(() => { images.set(code, img); spriteSize = 0; redraw(); }, () => {});
    }
    redraw();
    const ro = new ResizeObserver(redraw);
    ro.observe(box);
    const hero = demo()?.closest('section');
    if (hero) ro.observe(hero); // the demo's caption grows when solved, and the hero with it
    const io = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; schedule(); });
    io.observe(box);
    document.addEventListener('visibilitychange', schedule);
    still.addEventListener('change', redraw);
    // A Settings theme switch changes data-theme on <html>; the device scheme changes the media query.
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', redraw);
    const mo = new MutationObserver(redraw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      ro.disconnect(); io.disconnect(); mo.disconnect();
      document.removeEventListener('visibilitychange', schedule);
      still.removeEventListener('change', redraw);
      scheme.removeEventListener('change', redraw);
    };
  }, []);

  // No positioned ancestor up to <body>, so inset-x-0 spans the whole viewport width (the initial containing
  // block) without a horizontal scrollbar, while top stays where it sits in the flow. The canvas inside is
  // sized to the board alone. Below md the hero stacks and the board would sit under the text, so phones and
  // small tablets get nothing: the demo board is the picture there.
  return (
    <div ref={wrap} aria-hidden="true" className="pointer-events-none absolute inset-x-0 -z-10 -mt-20 hidden h-[46rem] md:block">
      <canvas ref={ref} className="absolute" />
    </div>
  );
}
