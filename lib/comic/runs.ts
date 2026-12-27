import type { Panel } from './story';

// The rules of a run, a panel each (components/puzzle/RunPage.tsx letters the figures over them). Checked in heads.test.ts.
export const TIMED: Panel[] = [
  { fen: 'r1bqkbnr/pp1ppppp/2n5/8/3NP3/8/PPP2PPP/RNBQKB1R b KQkq - 0 4', me: 'w', on: 'd4', ghost: 'f3', tone: 'sky', span: 3.4, tilt: -5, dx: 0.3, dy: 0.7, cap: { key: 'puzzles.rule.clock' } },
  { fen: 'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4', me: 'w', on: 'f7', ghost: 'h5', tone: 'calm', span: 3.6, tilt: -4, dy: 0.25, burst: true, cap: { key: 'puzzles.rule.solve' } },
  { fen: 'rnb1kbnr/ppp1pppp/8/8/8/6P1/PPPP1P1P/RNBQKBNq w Qkq - 0 4', me: 'w', on: 'h1', tone: 'red', span: 3.4, tilt: -4, dx: -0.4, dy: 0.2, cap: { key: 'puzzles.rule.miss' } },
];
export const STREAK: Panel[] = [
  // one more square up, one stronger piece
  { fen: 'k7/8/5Q2/4R3/3B4/2N5/1P6/6K1 b - - 0 1', me: 'w', on: 'f6', tone: 'sky', span: 6.3, tilt: 18, dx: -2.5, dy: 1.2, cap: { key: 'puzzles.rule.harder' } },
  // one careless pawn move, and it is mate
  { fen: 'rnb1k1nr/pppp1ppp/8/2b1p3/4P3/P2P3P/1PP2qP1/RNBQKBNR w KQkq - 0 5', me: 'w', on: 'f2', ghost: 'f6', tone: 'red', span: 4.4, tilt: 4, dx: -0.2, dy: 0.65, burst: true, bang: 'mate', cap: { key: 'puzzles.rule.ends' } },
];
