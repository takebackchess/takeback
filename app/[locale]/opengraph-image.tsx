import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { isLocale } from '@/lib/i18n/config';
import { getT } from '@/lib/i18n/server';

export const alt = 'Takeback';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

// D13, the wall chart: the hall-green bar with the mark, the headline in ink on paper, and one row of the chart
// (an invented session: 1, ½ and 0 with the time under each; the yellow cell is the round on the board).
const PAPER = '#f5f6f1';
const INK = '#10231a';
const HALL = '#1d5a3c';
const NOW = '#ffe14a';
const RED = '#b3261a';
const MARK = ['#ffffff', '#7fa992', '#7fa992', NOW];
const ROUNDS: ([string, string] | null)[] = [['1', '0:31'], ['0', '0:07'], ['½', '1:12'], ['1', '0:42'], ['1', '0:26'], ['0', '0:52'], null, null];
const ON = 5;

// Read from node_modules at build time, so the image never fetches fonts from the network.
const font = (pkg: string, file: string) => readFile(join(process.cwd(), 'node_modules/@fontsource', pkg, 'files', file));

function Row() {
  return (
    <div style={{ display: 'flex' }}>
      {ROUNDS.map((r, i) => (
        <div key={i} style={{ width: 134, height: 124, marginLeft: i ? -3 : 0, border: `3px solid ${INK}`, background: i === ON ? NOW : '#ffffff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
          {r && <div style={{ fontSize: 64, fontWeight: 700, lineHeight: 1, color: r[0] === '0' ? RED : INK }}>{r[0]}</div>}
          {r && <div style={{ fontSize: 22, marginTop: 6, color: r[0] === '0' && i !== ON ? RED : INK }}>{r[1]}</div>}
        </div>
      ))}
    </div>
  );
}

function Headline({ text }: { text: string }) {
  const words = text.split(' ');
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', fontSize: 66, fontWeight: 700, lineHeight: 1.1, letterSpacing: '-0.02em', color: INK }}>
      {words.map((w, i) => <span key={i} style={{ marginRight: 18 }}>{w}</span>)}
    </div>
  );
}

export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = isLocale(raw) ? raw : 'en';
  const t = await getT(locale);
  const [latin, cyrillic] = await Promise.all([
    font('ibm-plex-sans', 'ibm-plex-sans-latin-700-normal.woff'),
    font('ibm-plex-sans', 'ibm-plex-sans-cyrillic-700-normal.woff'),
  ]);
  return new ImageResponse(
    (
      // One family per subset file: next/og falls back along the family list, not between files of one family.
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', background: PAPER, fontFamily: 'Plex, PlexCyrillic' }}>
        <div style={{ display: 'flex', alignItems: 'center', height: 100, padding: '0 64px', background: HALL, color: '#ffffff', fontSize: 44, fontWeight: 700 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', width: 46, height: 46, gap: 6, marginRight: 20 }}>
            {MARK.map((m, i) => <div key={i} style={{ width: 20, height: 20, background: m }} />)}
          </div>
          Takeback
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '48px 64px 56px' }}>
          <Headline text={t('home.hero.title')} />
          <Row />
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Plex', data: latin, weight: 700, style: 'normal' },
        { name: 'PlexCyrillic', data: cyrillic, weight: 700, style: 'normal' },
      ],
    },
  );
}
