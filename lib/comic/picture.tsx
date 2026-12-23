import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import type { Locale } from '@/lib/i18n/config';
import { getT } from '@/lib/i18n/server';
import type { Comic } from './code';
import { INK, sceneSvg, spotOf, SUN, TONES } from './scene';
import { mistakeStrip, timeWords, type Panel } from './story';

// The picture a link shows: the strip up to the bad ending, an empty last panel and the question. It never holds the
// answer. Drawn by next/og, which knows neither cqw nor clip-path nor "wrap where it balances": sizes are in pixels.

export const size = { width: 1200, height: 630 };
const W = 1200, PAD = 40, GAP = 16, LINE = 6, TOP = 34, H = 484, SKEW = 4, LEAN = Math.tan((SKEW * Math.PI) / 180) * H;

// Read from node_modules when it is drawn, so nothing is fetched from the network (next.config.ts lists the files).
const font = (family: string, subset: string, weight: number) => readFile(join(process.cwd(), 'node_modules', '@fontsource', family, 'files', `${family}-${subset}-${weight}-normal.woff`));

type T = Awaited<ReturnType<typeof getT>>;

function Drawn({ p, i, x, w, lo, t }: { p: Panel; i: number; x: number; w: number; lo: number; t: T }) {
  const side = Math.max(w, H), sq = side / p.span, [sx, sy] = p.say ? spotOf(p, p.say.who) : [0, 0];
  const px = Math.min(Math.max(w / 2 + (sx - 0.5) * side, 60), w - 60), py = H / 2 + (sy - 0.5) * side;
  const words = p.say && t(p.say.key, p.say.vars), long = (words?.length ?? 0) > 34, type = long ? 21 : 25, bw = Math.min(w - (long ? 24 : 56), 300), left = Math.min(Math.max(px - bw / 2, lo + 12), w - bw - 12);
  const rows = words ? Math.ceil((words.length * type * 0.56) / (bw - 48)) + 1 : 0; // about how tall the bubble gets: next/og cannot be asked
  const top = Math.min(py + sq * 0.46 + 24, H - rows * type * 1.12 - 24);
  // the crop is worked out here: next/og stretches a picture to its box, whatever the svg says
  const full = w + LEAN, svg = sceneSvg(p, `p${i}`, (tone) => TONES[tone]).replace(/viewBox="(\S+) (\S+) (\S+) \S+"/, (_, x0, y0, span) => {
    const vw = (+span * full) / Math.max(full, H), vh = (+span * H) / Math.max(full, H);
    return `width="${full}" height="${H}" viewBox="${+x0 + (+span - vw) / 2} ${+y0 + (+span - vh) / 2} ${vw} ${vh}"`;
  });
  return (
    <div style={{ position: 'absolute', left: x, top: TOP, width: w, height: H, display: 'flex', overflow: 'hidden', border: `${LINE}px solid ${INK}`, transform: `skewX(-${SKEW}deg)` }}>
      <div style={{ position: 'absolute', left: -LEAN / 2 - LINE, top: -LINE, width: w + LEAN, height: H, display: 'flex', transform: `skewX(${SKEW}deg)` }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a picture, not a page */}
        <img width={full} height={H} src={`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`} />
      </div>
      {p.cap && !p.cap.vars?.move && (
        <div style={{ position: 'absolute', left: 0, top: 0, width: w - 50, display: 'flex' }}>
          <div style={{ display: 'flex', padding: `4px 14px 6px ${lo + 14}px`, background: SUN, color: INK, borderRight: `4px solid ${INK}`, borderBottom: `4px solid ${INK}`, fontSize: 23, lineHeight: 1.12 }}>{t(p.cap.key, p.cap.vars)}</div>
        </div>
      )}
      {/* the letters twice: their outline, and themselves on top */}
      {p.bang && [14, 0].map((o) => <div key={o} style={{ position: 'absolute', right: 16, top: 10, display: 'flex', fontFamily: 'Dela Gothic One, Dela Gothic One Cyrillic', fontSize: Math.min(62, (w - 36) / (t(`comic.bang.${p.bang!}`).length * 0.68)), color: o ? INK : SUN, transform: 'rotate(-8deg)', ...(o && { WebkitTextStroke: `${o}px ${INK}` }) }}>{t(`comic.bang.${p.bang!}`)}</div>)}
      {words && (
        <div style={{ position: 'absolute', left, top, width: bw, display: 'flex', justifyContent: 'center' }}>
          <div style={{ display: 'flex', padding: '10px 18px', border: `4px solid ${INK}`, borderRadius: 30, background: '#ffffff', color: INK, fontSize: type, lineHeight: 1.12 }}>{words}</div>
        </div>
      )}
      {words && <svg width="30" height="31" viewBox="0 0 30 31" style={{ position: 'absolute', left: px - 15, top: top - 27 }}><path d="M1 38 14 3 29 38" fill="#ffffff" stroke={INK} strokeWidth="4" /></svg>}
    </div>
  );
}

export async function picture(comic: Comic, locale: Locale) {
  const t = await getT(locale);
  const [dela, delaC, hand, handC] = await Promise.all([font('dela-gothic-one', 'latin', 400), font('dela-gothic-one', 'cyrillic', 400), font('shantell-sans', 'latin', 800), font('shantell-sans', 'cyrillic', 800)]);
  const panels = mistakeStrip({ ...comic, time: comic.secs === undefined ? undefined : timeWords(comic.secs, locale) });
  const n = panels.length + 1, w = (W - PAD * 2 - GAP * (n - 1)) / n, out = LEAN / 2 + LINE; // the outer panels run on past the row's end, and are cut straight there
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#ffffff', color: INK, fontFamily: 'Shantell Sans, Shantell Sans Cyrillic' }}>
        {panels.map((p, i) => <Drawn key={i} p={p} i={i} x={PAD + i * (w + GAP) - (i ? 0 : out)} w={w + (i ? 0 : out)} lo={i ? 0 : out} t={t} />)}
        <div style={{ position: 'absolute', left: PAD + (n - 1) * (w + GAP), top: TOP, width: w + out, height: H, paddingRight: out, display: 'flex', alignItems: 'center', justifyContent: 'center', border: `${LINE}px solid ${INK}`, background: SUN, fontFamily: 'Dela Gothic One', fontSize: 210, transform: `skewX(-${SKEW}deg)` }}>?</div>
        {['left', 'right'].map((side) => <div key={side} style={{ position: 'absolute', [side]: 0, top: 0, width: PAD + LINE, height: TOP + H, display: 'flex', background: '#ffffff' }} />)}
        {['left', 'right'].map((side) => <div key={side} style={{ position: 'absolute', [side]: PAD, top: TOP, width: LINE, height: H, display: 'flex', background: INK }} />)}
        <div style={{ position: 'absolute', left: PAD, right: PAD, top: TOP + H, bottom: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', fontFamily: 'Dela Gothic One, Dela Gothic One Cyrillic', fontSize: 38 }}>{t(`comic.picture.${comic.fen.split(' ')[1] as 'w' | 'b'}`)}</div>
          <div style={{ display: 'flex', fontSize: 28 }}>takebackchess.com</div>
        </div>
      </div>
    ),
    // one family per subset file: next/og falls back along the family list, not between the files of one family
    { ...size, fonts: [{ name: 'Dela Gothic One', data: dela, weight: 400 }, { name: 'Dela Gothic One Cyrillic', data: delaC, weight: 400 }, { name: 'Shantell Sans', data: hand, weight: 800 }, { name: 'Shantell Sans Cyrillic', data: handC, weight: 800 }] },
  );
}
