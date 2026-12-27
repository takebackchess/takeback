// The report as a 1200x630 PNG, drawn on a canvas in the browser: nothing leaves the device. It is the page's ruled
// sheet on paper and ink: an ink rule above and below, soft rules between rows, no boxes, tints or pills.
// Always the light page (the light tokens of globals.css): a shared image doesn't follow the viewer's colour scheme.
const PAPER = '#ffffff', INK = '#14110f', INK_SOFT = '#3a4650', RULE_SOFT = '#cfdde6';
const W = 1200, H = 630, M = 60;
// the sheets open on the header's ink rule (TOP): one rule there, not two 36px apart
const ROW = 46, HEAD = 36, TOP = 160; // a sheet row at its least, the column-head row, the sheets' top
const SPLIT = 680, SIDE = 740; // the sheet ends at SPLIT; the lines and the patterns start at SIDE

export type Card = {
  title: string; range: string; cols: [string, string]; rows: [string, string, string][]; lines: [string, string][];
  patternsTitle: string; patterns: [string, string][]; none: string;
};

/** Breaks a text at its spaces into lines no wider than `w`; one word wider than that keeps a line of its own. */
export function fold(s: string, w: number, width: (line: string) => number): string[] {
  const out: string[] = [];
  for (const word of s.split(' ')) {
    const line = out.length ? `${out[out.length - 1]} ${word}` : word;
    if (out.length && width(line) <= w) out[out.length - 1] = line;
    else out.push(word);
  }
  return out;
}

export async function reportPng(card: Card): Promise<Blob> {
  await document.fonts.ready;
  const family = getComputedStyle(document.body).fontFamily;
  const num = getComputedStyle(document.documentElement).getPropertyValue('--num-stack').trim() || family; // the condensed face
  const rtl = getComputedStyle(document.documentElement).direction === 'rtl';
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  g.direction = rtl ? 'rtl' : 'ltr';
  // x is measured from the reading start, so an rtl page gets a mirrored image
  const fill = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillStyle = color;
    g.fillRect(rtl ? W - x - w : x, y, w, h);
  };
  const text = (s: string, x: number, y: number, font: string, color: string, end = false, max?: number) => {
    g.font = font;
    g.fillStyle = color;
    g.textAlign = end ? 'end' : 'start';
    g.fillText(s, rtl ? W - x : x, y, max);
  };
  // prose wraps at word breaks inside its column, at most `lines` lines
  const wrap = (s: string, x: number, y: number, w: number, font: string, color: string, lead: number, lines: number) => {
    g.font = font;
    fold(s, w, (x) => g.measureText(x).width).slice(0, lines).forEach((l, i) => text(l, x, y + i * lead, font, color, false, w));
  };
  // a ruled list: an ink rule above and below, soft rules between, the figures at the row's end in columns as wide
  // as their heads; without heads, one figure column
  const sheet = (x: number, y: number, w: number, rows: [string, ...string[]][], row: number, head?: string[]) => {
    const heads = `400 15px ${family}`, figure = `600 28px ${num}`;
    g.font = heads;
    const widths = (head ?? ['']).map((h) => Math.max(g.measureText(h).width, 96) + 24);
    const ends = widths.map((_, i) => x + w - widths.slice(i + 1).reduce((a, b) => a + b, 0));
    fill(x, y, w, 2, INK);
    let top = y + 2;
    if (head) {
      head.forEach((h, i) => text(h, ends[i], top + 24, heads, INK_SOFT, true));
      top += HEAD;
    }
    rows.forEach(([label, ...figures], i) => {
      if (head || i) fill(x, top, w, 1, RULE_SOFT);
      g.font = figure;
      const room = (head ? ends[0] - widths[0] : ends[0] - g.measureText(figures[0] ?? '').width - 16) - x;
      // a long label (Russian, Spanish, German) takes two lines, smaller ones; the canvas squeezes only what still doesn't fit
      const width = (s: string) => g.measureText(s).width;
      let lines = [label], font = '';
      for (const size of [20, 17, 16, 15, 14, 13]) {
        g.font = font = `500 ${size}px ${family}`;
        lines = fold(label, room, width);
        if (lines.length <= (size === 20 ? 1 : 2) && lines.every((l) => width(l) <= room)) break;
      }
      if (lines.length > 2) lines = [lines[0], lines.slice(1).join(' ')];
      lines.forEach((l, j) => text(l, x, top + row / 2 + 7 + (j - (lines.length - 1) / 2) * 20, font, INK, false, room));
      figures.forEach((f, j) => text(f, ends[j], top + row / 2 + 9, figure, j ? INK_SOFT : INK, true));
      top += row;
    });
    fill(x, top, w, 2, INK);
    return top + 2;
  };

  fill(0, 0, W, H, '#7cc8ff');
  fill(24, 24, W - 48, H - 48, INK);
  fill(28, 28, W - 56, H - 56, PAPER);
  // the page header: the title in the display face, the period, the wordmark at the end; one ink rule under it
  text(card.title, M, 104, `600 60px ${num}`, INK);
  text('Takeback', W - M, 104, `600 24px ${num}`, INK_SOFT, true);
  text(card.range, M, 140, `400 20px ${family}`, INK_SOFT, false, W - 2 * M);
  fill(M, 160, W - 2 * M, 2, INK);

  // shortcut: the image holds up to 7 main rows and the patterns that fit (3 at least); the page holds every one
  // a short period's rows open up to fill the image; seven still fit at the least height
  const rows = card.rows.slice(0, 7), row = Math.max(ROW, Math.min(58, Math.floor((H - M - TOP - HEAD) / Math.max(rows.length, 5))));
  sheet(M, TOP, SPLIT - M, rows, row, card.cols);
  const below = sheet(SIDE, TOP, W - M - SIDE, card.lines, row);

  text(card.patternsTitle, SIDE, below + 48, `600 20px ${family}`, INK);
  if (card.patterns.length) sheet(SIDE, below + 64, W - M - SIDE, card.patterns.slice(0, Math.floor((H - below - 100) / ROW)), ROW);
  else wrap(card.none, SIDE, below + 82, W - M - SIDE, `400 18px ${family}`, INK, 26, 4);

  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('canvas.toBlob gave nothing'))), 'image/png'));
}
