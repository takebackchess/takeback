import { db } from '@/lib/db';
import { saveResult } from '@/lib/saving';
import type { PuzzleRunRow } from '@/lib/types';
import { pickGhost } from './ghost';

export const saveRun = (r: Omit<PuzzleRunRow, 'id'>) => saveResult(db.puzzleRuns.add(r));

export const bestRun = async (mode: PuzzleRunRow['mode']) =>
  (await db.puzzleRuns.where('mode').equals(mode).toArray()).sort((a, b) => b.score - a.score || a.at - b.at)[0];

export const ghostRun = async () => pickGhost(await db.puzzleRuns.where('mode').anyOf('storm', 'race').toArray());
