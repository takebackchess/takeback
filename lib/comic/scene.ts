import { PIECES } from './pieces';

// One drawn panel of a comic strip: a close-up of a position. A string, not elements, because the same drawing goes on
// the page (components/comic/Panel.tsx) and into the link picture (lib/comic/picture.tsx).
// Safe as markup: everything in it is a number, a colour from TONES or a drawing from PIECES.

export type Side = 'w' | 'b';
export type Tone = 'sky' | 'sun' | 'red' | 'calm';
export type Scene = {
  fen: string;
  me: Side; // whose side the board is seen from
  on: string; // the square in the middle
  ghost?: string; // where the piece on it came from: speed lines
  tone: Tone;
  span: number; // how many squares wide
  tilt?: number; // degrees
  dx?: number;
  dy?: number; // the camera, in squares off the middle
  burst?: true;
  beams?: string[]; // squares whose pieces aim at the middle
  aims?: [string, string][]; // any other piece's aim: from, at
};

const FILES = 'abcdefgh';
export const INK = '#14110f';
export const SUN = '#ffd91a';
/** The light and the dark square of each tone, as print. On the page they are CSS variables, so the night edition dims them. */
export const TONES: Record<Tone, [string, string]> = { sky: ['#ffffff', '#7cc8ff'], sun: ['#ffffff', '#ffd91a'], red: ['#ffd3ca', '#ff4b3a'], calm: ['#ffffff', '#bfe3c8'] };

export function squaresOf(fen: string): Record<string, string> {
  const m: Record<string, string> = {};
  fen.split(' ')[0].split('/').forEach((row, r) => {
    let f = 0;
    for (const c of row) {
      if (/\d/.test(c)) { f += Number(c); continue; }
      m[FILES[f] + (8 - r)] = (c < 'a' ? 'w' : 'b') + c.toLowerCase();
      f++;
    }
  });
  return m;
}

/** The column and row of square `s` as the board is seen. */
export const cell = (me: Side, s: string): [number, number] => {
  const f = FILES.indexOf(s[0]), r = Number(s[1]) - 1;
  return me === 'w' ? [f, 7 - r] : [7 - f, r];
};
const n = (x: number) => Math.round(x * 1000) / 1000;

/** The middle of square `s` as a share of the panel's drawn square (0 to 1 is inside it), the tilt applied. */
export function spotOf(o: Scene, s: string): [number, number] {
  const [cx, cy] = cell(o.me, o.on), [x, y] = cell(o.me, s), a = ((o.tilt ?? 0) * Math.PI) / 180, dx = x - cx, dy = y - cy;
  return [(dx * Math.cos(a) - dy * Math.sin(a) - (o.dx ?? 0)) / o.span + 0.5, (dx * Math.sin(a) + dy * Math.cos(a) - (o.dy ?? 0)) / o.span + 0.5];
}

const piece = (code: string, x: number, y: number, size = 1, extra = '') => `<g transform="translate(${n(x)} ${n(y)}) scale(${n(size / 45)})"${extra}>${PIECES[code]}</g>`;

/** The drawing goes into the page as markup and a panel may come from a restored backup: only numbers and known tones get in.
 *  `id`: unique on the page (the dots are a pattern, faded in by a mask). `colour`: a tone's two squares; print by default. */
export function sceneSvg(o: Scene, id: string, colour: (t: Tone) => readonly [string, string] = (t) => TONES[t]): string {
  const m = squaresOf(o.fen), [cx, cy] = cell(o.me, o.on), [lt, dk] = colour(Object.keys(TONES).includes(o.tone) ? o.tone : 'calm'), mx = cx + 0.5, my = cy + 0.5;
  const reach = o.span * 0.75 + 1.5; // what the frame can show, tilted and in a panel up to twice as wide as high
  const near = (x: number, y: number) => Math.abs(x + 0.5 - mx - (o.dx ?? 0)) < reach && Math.abs(y + 0.5 - my - (o.dy ?? 0)) < reach;
  let g = `<rect x="-.12" y="-.12" width="8.24" height="8.24" fill="${INK}"/><rect width="8" height="8" fill="${lt}"/><path fill="${dk}" d="`;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if ((x + y) % 2) g += `M${x} ${y}h1v1h-1z`;
  g += `"/><rect x="-6" y="-6" width="20" height="20" fill="url(#d${id})" mask="url(#m${id})"/>`;
  for (const [s, at] of [...(o.beams ?? []).map((b) => [b, o.on]), ...(o.aims ?? [])]) {
    const [bx, by] = cell(o.me, s), [tx, ty] = cell(o.me, at), L = Math.hypot(tx - bx, ty - by) || 1, nx = (-(ty - by) / L) * 0.46, ny = ((tx - bx) / L) * 0.46;
    g += `<path d="M${n(bx + 0.5)} ${n(by + 0.5)}L${n(tx + 0.5 + nx)} ${n(ty + 0.5 + ny)}L${n(tx + 0.5 - nx)} ${n(ty + 0.5 - ny)}Z" fill="#ff4b3a" fill-opacity=".5"/>`;
  }
  if (o.burst) {
    const p = Array.from({ length: 28 }, (_, i) => { const a = (i / 28) * Math.PI * 2, r = i % 2 ? 0.72 : 1.12 + ((i * 7) % 5) * 0.09; return `${n(mx + Math.cos(a) * r)},${n(my + Math.sin(a) * r)}`; });
    g += `<polygon points="${p.join(' ')}" fill="${SUN}" stroke="${INK}" stroke-width=".07" stroke-linejoin="round"/>`;
  }
  if (o.ghost && m[o.on]) {
    const [gx, gy] = cell(o.me, o.ghost), L = Math.hypot(cx - gx, cy - gy) || 1, nx = -(cy - gy) / L, ny = (cx - gx) / L, f = Math.max(0.72, 1 - 0.55 / L); // the lines of a long move still reach the piece
    for (const k of [-0.26, 0, 0.26]) g += `<path d="M${n(gx + 0.5 + nx * k)} ${n(gy + 0.5 + ny * k)}L${n(gx + 0.5 + (cx - gx) * f + nx * k)} ${n(gy + 0.5 + (cy - gy) * f + ny * k)}" stroke="${INK}" stroke-width=".055" stroke-linecap="round"/>`;
    g += piece(m[o.on], gx, gy, 1, ' opacity=".28"');
  }
  for (const s in m) if (s !== o.on) { const [x, y] = cell(o.me, s); if (near(x, y)) g += piece(m[s], x, y); }
  if (m[o.on]) g += piece(m[o.on], cx - 0.09, cy - 0.12, 1.18);
  const x0 = mx + (o.dx ?? 0) - o.span / 2, y0 = my + (o.dy ?? 0) - o.span / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x0)} ${n(y0)} ${n(o.span)} ${n(o.span)}" preserveAspectRatio="xMidYMid slice"><defs>`
    + `<linearGradient id="f${id}" x1="0" y1="0" x2="1" y2="1"><stop offset=".35" stop-color="#000"/><stop offset="1" stop-color="#999"/></linearGradient><mask id="m${id}"><rect x="-6" y="-6" width="20" height="20" fill="url(#f${id})"/></mask>`
    + `<pattern id="d${id}" width=".16" height=".16" patternUnits="userSpaceOnUse" patternTransform="rotate(32)"><circle cx=".08" cy=".08" r=".04" fill="${INK}"/></pattern></defs>`
    + `<rect x="-20" y="-20" width="48" height="48" fill="${dk}"/><g transform="rotate(${n(o.tilt ?? 0)} ${n(mx)} ${n(my)})">${g}</g></svg>`;
}
