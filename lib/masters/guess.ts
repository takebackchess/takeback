import { db } from '@/lib/db';
import type { MasterGuessRow } from '@/lib/types';
import type { Score } from '@/lib/analysis/classify';

/** Score as centipawns, mates clamped to ±1000 (ruling 6). Same point of view as the input. */
export function clampMate(score: Score): number {
  if (score.mate !== undefined) return score.mate >= 0 ? 1000 : -1000;
  return Math.max(-1000, Math.min(1000, score.cp ?? 0));
}

/** An engine's clamped cp, searching once more on an empty score; still empty is an error, never 0 cp. */
export async function engineCp(analyse: () => Promise<{ score: Score }>): Promise<number> {
  const empty = (s: Score) => s.cp === undefined && s.mate === undefined;
  let { score } = await analyse();
  if (empty(score)) ({ score } = await analyse());
  if (empty(score)) throw new Error('engine returned no evaluation');
  return clampMate(score);
}

/** 0–10 points for your move vs the master's, both evals from your side in clamped cp. */
export function points(evalYours: number, evalMaster: number): number {
  const cpLoss = Math.max(0, evalMaster - evalYours);
  return Math.max(0, 10 - Math.ceil(cpLoss / 25));
}

export async function recordGuess(gameId: string, score: number, max: number): Promise<void> {
  await db.masterGuesses.add({ gameId, score, max, at: Date.now() });
}

/** Your best attempt at a game by share of the points, if any. */
export async function bestGuess(gameId: string): Promise<MasterGuessRow | undefined> {
  const rows = (await db.masterGuesses.where('gameId').equals(gameId).toArray()).filter((r) => r.max > 0);
  return rows.reduce<MasterGuessRow | undefined>((b, r) => (!b || r.score / r.max > b.score / b.max ? r : b), undefined);
}

export interface Classic {
  id: string; white: string; black: string; event: string; year: number;
  kind?: 'consultation' | 'casual'; // shown after the event as a translated word
  result: '1-0' | '0-1' | '1/2-1/2'; moves: string[] /* SAN */;
}

export const loadClassics = async (): Promise<Classic[]> => {
  const res = await fetch('/masters/classics.json');
  if (!res.ok) throw new Error(`classics.json: ${res.status}`);
  return ((await res.json()) as { games: Classic[] }).games;
};

/** You play the winner, or White in a draw (ruling 6). */
export const guessSide = (g: Classic): 'w' | 'b' => (g.result === '0-1' ? 'b' : 'w');
