import type { Panel } from './story';

// The drawing in a page's title card (components/ui/PageHeader.tsx). A piece only talks where the page is a place to
// start something, and only says what holds in the drawing; pages of figures (games, profile, report) stay silent.
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const KNIGHT = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2';
const CASTLED = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQ1RK1 b kq - 5 4';
const E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
const KINGS = '8/8/4k3/8/3PK3/8/8/8 b - - 0 1';
const EMPTY = '8/8/8/8/8/8/8/8 w - - 0 1';

export const HEADS = {
  games: { fen: KNIGHT, me: 'w', on: 'f3', ghost: 'g1', tone: 'sky', span: 3.4, tilt: -5 },
  import: { fen: KNIGHT.replace('4P3/5N2', '2B1P3/5N2').replace('RNBQKB1R', 'RNBQK2R'), me: 'w', on: 'c4', ghost: 'f1', tone: 'sky', span: 3.4, tilt: 4 },
  prep: { fen: CASTLED, me: 'w', on: 'e8', tone: 'sun', span: 3.4, tilt: 5 },
  profile: { fen: CASTLED, me: 'w', on: 'g1', tone: 'sky', span: 3.4, tilt: -4 },
  puzzles: { fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', me: 'w', on: 'f7', tone: 'sun', span: 3.4, tilt: -5, beams: ['h5', 'c4'] },
  plan: { fen: '8/4P3/8/8/8/8/8/8 w - - 0 1', me: 'w', on: 'e7', tone: 'calm', span: 3.2, tilt: -4, dx: 0.8, say: { key: 'comic.head.plan', who: 'e7', beside: true } },
  openings: { fen: E4, me: 'w', on: 'e4', ghost: 'e2', tone: 'sky', span: 3.4, tilt: 4, dx: 0.8, say: { key: 'comic.head.openings', who: 'e4', beside: true } },
  learn: { fen: START, me: 'w', on: 'g1', tone: 'sky', span: 3.2, tilt: -5, dx: 0.8, say: { key: 'comic.head.learn', who: 'g1', beside: true } },
  guide: { fen: KINGS, me: 'w', on: 'e4', tone: 'calm', span: 3.2, tilt: 4, dx: 0.8, say: { key: 'comic.head.guide', who: 'e4', beside: true } },
  blindfold: { fen: EMPTY, me: 'w', on: 'e4', tone: 'sky', span: 3.4, tilt: -4, dx: 0.8, say: { key: 'comic.head.blindfold', who: 'e4', beside: true } },
  memory: { fen: '8/8/8/8/8/5N2/8/8 w - - 0 1', me: 'w', on: 'f3', tone: 'sun', span: 3.2, tilt: 5, dx: 0.8, say: { key: 'comic.head.memory', who: 'f3', beside: true } },
  masters: { fen: '1n1Rkb1r/p4ppp/4q3/4p1B1/4P3/8/PPP2PPP/2K5 b k - 1 17', me: 'w', on: 'd8', ghost: 'd1', tone: 'calm', span: 3.6, tilt: -4, burst: true, dx: 0.8, say: { key: 'comic.head.masters', who: 'd8', beside: true } },
  feedback: { fen: START, me: 'w', on: 'b1', tone: 'calm', span: 3.2, tilt: 4, dx: 0.8, say: { key: 'comic.head.feedback', who: 'b1', beside: true } },
  missing: { fen: EMPTY, me: 'w', on: 'd4', tone: 'sun', span: 3.2, tilt: -6, dx: 0.8, say: { key: 'comic.head.missing', who: 'd4', beside: true } },
} satisfies Record<string, Panel>;
export type Head = keyof typeof HEADS;
