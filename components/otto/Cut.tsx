'use client';

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Tail } from '@/components/comic/Tail';
import { useT } from '@/components/i18n/I18nProvider';
import { OttoPiece } from '@/components/mascot/Otto';
import { PIECES } from '@/lib/comic/pieces';
import { cut, spot, type Piece } from '@/lib/otto/play';
import type { MsgKey } from '@/lib/i18n/t';

export type CutProps = {
  at: string;
  pieces: Piece[];
  tone?: 'sun' | 'red' | 'calm';
  last?: string; // a move, both its squares marked
  lift?: string; // the square whose piece is in the hand
  bob?: string; // the square whose piece asks to be picked up
  beams?: string[];
  bang?: { sq: string; word: string };
  say?: { sq: string; text: string };
  fall?: boolean; // Black's king, checkmated
};

const place = (at: string, sq: string) => { const [x, y] = spot(at, sq); return { transform: `translate(${x * 100}%, ${y * 100}%)` }; };

/** A red line from the attacker's square to the attacked one, on a 100 by 100 board. */
function beam(at: string, uci: string) {
  const [[a, b], [c, d]] = [spot(at, uci.slice(0, 2)), spot(at, uci.slice(2))].map(([x, y]) => [x * 20 + 10, y * 20 + 10]);
  const n = Math.hypot(c - a, d - b), p = (-(d - b) / n) * 8, q = ((c - a) / n) * 8;
  return `M${a} ${b}L${c + p} ${d + q} ${c - p} ${d - q}Z`;
}

/** The bubble at the piece that speaks: over it, under it or beside it, where it covers the least of the other pieces. */
function Say({ at, sq, text, pieces }: { at: string; sq: string; text: string; pieces: Piece[] }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const b = el.current!, box = b.parentElement!, [x, y] = spot(at, sq);
    const others = pieces.filter((p) => !p.gone).map((p) => spot(at, p.sq));
    const put = () => {
      const w = box.clientWidth, s = w / 5, mid = (x + 0.5) * s, gap = 22, edge = 3;
      const css = getComputedStyle(b), words = document.createRange();
      const frame = ['paddingLeft', 'paddingRight', 'borderLeftWidth', 'borderRightWidth'].reduce((n, k) => n + parseFloat(css[k as 'paddingLeft']), 0);
      words.selectNodeContents(b.firstChild!);
      let best = { cost: Infinity, l: edge, t: edge, bw: 0, how: '' };
      for (const most of [0.66, 0.5, 0.38]) { // one line, or two or three short ones
        b.style.width = '';
        b.style.maxWidth = `${most * 100}%`;
        const grown = b.offsetWidth / b.getBoundingClientRect().width; // it may still be popping up
        const bw = Math.ceil(words.getBoundingClientRect().width * grown + frame) + 1;
        b.style.width = `${bw}px`;
        const bh = b.offsetHeight;
        const offer = (l: number, t: number, how: string, extra: number) => {
          if (l < edge || t < edge || l + bw > w - edge || t + bh > w - edge) return;
          const cost = extra + (0.66 - most) * 40 + others.reduce((sum, [c, r]) => {
            const a = Math.min(l + bw, (c + 0.85) * s) - Math.max(l, (c + 0.15) * s), d = Math.min(t + bh, (r + 0.95) * s) - Math.max(t, (r + 0.1) * s);
            return sum + (a > 0 && d > 0 ? a * d : 0);
          }, 0);
          if (cost < best.cost) best = { cost, l, t, bw, how };
        };
        // the tail stands on the bubble's straight part, so the bubble slides only so far
        const from = Math.max(edge, mid - bw + 28), to = Math.min(mid - 28, w - edge - bw);
        for (let k = 0; k <= 12; k++) {
          const l = from + ((to - from) * k) / 12, off = Math.abs(l + bw / 2 - mid) / 10;
          offer(l, y * s - gap - bh, '', off);
          offer(l, (y + 1) * s + gap - 6, 'under', off + 4);
        }
        offer((x + 1) * s + 12, (y + 0.5) * s - bh / 2, 'right', 30);
        offer(x * s - 12 - bw, (y + 0.5) * s - bh / 2, 'left', 30);
      }
      const { l, t, bw, how } = best;
      b.toggleAttribute('data-under', how === 'under');
      if (how === 'left' || how === 'right') b.dataset.beside = how; else delete b.dataset.beside;
      Object.assign(b.style, { left: `${l}px`, top: `${t}px`, width: `${bw}px`, maxWidth: 'none' });
      b.style.setProperty('--tx', `${Math.min(Math.max(mid - l - 12, 12), bw - 38)}px`);
    };
    put();
    const o = new ResizeObserver(put);
    o.observe(box); o.observe(b); // the bubble too: its letters arrive with the font
    return () => o.disconnect();
  }, [at, sq, text, pieces]);
  return <div ref={el} className="c-say o-say" style={{ left: 0 }}>{text}<Tail /></div>;
}

/** Five by five squares of a board, drawn. The play board and every small picture of a page. */
export function Cut({ at, pieces, tone, last, lift, bob, beams, bang, say, fall, children }: CutProps & { children?: React.ReactNode }) {
  const odd = (at.charCodeAt(0) - 97 + +at[1] - 1) % 2 === 0;
  return (
    <div className={`o-cut ${odd ? 'o-odd' : ''}`} data-tone={tone}>
      {last && [last.slice(0, 2), last.slice(2, 4)].map((s) => <span key={s} aria-hidden="true" className="o-sq o-last" style={place(at, s)} />)}
      {beams && <svg aria-hidden="true" className="o-beam" viewBox="0 0 100 100">{beams.map((b) => <path key={b} d={beam(at, b)} />)}</svg>}
      {pieces.map((p) => (
        <span key={p.id} aria-hidden="true" data-piece={p.gone ? undefined : p.k} data-sq={p.sq} style={place(at, p.sq)}
          className={`o-sq o-pc ${p.gone ? 'o-gone' : p.sq === lift ? 'o-lift' : p.sq === bob ? 'o-bob' : ''} ${fall && p.k === 'bK' ? 'o-fall' : ''}`}>
          {p.id === 0 ? <OttoPiece queen={p.k === 'wQ'} /> : <svg viewBox="0 0 45 45" dangerouslySetInnerHTML={{ __html: PIECES[p.k[0] + p.k[1].toLowerCase()] }} />}
        </span>
      ))}
      {children}
      {bang && (
        <svg key={bang.sq + bang.word} aria-hidden="true" className="o-bang" viewBox="0 0 100 100" style={{ left: `${spot(at, bang.sq)[0] * 20 - 5}%`, top: `${spot(at, bang.sq)[1] * 20 - 5}%` }}>
          <path d="M50 2 61 24 84 12 79 36 99 48 79 62 86 87 61 77 50 99 39 77 15 88 21 62 1 50 21 36 15 12 39 24Z" /><text x="50" y="58" textLength="66" lengthAdjust="spacingAndGlyphs">{bang.word}</text>
        </svg>
      )}
      {say && <Say at={at} pieces={pieces} {...say} />}
    </div>
  );
}

const STEP: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

export const pieceKey = (p: Piece) => `memory.piece.${p.k[0] === 'w' ? p.k[1] : p.k[1].toLowerCase()}` as MsgKey;
/** The squares to press, over the picture. One tab stop: the arrow keys walk the board, Enter or Space takes and puts down. */
export function Squares({ at, pieces, from, to, start, reach, onPick, onDrag }: { at: string; pieces: Piece[]; from?: string; to: string[]; start: string; reach: Record<string, string[]>; onPick: (sq: string) => void; onDrag: (from: string, to: string) => void }) {
  const t = useT();
  const all = cut(at), [on, setOn] = useState(start);
  const box = useRef<HTMLDivElement>(null), down = useRef<{ s: string; x: number; y: number; el: HTMLElement | null }>(undefined);
  function key(e: KeyboardEvent) {
    const d = STEP[e.key];
    if (!d) return;
    e.preventDefault();
    const i = all.indexOf(on), x = (i % 5) + d[0], y = Math.floor(i / 5) + d[1];
    if (x < 0 || x > 4 || y < 0 || y > 4) return;
    setOn(all[y * 5 + x]);
    box.current?.querySelectorAll('button')[y * 5 + x].focus();
  }
  function drop() {
    const d = down.current, el = d?.el;
    down.current = undefined;
    if (el?.style.translate) { // put down where it is, without gliding there a second time
      Object.assign(el.style, { translate: '', zIndex: '', transition: 'none' });
      requestAnimationFrame(() => requestAnimationFrame(() => { el.style.transition = ''; }));
    }
    return d;
  }
  const under = (e: React.PointerEvent) => (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.dataset.s;
  return (
    <div ref={box} role="group" aria-label={t('otto.board')} className="o-squares" onKeyDown={key}
      onPointerDown={(e) => { const s = under(e); down.current = s && reach[s] ? { s, x: e.clientX, y: e.clientY, el: box.current!.parentElement!.querySelector<HTMLElement>(`[data-piece][data-sq="${s}"]`) } : undefined; }}
      onPointerMove={(e) => { // the piece stays under the finger; a tap that trembles is not a drag
        const d = down.current; if (!d?.el || !e.buttons) return;
        const x = e.clientX - d.x, y = e.clientY - d.y;
        if (d.el.style.translate || Math.hypot(x, y) > 6) Object.assign(d.el.style, { translate: `${x}px ${y}px`, zIndex: '3' });
      }}
      onPointerCancel={() => drop()} onPointerLeave={() => drop()}
      onPointerUp={(e) => { const s = under(e), d = drop(); if (d && s && s !== d.s) onDrag(d.s, s); }}>
      {all.map((s) => {
        const p = pieces.find((x) => !x.gone && x.sq === s), can = to.includes(s);
        const piece = p && (p.id === 0 ? 'Otto' : t(pieceKey(p)));
        const name = piece ? t('otto.square', { square: s, piece }) : s;
        return <button key={s} type="button" data-s={s} tabIndex={s === on ? 0 : -1} aria-pressed={s === from || undefined} aria-label={can ? t('otto.can', { square: name }) : name}
          className={can ? (p ? 'o-eat' : 'o-dot') : ''} onFocus={() => setOn(s)} onClick={() => onPick(s)} />;
      })}
    </div>
  );
}
