import type { Tile } from '@/lib/wall/load';

// The wall as a 1200x630 PNG, drawn on a canvas in the browser from the boards on the page: nothing leaves the device.
const W = 1200, H = 630, M = 28, GAP = 26, FOOT = 104, MAX = 21;
const HALL = '#7cc8ff', PAPER = '#ffffff', INK = '#14110f', RED = '#97100a';
const ROLE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** The most columns-by-rows room `n` boards can have: how many columns, and a board's side. */
export function fit(n: number): { cols: number; side: number } {
  let best = { cols: 1, side: 0 };
  for (let cols = 1; cols <= 7; cols++) {
    const rows = Math.ceil(n / cols);
    const side = Math.floor(Math.min((W - 2 * M - (cols - 1) * GAP) / cols, (H - FOOT - M - (rows - 1) * GAP) / rows) / 8) * 8;
    if (side > best.side) best = { cols, side };
  }
  return best;
}

/** The player's own piece pictures and board colours, read off a board on the page. */
async function look(board: Element) {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;transition:none!important'; // reduced motion's 1 ms one would still show the old colour
  board.append(probe);
  try {
    const colour = (v: string) => { probe.style.background = `var(${v})`; return getComputedStyle(probe).backgroundColor; };
    const squares = [colour('--sq-light'), colour('--sq-dark')];
    const art = new Map<string, HTMLImageElement>();
    await Promise.all(['white', 'black'].flatMap((side) => Object.values(ROLE).map(async (role) => {
      const el = document.createElement('piece');
      el.className = `${side} ${role}`;
      probe.append(el);
      const img = new Image();
      img.src = getComputedStyle(el).backgroundImage.replace(/^url\(["']?|["']?\)$/g, '');
      await img.decode();
      art.set(`${side} ${role}`, img);
    })));
    return { squares, art };
  } finally {
    probe.remove();
  }
}

export async function wallPng(list: Tile[], board: Element, words: { title: string; site: string; found: string; missed: string }): Promise<Blob> {
  await document.fonts.ready;
  const { squares, art } = await look(board);
  const num = getComputedStyle(document.documentElement).getPropertyValue('--num-stack').trim() || 'sans-serif';
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const fill = (x: number, y: number, w: number, h: number, c: string) => { ctx.fillStyle = c; ctx.fillRect(x, y, w, h); };
  fill(0, 0, W, H, HALL);
  const shown = list.slice(0, MAX), { cols, side } = fit(shown.length), sq = side / 8;
  const left = (W - Math.min(cols, shown.length) * (side + GAP) + GAP) / 2;
  shown.forEach(({ m, found }, i) => {
    const x0 = left + (i % cols) * (side + GAP), y0 = M + Math.floor(i / cols) * (side + GAP), black = m.fen.split(' ')[1] === 'b';
    for (let k = 0; k < 64; k++) fill(x0 + (k % 8) * sq, y0 + Math.floor(k / 8) * sq, sq, sq, squares[(k + Math.floor(k / 8)) % 2]);
    m.fen.split(' ')[0].split('/').forEach((row, r) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) { f += Number(ch); continue; }
        const img = art.get(`${ch === ch.toUpperCase() ? 'white' : 'black'} ${ROLE[ch.toLowerCase()]}`)!;
        ctx.drawImage(img, x0 + (black ? 7 - f : f) * sq, y0 + (black ? 7 - r : r) * sq, sq, sq);
        f++;
      }
    });
    if (found === undefined) return;
    // a tab in the gap over the board: it covers no piece
    const word = found ? words.found : words.missed;
    ctx.font = `700 18px ${num}`;
    fill(x0, y0 - 23, Math.min(side, ctx.measureText(word).width + 16), 23, PAPER);
    ctx.fillStyle = found ? INK : RED;
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(word, x0 + 8, y0 - 11, side - 16);
  });
  ctx.fillStyle = INK; ctx.textBaseline = 'middle';
  ctx.textAlign = 'left'; ctx.font = `800 58px ${num}`; ctx.fillText(words.title, M, H - FOOT / 2 + 4, 820);
  ctx.textAlign = 'right'; ctx.font = `700 34px ${num}`; ctx.fillText(words.site, W - M, H - FOOT / 2 + 4, 320);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('canvas.toBlob gave nothing'))), 'image/png'));
}
