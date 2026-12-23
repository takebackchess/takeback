'use client';

import { useId, useLayoutEffect, useRef, useState } from 'react';
import { San } from '@/components/chess/San';
import { useT } from '@/components/i18n/I18nProvider';
import { Tail } from './Tail';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { sceneSvg, spotOf, type Tone } from '@/lib/comic/scene';
import type { Panel } from '@/lib/comic/story';

const shade = (t: Tone) => [`var(--t-${t}-l)`, `var(--t-${t}-d)`] as const; // app/comic.css: the night edition dims them

/** What is inside a panel's frame: the drawing, its caption, the bubble beside the piece that speaks, the bang. */
export function PanelArt({ p, cap }: { p: Panel; cap?: string }) {
  const t = useT();
  const id = useId().replace(/\W/g, '');
  const box = useRef<HTMLDivElement>(null), bubble = useRef<HTMLDivElement>(null), top = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current!, b = bubble.current;
    if (!b || !p.say) return;
    const { who, under, beside } = p.say, [sx, sy] = spotOf(p, who);
    const place = () => {
      const w = el.clientWidth, h = el.clientHeight, side = Math.max(w, h), sq = side / p.span, edge = h * 0.056 + 8; // clear of a slanted side
      if (!w) return;
      const x = w / 2 + (sx - 0.5) * side, y = h / 2 + (sy - 0.5) * side, bw = b.offsetWidth, bh = b.offsetHeight;
      const left = Math.round(Math.min(Math.max(x - bw / 2, edge), w - edge - bw)), min = top.current ? top.current.offsetHeight + 10 : 12;
      if (beside) {
        b.style.left = `${Math.min(x + sq * 0.42 + 16, w - edge - bw)}px`;
        b.style.top = `${Math.min(Math.max(y - bh * 0.6, 12), h - bh - 12)}px`;
        return;
      }
      b.style.left = `${left}px`;
      b.style.top = `${Math.min(Math.max(under ? y + sq * 0.46 + 22 : y - sq * 0.5 - bh - 20, min), h - bh - 12)}px`;
      const round = Math.min(parseFloat(getComputedStyle(b).borderTopLeftRadius), bh / 2); // the tail stands on the straight part
      b.style.setProperty('--tx', `${Math.max(Math.min(x - left - 10, bw - round - 28), round - 4)}px`);
    };
    place();
    const o = new ResizeObserver(place);
    o.observe(el); o.observe(b); // the bubble too: its letters arrive with the font
    return () => o.disconnect();
  }, [p]);
  return (
    <div className="c-clip"><div ref={box} className="c-in">
      <div aria-hidden="true" dangerouslySetInnerHTML={{ __html: sceneSvg(p, id, shade) }} />
      {(cap || p.cap) && <div ref={top} className="c-cap"><San>{cap ?? t(p.cap!.key, p.cap!.vars)}</San></div>}
      {p.say && <div ref={bubble} className="c-say" data-under={p.say.under || undefined} data-beside={p.say.beside || undefined}>{t(p.say.key, p.say.vars)}<Tail /></div>}
      {p.bang && <div aria-hidden="true" className="c-bang">{t(`comic.bang.${p.bang}`)}</div>}
    </div></div>
  );
}

/** A panel that is torn off and drawn again when it changes. */
export function Redrawn({ p, className = '' }: { p: Panel; className?: string }) {
  const { animation } = usePrefs();
  const [now, setNow] = useState<{ p: Panel; old?: Panel }>({ p });
  if (now.p !== p) setNow({ p, old: animation ? now.p : undefined });
  return (
    <div className={`c-panel ${className}`}>
      <PanelArt key={`${p.fen}${p.on}${p.tone}`} p={p} />
      {now.old && [0, 1].map((i) => <div key={`${now.old!.fen}${i}`} aria-hidden="true" className="c-half" onAnimationEnd={i ? () => setNow({ p }) : undefined}><PanelArt p={now.old!} /></div>)}
    </div>
  );
}
