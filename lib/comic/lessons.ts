import type { LessonId } from '@/lib/lessons/lesson';
import type { GameLessonId } from '@/lib/masters/lessons';
import type { Scene } from './scene';

// The drawings on the covers of the lessons (/learn) and the game lessons (/masters). They are silent, so each one has to
// show its pattern by itself, and lessons.test.ts checks that it does: who attacks, what is pinned, what is mate.

/** The pattern itself. The last six have no line to draw: the piece the lesson is about stands in the middle. */
export const LESSON_ART: Record<LessonId, Scene> = {
  missed_fork: { fen: 'r1b1k1nr/ppNp1ppp/2n2q2/2b1p3/4P3/5N2/PPPP1PPP/R1BQKB1R b KQkq - 0 5', me: 'w', on: 'c7', aims: [['c7', 'a8'], ['c7', 'e8']], tone: 'sky', span: 6, tilt: -3, dy: -0.3 },
  missed_pin: { fen: '8/1R1b1kpp/5p2/8/8/5N2/5PPP/6K1 w - - 0 30', me: 'w', on: 'd7', aims: [['b7', 'd7']], tone: 'sky', span: 6, tilt: 3 },
  missed_skewer: { fen: '8/p4p1p/6p1/1R1k2q1/8/6P1/5PKP/8 b - - 0 40', me: 'w', on: 'd5', aims: [['b5', 'd5']], tone: 'sky', span: 6.8, tilt: -3, dx: 0.5 },
  missed_discovered: { fen: '3qk3/p5pp/1pN1R3/8/8/8/PP3PPP/6K1 b - - 0 25', me: 'w', on: 'c6', ghost: 'e7', aims: [['c6', 'd8'], ['e6', 'e8']], tone: 'sky', span: 6, tilt: 3, dx: 1, dy: -0.9 },
  hung_piece: { fen: 'rnbqkb1r/pppp1ppp/8/4p3/4n3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 0 4', me: 'w', on: 'e4', aims: [['c3', 'e4']], tone: 'sky', span: 5.4, tilt: -4, dx: -0.6, dy: 0.3 },
  quiet_move_missed: { fen: '7k/4R3/6K1/8/8/8/8/8 b - - 1 60', me: 'w', on: 'g6', ghost: 'f6', tone: 'sky', span: 5.8, tilt: 3, dx: -0.4, dy: -1.05 },
  missed_mate: { fen: '6rk/5Npp/8/8/8/8/5PPP/6K1 b - - 0 30', me: 'w', on: 'f7', aims: [['f7', 'h8']], tone: 'sky', span: 5.4, tilt: -4, dx: 0.7, dy: -0.3 },
  back_rank: { fen: '3R2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 30', me: 'w', on: 'g8', aims: [['d8', 'g8']], tone: 'sky', span: 6, tilt: 3, dx: -0.9, dy: 0.4 },
  allowed_tactic: { fen: 'r1b1kb1r/pppp1ppp/2n5/4p3/2B1P1nq/P1NP4/1PP2PPP/R1BQK1NR w KQkq - 1 6', me: 'w', on: 'f2', aims: [['g4', 'f2'], ['h4', 'f2']], tone: 'sky', span: 6.4, tilt: -3, dy: -0.95 },
  defence: { fen: '6k1/5ppp/8/8/8/8/5PPP/3r1BK1 b - - 1 30', me: 'w', on: 'f1', ghost: 'd3', aims: [['d1', 'f1']], tone: 'sky', span: 6, tilt: 3, dx: -0.2, dy: -0.9 },
  conversion: { fen: '3k4/8/2KP4/8/8/8/8/3R4 b - - 0 60', me: 'w', on: 'd6', tone: 'calm', span: 5.8, tilt: -3, dx: -0.4, dy: -1 },
  endgame_technique: { fen: '8/6k1/6p1/3pK2p/3P3P/6P1/8/8 b - - 1 45', me: 'w', on: 'e5', ghost: 'f4', tone: 'calm', span: 5.8, tilt: 3, dx: 0.5, dy: 0.1 },
  wrong_trade: { fen: 'rnbqk2r/ppp2ppp/3bpn2/3pB3/3P4/4PN2/PPP2PPP/RN1QKB1R b KQkq - 3 5', me: 'w', on: 'e5', tone: 'calm', span: 4.4, tilt: -4, dx: -0.4, dy: -0.4 },
  pawn_break: { fen: 'rnbqkbnr/pp3ppp/4p3/2ppP3/3P4/8/PPP2PPP/RNBQKBNR w KQkq - 0 4', me: 'b', on: 'c5', ghost: 'c7', tone: 'calm', span: 5.2, tilt: 4, dx: -0.6, dy: 0.8 },
  allowed_counterplay: { fen: 'r1bq1rk1/pp3ppp/3p4/2p1p3/2PnP3/2NB4/PP3PPP/R1BQ1RK1 w - - 0 12', me: 'w', on: 'd4', tone: 'calm', span: 4.6, tilt: -3 },
  passive_piece: { fen: 'r1bq1rk1/pp3ppp/2nbpn2/2pp4/3P1P2/2PBPN2/PP1N2PP/R1BQK2R w KQ - 3 8', me: 'w', on: 'c1', tone: 'calm', span: 4.6, tilt: 4, dy: -0.4 },
};

/** The board at the lesson's first question. The middle is the last move, or what the lesson is about: never the answer. */
export const GAME_ART: Record<GameLessonId, Scene> = {
  opera: { fen: 'rn1qkb1r/ppp2ppp/5n2/4p3/2B1P3/5Q2/PPP2PPP/RNB1K2R w KQkq - 2 7', me: 'w', on: 'e8', tone: 'sky', span: 4.4, tilt: -4, dy: 0.4 },
  'lasker-thomas': { fen: 'rnbqk2r/pppp2pp/4pb2/5p2/3P4/2N2N2/PPP1PPPP/R2QKB1R w KQkq - 0 6', me: 'w', on: 'f6', ghost: 'e7', tone: 'sky', span: 4.6, tilt: 4 },
  immortal: { fen: 'rnb1kb1r/p2p1ppp/5n2/1p3Nq1/4PpP1/3P4/PPP4P/RNBQ1KR1 w kq - 0 12', me: 'w', on: 'f5', tone: 'sky', span: 4.6, tilt: -4 },
  evergreen: { fen: 'r1b1k1nr/pppp1ppp/2n2q2/b7/2B1P3/1QPp1N2/P4PPP/RNB2RK1 w kq - 2 9', me: 'w', on: 'f6', ghost: 'd8', tone: 'sky', span: 5, tilt: 3, dx: -0.4, dy: -0.9 },
  'lasker-bauer': { fen: 'r4rk1/1b2bppp/ppq1pn2/2ppB3/5P2/1P1BP1N1/P1PPQ1PP/R4RK1 w - - 0 14', me: 'w', on: 'd3', tone: 'sky', span: 4.8, tilt: -3, dx: 0.4, dy: -0.9 },
  'levitsky-marshall': { fen: '4r1k1/pp4pp/2n1pr2/3R4/8/2q4B/P1P1QPPP/5RK1 b - - 0 19', me: 'b', on: 'c3', tone: 'sky', span: 5, tilt: 4, dx: -0.4, dy: 0.7 },
  'rotlewi-rubinstein': { fen: '2rr2k1/1bb1qppp/p3pn2/1p2P3/1P3P2/P1NB4/1B2Q1PP/R4RK1 b - - 0 19', me: 'b', on: 'e5', ghost: 'e4', tone: 'sky', span: 4.8, tilt: -4, dy: 0.4 },
  century: { fen: 'r2q1rk1/pp2ppbp/1np2np1/2Q3B1/3PP1b1/2N2N2/PP3PPP/3RKB1R b K - 6 11', me: 'b', on: 'g5', ghost: 'f4', tone: 'sky', span: 4.6, tilt: 3 },
};
