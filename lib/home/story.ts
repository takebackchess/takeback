import type { MsgKey } from '@/lib/i18n/t';

// The front page's comics: three old traps, nobody's games. Every legal move in each position was judged by Stockfish 19:
// `good` holds, `half` is playable with something stronger there, and each move in `lost` comes with the replies that
// refute it, so the page needs no engine.
export type Story = { id: 'scholar' | 'shilling' | 'backrank'; secs: number; fen: string; uci: string; best: string; line: string[]; good: string; half: string; lost: Record<string, string> };

export const STORIES: Story[] = [
  {
    id: 'scholar', secs: 2, fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
    uci: 'g8f6', best: 'g7g6', line: ['h5f7'],
    good: 'd8e7 d8f6 g8h6 g7g6',
    half: 'd7d5',
    lost: { a8b8: 'h5f7', d8g5: 'h5f7 e8d8 f7f8', d8h4: 'h5f7 e8d8 f7f8', e8e7: 'h5f7 e7d6 b1c3', f8e7: 'h5f7', f8d6: 'h5f7', f8c5: 'h5f7', f8b4: 'h5f7', f8a3: 'h5f7', g8e7: 'h5f7', a7a6: 'h5f7', a7a5: 'h5f7', b7b6: 'h5f7', b7b5: 'h5f7', d7d6: 'h5f7', g7g5: 'h5f7', h7h6: 'h5f7', c6b8: 'h5f7', c6e7: 'h5f7', c6d4: 'h5f7', c6b4: 'h5f7', c6a5: 'h5f7' },
  },
  {
    id: 'shilling', secs: 4, fen: 'r1bqkbnr/pppp1ppp/8/4p3/2BnP3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    uci: 'f3e5', best: 'f3d4', line: ['d8g5', 'e5f7', 'g5g2', 'h1f1', 'g2e4', 'c4e2', 'd4f3'],
    good: 'c4b3 f3d4 a2a4 c2c3 b1c3 e1g1',
    half: 'c4d5 c4f7 c4d3 c4e2 c4f1 f3g1 a2a3 b2b3 b2b4 d2d3 g2g3 h2h3 h2h4 b1a3 e1f1 h1g1 h1f1',
    lost: { c4b5: 'd4b5 f3e5 c7c6', c4a6: 'd4f3 d1f3 b7a6', c4e6: 'd7e6 b1c3 f7f6', f3g5: 'd8g5 e1g1 d7d5', f3h4: 'd8h4 e1g1 h4e4', g2g4: 'd7d5 f3d4 d5c4', d1e2: 'd4e2 c4e2 d7d6' },
  },
  {
    id: 'backrank', secs: 3, fen: '3r2k1/pp3ppp/8/4p3/8/2P5/PP3PPP/4R1K1 w - - 0 1',
    uci: 'e1e5', best: 'h2h3', line: ['d8d1', 'e5e1', 'd1e1'],
    good: 'c3c4 a2a3 a2a4 b2b3 b2b4 f2f3 f2f4 g2g3 g2g4 h2h3 h2h4 g1f1',
    half: 'e1f1 e1c1 e1b1 e1a1 g1h1',
    lost: { e1e2: 'd8d1 e2e1 d1e1', e1e3: 'd8d1 e3e1 d1e1', e1e4: 'd8d1 e4e1 d1e1', e1d1: 'd8d1' },
  },
];
/** The middle of the second story's game, for the small training boards. */
export const MIDGAME = STORIES[1].fen;

const TEXT: Record<Story['id'], Record<string, MsgKey>> = {
  scholar: { g7g6: 'comic.story.scholar.chase', d8e7: 'comic.story.scholar.queen', d8f6: 'comic.story.scholar.queen', g8h6: 'comic.story.scholar.knight' },
  shilling: { f3d4: 'comic.story.shilling.trade', e1g1: 'comic.story.shilling.castle' },
  backrank: Object.fromEntries(['h2h3', 'h2h4', 'g2g3', 'g2g4', 'f2f3', 'f2f4', 'g1f1'].map((u) => [u, 'comic.story.backrank.air' as const])),
};
const ANY = { scholar: 'comic.story.scholar.chase', shilling: 'comic.story.shilling.any', backrank: 'comic.story.backrank.any' } as const;

export type Judged = { q: 'good' | 'half' | 'lost'; why?: MsgKey; line: string[] };
export function judge(s: Story, uci: string): Judged {
  if (s.good.split(' ').includes(uci)) return { q: 'good', why: TEXT[s.id][uci] ?? ANY[s.id], line: [] };
  if (uci === s.uci) return { q: 'lost', why: `comic.story.${s.id}.played`, line: s.line };
  return s.lost[uci] ? { q: 'lost', line: s.lost[uci].split(' ') } : { q: 'half', line: [] };
}
