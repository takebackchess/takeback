import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import type { Locale } from '@/lib/i18n/config';
import type { Classic } from './guess';

// Game lessons: the classics, walked through one step at a time with moves to find on the way. What happens on the
// board is one file a game (public/masters/lessons/<id>.json), the words one file a game and language beside it
// (<id>.<locale>.json, the same steps in the same order), so a lesson loads only its own language.
// scripts/check-classics.mjs replays every move and line, those quoted in the words too.

/** In teaching order. */
export const GAME_LESSONS = ['opera', 'lasker-thomas', 'immortal', 'evergreen', 'lasker-bauer', 'levitsky-marshall', 'rotlewi-rubinstein', 'century'] as const;
export type GameLessonId = (typeof GAME_LESSONS)[number];
export const isGameLesson = (id: string): id is GameLessonId => (GAME_LESSONS as readonly string[]).includes(id);
export const LEVEL: Record<GameLessonId, 'easy' | 'medium' | 'hard'> = {
  opera: 'easy', 'lasker-thomas': 'easy', immortal: 'medium', evergreen: 'medium', 'lasker-bauer': 'medium',
  'levitsky-marshall': 'hard', 'rotlewi-rubinstein': 'hard', century: 'hard',
};

export const CHAPTERS = ['opening', 'build', 'combination', 'finish'] as const;
export type Chapter = (typeof CHAPTERS)[number];

/** A line off the game, or a stretch of it: `moves` after the first `at` moves of the game. */
export type SideLine = { at: number; moves: string[] };
export type LessonStep = {
  ch: Chapter;
  /** The step covers the game up to this ply, from where the last one stopped. */
  to: number;
  /** Drawn at the end of the step: "e2e4" an arrow, "f7" a ringed square. */
  marks?: string[];
  lines?: SideLine[];
  /** Your move: ply `to` is the move to find. `hint`: squares to ring. `tries`: other moves with an answer of their own,
   *  and the line that shows why (`good`: as strong, only not the game's). */
  task?: { hint: string[]; tries: { move: string; line: string[]; good?: true }[] };
};
export type TaskText = { ask: string; hint: string; right: string; tries: string[] };
export type LessonWords = { steps: (string | TaskText)[]; takeaways: string[]; notes: Record<string, string> /* 1-based ply → a note in "Guess the master's move" */ };
export type GameLesson = { game: Classic; steps: LessonStep[]; words: LessonWords };

const json = async <V>(path: string): Promise<V> => {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json() as Promise<V>;
};
export const loadWords = (id: string, locale: Locale) => json<LessonWords>(`/masters/lessons/${id}.${locale}.json`);
export const loadSteps = (id: GameLessonId) => json<{ steps: LessonStep[] }>(`/masters/lessons/${id}.json`).then((s) => s.steps);

/** The board after each move: the position after the first `at` game moves, then one frame a move of `line`. */
export type Frame = { fen: string; last?: [string, string]; san?: string };
export function frames(game: string[], at: number, line: string[]): Frame[] {
  const c = new Chess();
  let last: Frame['last'];
  for (const san of game.slice(0, at)) { const m = c.move(san); last = [m.from, m.to]; }
  return [{ fen: c.fen(), last }, ...line.map((san): Frame => { const m = c.move(san); return { fen: c.fen(), last: [m.from, m.to], san: m.san }; })];
}

/** "7. Qb3", "7... Qe7", then bare moves for the rest: a line as it is printed, `at` moves into the game. */
export const numbered = (at: number, moves: string[]) =>
  moves.map((san, i) => { const ply = at + i; return ply % 2 ? (i ? san : `${(ply + 1) / 2}... ${san}`) : `${ply / 2 + 1}. ${san}`; });

export const marksOf = (marks: string[] = []) => marks.map((m) => ({ from: m.slice(0, 2), to: m.slice(-2) }));

/** How a move was found: at the first try, after a wrong try or a hint, or shown. */
export type Found = 'first' | 'helped' | 'shown';
/** `at`: 0 the opening page, 1 to n the steps, n + 1 the end; `total`: n, for the list. */
export type Progress = { at: number; total?: number; done?: boolean; found: Record<number, Found> };
export const NEW: Progress = { at: 0, found: {} };

const key = (id: string) => `gameLesson:${id}`;
// a setting, so it goes to your other devices and into backups
export const saveProgress = (id: GameLessonId, p: Progress) => db.settings.put({ key: key(id), value: p }).then(() => undefined);
export async function loadProgress(id: GameLessonId): Promise<Progress | undefined> {
  const p = (await db.settings.get(key(id)))?.value as Partial<Progress> | undefined;
  return p && typeof p.at === 'number' && p.found && typeof p.found === 'object' ? { at: p.at, total: p.total, done: p.done === true, found: p.found } : undefined;
}
