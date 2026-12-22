import { TAGS, type Tag } from '@/lib/analysis/tags';
import { LEVELS, type Level } from '@/lib/settings';

export type TipArea = 'home' | 'import' | 'games' | 'review' | 'puzzles' | 'memory' | 'play' | 'blindfold' | 'profile' | 'masters' | 'plan';
const AREAS: TipArea[] = ['home', 'import', 'games', 'review', 'puzzles', 'memory', 'play', 'blindfold', 'profile', 'masters', 'plan'];
const PER_LIST = 4; // keys coach.<area>.<level>.0 to .3 in messages/<locale>/coach.json

/** Message keys, coach.<area>.<level>.<n>. */
export const TIPS = Object.fromEntries(AREAS.map((a) => [a, Object.fromEntries(LEVELS.map((l) =>
  [l, Array.from({ length: PER_LIST }, (_, n) => `coach.${a}.${l}.${n}`)]))])) as Record<TipArea, Record<Level, string[]>>;

/** One "how to stop doing this" line per mistake tag, the same at every level. */
export const TAG_TIP = Object.fromEntries(TAGS.map((t) => [t, `coach.tag.${t}`])) as Record<Tag, string>;

/** The day number pickTip and pickJoke take. Client-only: read it after prefs load, never during a prerender. */
export const today = () => Math.floor(Date.now() / 86_400_000);

/** Today's tip, stepped `step` times; `day` is Math.floor(Date.now() / 86_400_000), so it's stable for the day. */
export function pickTip(area: TipArea, level: Level, day: number, step = 0): string {
  const list = TIPS[area][level];
  return list[(((day + step) % list.length) + list.length) % list.length];
}
