import type { Score, MoveClass } from '@/lib/analysis/classify';
import type { Phase, EndgameType } from '@/lib/analysis/motifs';
import type { Tag } from '@/lib/analysis/tags';
export type { Score, MoveClass };

export type GameSource = 'lichess' | 'chesscom' | 'pgn';
export type LichessEval = { eval?: number; mate?: number; best?: string; variation?: string };
export interface GameRow { id: string; source: GameSource; url?: string; white: string; black: string;
  userColor: 'white' | 'black'; result: '1-0' | '0-1' | '1/2-1/2' | '*'; timeControl?: string; speed?: string;
  date: number; undated?: true /* the PGN had no full date: `date` is its year or month, else its import time */; pgn: string; importedAt: number; analysis: 'pending' | 'done' | 'error'; error?: string;
  lichessAnalysis?: LichessEval[]; accuracy?: { white: number; black: number; v?: number /* how it was counted: ACCURACY_V */ };
  /** Your own rating in this game, as the site or the PGN gave it (not indexed); sets the level after the first import. */
  rating?: number;
  /** Critical moments found at analysis (lib/puzzles/critical.ts); null = analysed before the engine searched two lines. */
  critical?: import('@/lib/puzzles/critical').Critical[] | null;
  /** This game's think-time totals (lib/clock.ts), saved at analysis; null = no clock (daily, or none recorded). */
  clock?: import('@/lib/clock').ClockSplit | null;
  /** The middlegame pawn structure (lib/structures.ts), saved at analysis; null = none lasted. */
  structure?: import('@/lib/structures').GameStructure | null;
  /** The smallest class tagged as an error when analysed (the level then, tags.ts taggedFor); absent = 'mistake'. */
  errorsFrom?: 'inaccuracy' | 'mistake';
  /** Re-tagged to the inaccuracy definition and waiting for the deep pass alone (queue.ts), not indexed. */
  recheck?: true;
  /** The tag set it was tagged with (tags.ts TAGS_VERSION, not indexed); absent = 1, before the positional tags. */
  tagsVersion?: number;
  /** The PGN's Event and Round (a site's tournament name), not indexed; absent when none was given, and on older games. */
  event?: string; round?: string }
export interface MoveRow { gameId: string; ply: number; fen: string /* before the move */; san: string; uci: string;
  clockMs?: number; score?: Score /* white POV, after the move */; bestUci?: string; bestLine?: string[] /* SAN, ≤ 5 */;
  winBefore?: number; winAfter?: number /* mover POV */; cls?: MoveClass;
  gap?: number /* mover's win % of the best move minus the second best: large = one move clearly best */;
  depth?: number /* engine depth behind the verdict (the shallower of its two positions); absent: scored from the PGN or Lichess, or analysed before depths were kept */ }
export interface EvalRow { fen: string; depth: number; bestUci: string | null; score: Score; pv: string[];
  second?: Score | null /* MultiPV 2; null = searched with two lines but only one move; absent = older one-line search */;
  bestAtSecond?: Score /* a time-capped search stopped before `second` reached `depth`: the best line at second's depth (uci.ts Analysis) */ }
export interface MistakeRow { id: string /* `${gameId}:${ply}` */; gameId: string; ply: number; fen: string;
  playedUci: string; bestUci?: string; tags: Tag[]; winDrop: number; phase: Phase; cls: MoveClass }
export type StoredCard = Omit<import('ts-fsrs').Card, 'due' | 'last_review'> & { due: number; last_review?: number };
export interface CardRow { id: string /* = mistake id */; mistakeId: string; due: number; fsrs: StoredCard;
  introducedAt?: number /* first review; drives the daily new-card cap */ }
export interface AttemptRow { id?: number; puzzleId: string; mode: 'targeted' | 'rated' | 'theme' | 'mistakes' | 'critical' | 'repertoire' | 'judge' | 'clock' | 'threat' | 'compare' | 'positional' | 'defence' | 'deep' | 'missed' /* a Lichess puzzle missed before, back for review (lib/puzzles/missed.ts); never rated */;
  solved: boolean; timeMs: number; ratingBefore?: number; ratingAfter?: number; at: number;
  judged?: number; truth?: number /* judge mode: bucket indexes (lib/puzzles/judge.ts), the player's and the engine's (truthFor: within engine noise of a line, the player's) */;
  signs?: true /* judge mode: on the seven eval signs (W17); absent: the five win % buckets before, left out of calibration */;
  puzzleRating?: number; themes?: string[] /* the puzzle's own, for theme ratings; absent on older attempts and on mistakes */;
  calc?: true /* solved in calculation mode: the board stayed on the start position */;
  sure?: true /* you said you were sure before answering (app/[locale]/due); absent: not said */;
  budgetMs?: number /* clock mode before finding 418: the time this move had; no longer written */;
  depth?: number; of?: number /* your moves found before the first error, of your moves in the line; absent on older attempts */;
  cands?: number /* candidates listed first (lib/puzzles/candidates.ts) */; bestListed?: boolean /* absent when the engine could not say */;
  missedKinds?: string[] /* one Kind per kind of each good engine move left off the list */;
  credit?: number /* positional mode: 0..1 by centipawns lost (lib/puzzles/positional.ts); defence: 1 held, 0.5 nearly, 0 collapsed (lib/puzzles/defence.ts) */; lossCp?: number;
  points?: number; maxPoints?: number /* deep mode: points scored of the exercise's worth (lib/puzzles/deep.ts) */;
  tag?: Tag /* positional mode: the positional tag its position's error carried, the only one the attempt trains (lib/skills.ts trainingStarts); absent: general practice */ }
export interface OpportunityRow { gameId: string; ply: number; date: number /* game date */; undated?: true /* the PGN had no full date: `date` is its year or month, else its import time */; phase: Phase;
  endgame?: EndgameType; spentMs?: number; bad: boolean /* an error class at analysis (tags.ts taggedFor) */; available: Tag[]; missed: Tag[];
  cls?: MoveClass /* the move's class; absent on rows saved before it was kept (profile.ts oneDefinition) */ }
export interface SnapshotRow { weekStart: string /* YYYY-MM-DD */; rates: Partial<Record<Tag, { missed: number; available: number }>> }

export interface MemoryRunRow { id?: number; pieces: number; seconds: number; source: 'real' | 'random' | 'own'; accuracy: number; at: number }

// level: a stage's stored id (lib/blindfold/stages.ts), not its place on the path
export interface BlindfoldRunRow { id?: number; level: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9; result: 'pass' | 'fail' | 'win' | 'draw' | 'loss'; score?: number; peeks: number; at: number }
export interface PuzzleRunRow { id?: number; mode: 'streak' | 'storm' | 'race'; score: number; misses: number; combo: number; solves: number[]; at: number; durationMs: number }

export interface ExplorerMove { uci: string; san: string; games: number; white: number; draws: number; black: number }
export interface ExplorerResult {
  fen: string;
  total: number;
  moves: ExplorerMove[];
  topGames: { id: string; white: string; black: string; year: number; winner: 'white' | 'black' | null }[];
}
export interface ExplorerRow { fen: string; data: ExplorerResult; at: number }
export interface MasterGuessRow { id?: number; gameId: string; score: number; max: number; at: number }
/** A game checked for its opening gap (lib/masters/gapRunner.ts). `gap`: where you left master theory; null: you didn't;
 * 'opponent': your opponent left first; 'setup': the game started from a set-up position. `sans`: the moves up to the gap. */
export interface GapRow { gameId: string; userColor: 'w' | 'b'; gap: import('@/lib/masters/gaps').Gap | null | 'opponent' | 'setup'; sans: string[] }

/** A line of your own in a game review: UCI moves played from the game position after ply `from`. */
export interface LineRow { id: string; gameId: string; from: number; moves: string[]; created: number }
