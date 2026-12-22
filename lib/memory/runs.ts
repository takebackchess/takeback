import { db } from '@/lib/db';
import type { MemoryRunRow } from '@/lib/types';
import type { Setting } from './score';

export const DEFAULTS: Setting = { pieces: 8, seconds: 10, source: 'real' };
const SECONDS = [0, 3, 5, 10, 30];
const SOURCES = ['real', 'random', 'own'];

export async function recordRun(r: Omit<MemoryRunRow, 'id'>): Promise<{ first: boolean; newBest: boolean; best: number }> {
  return db.transaction('rw', db.memoryRuns, async () => {
    const old = await bestFor({ pieces: r.pieces, seconds: r.seconds as Setting['seconds'], source: r.source });
    await db.memoryRuns.add(r);
    return { first: old === undefined, newBest: old !== undefined && r.accuracy > old, best: Math.max(old ?? 0, r.accuracy) };
  });
}

export async function bestFor(s: Setting): Promise<number | undefined> {
  const rows = await db.memoryRuns.where('[source+pieces+seconds]').equals([s.source, s.pieces, s.seconds]).toArray();
  return rows.length ? Math.max(...rows.map((x) => x.accuracy)) : undefined;
}

async function lastTen(source: MemoryRunRow['source'], pieces: number) {
  const rows = await db.memoryRuns.where('[source+pieces]').equals([source, pieces]).reverse().sortBy('at');
  const last = rows.slice(0, 10);
  return { avg: last.length >= 3 ? Math.round(last.reduce((a, x) => a + x.accuracy, 0) / last.length) : undefined, n: last.length };
}

export async function realVsRandom(pieces: number) {
  return { real: await lastTen('real', pieces), random: await lastTen('random', pieces) };
}

export async function loadSettings(): Promise<Setting> {
  const v = ((await db.settings.get('memorySettings'))?.value ?? {}) as Record<string, unknown>;
  return {
    pieces: Number.isInteger(v.pieces) && (v.pieces as number) >= 2 && (v.pieces as number) <= 32 ? (v.pieces as number) : DEFAULTS.pieces,
    seconds: SECONDS.includes(v.seconds as number) ? (v.seconds as Setting['seconds']) : DEFAULTS.seconds,
    source: SOURCES.includes(v.source as string) ? (v.source as Setting['source']) : DEFAULTS.source,
  };
}

// Merges into the stored record so the setting and the "Adjust automatically" flag don't overwrite each other.
const patch = (p: object) => db.transaction('rw', db.settings, async () => {
  const v = (await db.settings.get('memorySettings'))?.value;
  await db.settings.put({ key: 'memorySettings', value: { ...(v && typeof v === 'object' ? v : {}), ...p } });
});
export const saveSettings = ({ pieces, seconds, source }: Setting) => patch({ pieces, seconds, source });
export const loadAdaptive = async () => ((await db.settings.get('memorySettings'))?.value as { adaptive?: unknown } | undefined)?.adaptive !== false;
export const saveAdaptive = (adaptive: boolean) => patch({ adaptive });
