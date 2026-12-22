import { db } from '@/lib/db';
import type { BlindfoldRunRow } from '@/lib/types';

export const recordBlindfold = (r: BlindfoldRunRow) => db.blindfoldRuns.add(r);

export async function levelStats(level: BlindfoldRunRow['level']): Promise<{ runs: number; passes: number }> {
  const rows = await db.blindfoldRuns.where('level').equals(level).toArray();
  return { runs: rows.length, passes: rows.filter((r) => r.result === 'pass').length };
}
