import { TAG_DRILL, TAG_THEMES, TAGS, type Tag } from '@/lib/analysis/tags';
import { rankedLeaks } from '@/lib/skills';
import type { OpportunityRow } from '@/lib/types';

// ruling 10: the top 3 leaks (a chance in >= 10 games, >= 1 recent miss), as the profile ranks them (lib/skills.ts rankedLeaks):
// on the selection half of the games, so the other half can judge them fairly (lib/rates.ts measured), and never a
// provisional pattern (lib/rates.ts PROVISIONAL). Tags with no drill source (puzzle theme or a drill of its own) can't be targeted. `themes`: the puzzles targeted
// mode plays; a tag with its own drill adds none, so the last of the three gives way to the worst leak with puzzles when none has any.
// `season`: a running season's patterns, first; `fixed`: those the ledger calls fixed, left out (lib/skillRecord.ts loadTargets).
export function targetThemes(rows: OpportunityRow[], { season = [], fixed = [] }: { season?: Tag[]; fixed?: Tag[] } = {}): { tags: Tag[]; themes: string[] } {
  const all = [...new Set([...season, ...rankedLeaks(rows)])].filter((t) => trainHref(t) && !fixed.includes(t));
  const tags = all.slice(0, 3), puzzles = all.find((t) => TAG_THEMES[t].length);
  if (puzzles && !tags.some((t) => TAG_THEMES[t].length)) tags[2] = puzzles;
  return { tags, themes: [...new Set(tags.flatMap((t) => TAG_THEMES[t]))] };
}

/** The training is only near the pattern, not on it: puzzles where you parry a tactic, or exercises that mix all four
 *  positional patterns. The profile says so beside the button. */
export const looseDrill = (tag: Tag): 'puzzles.theme.defensiveMove' | 'puzzles.positional.title' | undefined =>
  tag === 'allowed_tactic' ? 'puzzles.theme.defensiveMove' : TAG_DRILL[tag] === 'positional' ? 'puzzles.positional.title' : undefined;

/** Where a pattern is trained: its own drill, else theme puzzles on its first theme; undefined when it has neither.
 *  `for` names the pattern to the page, which says above the board why you are there and starts theme puzzles with your
 *  own positions of it (components/puzzle/ForLine.tsx, lib/puzzles/ownFirst.ts). */
export function trainHref(tag: Tag): string | undefined {
  const drill = TAG_DRILL[tag], theme = TAG_THEMES[tag][0];
  return drill ? `/puzzles/${drill}?for=${tag}` : theme && `/puzzles/theme?theme=${theme}&for=${tag}`;
}

/** The pattern an address asks for (?for=); undefined for anything that is not one. */
export const forTag = (raw: string | null): Tag | undefined => TAGS.find((x) => x === raw);
