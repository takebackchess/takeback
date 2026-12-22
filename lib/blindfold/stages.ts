import type { BlindfoldRunRow } from '@/lib/types';

// The path, in order. `id` is what a run is stored under: 1-5 are the ids of the first five levels, so runs saved
// before the course keep counting (level 1 was square colours and geometry, now the board stage).
export const STAGES = [
  { id: 1, slug: 'board', group: 'board', href: '/blindfold/board' },
  { id: 6, slug: 'lines', group: 'board', href: '/blindfold/lines' },
  { id: 7, slug: 'knight', group: 'board', href: '/blindfold/knight' },
  { id: 8, slug: 'pieces', group: 'position', href: '/blindfold/pieces' },
  { id: 2, slug: 'moves', group: 'position', href: '/blindfold/moves' },
  { id: 9, slug: 'mate', group: 'position', href: '/blindfold/mate' },
  { id: 3, slug: 'puzzles', group: 'play', href: '/blindfold/puzzles' },
  { id: 4, slug: 'endings', group: 'play', href: '/blindfold/play?level=4' },
  { id: 5, slug: 'games', group: 'play', href: '/blindfold/play?level=5' },
] as const satisfies readonly { id: BlindfoldRunRow['level']; slug: string; group: string; href: string }[];

export type Stage = (typeof STAGES)[number];
export type StageSlug = Stage['slug'];
export type DrillSlug = Exclude<StageSlug, 'puzzles' | 'endings' | 'games'>;

export const stageNumber = (slug: StageSlug) => STAGES.findIndex((s) => s.slug === slug) + 1;

type Run = Pick<BlindfoldRunRow, 'level' | 'result' | 'at'>;

/** Where you are: the stage of your last run, or the next one not passed yet once you passed it. */
export function currentStage(runs: Run[]): Stage {
  if (!runs.length) return STAGES[0];
  const last = runs.reduce((a, b) => (b.at >= a.at ? b : a));
  const at = STAGES.findIndex((s) => s.id === last.level);
  if (last.result !== 'pass') return STAGES[at];
  const passed = new Set(runs.filter((r) => r.result === 'pass').map((r) => r.level));
  return STAGES.slice(at + 1).find((s) => !passed.has(s.id)) ?? STAGES[STAGES.length - 1];
}
