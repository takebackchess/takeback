import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { STORY, TURN } from '@/lib/home/story';
import { isLocale } from '@/lib/i18n/config';
import { getT } from '@/lib/i18n/server';

export const alt = 'Takeback';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// The home page's first screen, still: the hall-green bar with the mark, the headline in ink on paper, and the board
// at the moment White takes the pawn, ringed in the coach's red pen.
const PAPER = '#f5f6f1';
const INK = '#10231a';
const HALL = '#1d5a3c';
const NOW = '#ffe14a';
const RED = '#b3261a';
const MARK = ['#ffffff', '#7fa992', '#7fa992', NOW];
const LIGHT = '#edeadb';
const DARK = '#3f7d5c';
const BAR = 90;
const SQ = (size.height - BAR) / 8;
const ROLE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

// Read from node_modules at build time, so the image never fetches anything from the network.
const pkg = (...path: string[]) => join(process.cwd(), 'node_modules', ...path);
// Sofia Sans draws Cyrillic the Bulgarian way unless the text is marked Russian, which next/og cannot do: Fira there.
const font = (family: string, subset: string) => readFile(pkg('@fontsource', family, 'files', `${family}-${subset}-800-normal.woff`));

/** The board's own piece pictures, as data URIs by "white knight". */
async function pieces(): Promise<Map<string, string>> {
  const css = await readFile(pkg('@lichess-org/chessground/assets/chessground.cburnett.css'), 'utf8');
  return new Map([...css.matchAll(/piece\.(\w+)\.(\w+)\s*\{[^}]*?url\(['"]?(data:[^'")]+)/g)].map((m) => [Object.values(ROLE).includes(m[1]) ? `${m[2]} ${m[1]}` : `${m[1]} ${m[2]}`, m[3]]));
}

function Diagram({ art }: { art: Map<string, string> }) {
  const { fen, last } = STORY[TURN + 1];
  const squares = fen.split(' ')[0].split('/').flatMap((row) => [...row].flatMap((c) => (/\d/.test(c) ? Array<string>(Number(c)).fill('') : [c])));
  const name = (i: number) => 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8));
  const ring = squares.findIndex((_, i) => name(i) === last![1]);
  return (
    <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', width: SQ * 8, height: SQ * 8 }}>
      {squares.map((c, i) => (
        <div key={i} style={{ display: 'flex', width: SQ, height: SQ, background: last!.includes(name(i)) ? NOW : (i + Math.floor(i / 8)) % 2 ? DARK : LIGHT }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- drawn into a picture, not a page */}
          {c && <img width={SQ} height={SQ} src={art.get(`${c < 'a' ? 'white' : 'black'} ${ROLE[c.toLowerCase()]}`)} />}
        </div>
      ))}
      <svg viewBox="0 0 100 100" width={SQ * 1.6} height={SQ * 1.6} style={{ position: 'absolute', left: ((ring % 8) - 0.3) * SQ, top: (Math.floor(ring / 8) - 0.3) * SQ }}>
        <path fill="none" stroke={RED} strokeWidth={5} strokeLinecap="round" d="M20 26C44 2 88 10 93 44C98 82 58 99 30 90C2 80 0 42 26 18" />
      </svg>
    </div>
  );
}

export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const t = await getT(isLocale(raw) ? raw : 'en');
  const [latin, cyrillic, art] = await Promise.all([font('sofia-sans-extra-condensed', 'latin'), font('fira-sans-extra-condensed', 'cyrillic'), pieces()]);
  return new ImageResponse(
    (
      // One family per subset file: next/og falls back along the family list, not between files of one family.
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: PAPER, color: INK, fontFamily: 'Sofia, Fira', fontWeight: 800 }}>
        <div style={{ display: 'flex', alignItems: 'center', height: BAR, padding: '0 56px', background: HALL, color: '#ffffff', fontSize: 58 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', width: 42, height: 42, gap: 4, marginRight: 18 }}>
            {MARK.map((m, i) => <div key={i} style={{ width: 19, height: 19, background: m }} />)}
          </div>
          Takeback
        </div>
        <div style={{ flex: 1, display: 'flex', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 600, padding: '52px 0 40px 56px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', fontSize: 134, lineHeight: 0.98 }}>
              {t('home.hero.title').split(' ').map((w, i) => <span key={i} style={{ marginRight: 24 }}>{w}</span>)}
            </div>
            <div style={{ display: 'flex', fontSize: 40, color: HALL }}>takebackchess.com</div>
          </div>
          <Diagram art={art} />
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Sofia', data: latin, weight: 800, style: 'normal' },
        { name: 'Fira', data: cyrillic, weight: 800, style: 'normal' },
      ],
    },
  );
}
