// The profile's "Your blind spots": each pattern's own games, and whether the misses get rarer.
import type { Tag } from '@/lib/analysis/tags';
import { wilson, type Rate } from '@/lib/rates';
import { zDrop } from '@/lib/skills';
import type { OpportunityRow } from '@/lib/types';

export type SpotGame = { id: string; ply: number /* the first miss, else the first chance */; date: number; undated?: true; missed: boolean };

/** The games in which a chance came up, oldest first (undated ones before the rest): `chance` says whether a row is
 *  one, `miss` whether it was missed. */
export function spotGames(opps: OpportunityRow[], chance: (o: OpportunityRow) => boolean, miss: (o: OpportunityRow) => boolean): SpotGame[] {
  const out = new Map<string, SpotGame>();
  for (const o of opps) {
    if (!chance(o)) continue;
    const missed = miss(o), g = out.get(o.gameId);
    if (!g) out.set(o.gameId, { id: o.gameId, ply: o.ply, date: o.date, ...(o.undated ? { undated: true as const } : {}), missed });
    else if (missed ? !g.missed || o.ply < g.ply : !g.missed && o.ply < g.ply) Object.assign(g, { ply: o.ply, missed });
  }
  return [...out.values()].sort((a, b) => Number(!a.undated) - Number(!b.undated) || a.date - b.date);
}
export const tagGames = (opps: OpportunityRow[], tag: Tag) => spotGames(opps, (o) => o.available.includes(tag), (o) => o.missed.includes(tag));

export const LATELY = 10, EARLIER = 30; // the newest games, against up to this many before them
const Z_95 = 1.645; // stricter than the ledger's one look: this is read again after every game

export type Lately = { v: 'few' } | { v: 'rarer' | 'more' | 'same'; now: Rate; before: Rate };
/** Then against now, for a pattern not trained on purpose (a trained one has the ledger's verdict): the newest LATELY
 *  games against the EARLIER before them, and a change only when a one-sided test puts it at 95%. Undated games can't
 *  say when they were played, so they are left out. */
export function lately(games: SpotGame[]): Lately {
  const dated = games.filter((g) => !g.undated);
  const rate = (xs: SpotGame[]): Rate => ({ missed: xs.filter((g) => g.missed).length, available: xs.length });
  const now = rate(dated.slice(-LATELY)), before = rate(dated.slice(0, -LATELY).slice(-EARLIER));
  if (now.available < LATELY || before.available < LATELY) return { v: 'few' };
  const z = zDrop(before, now);
  return { v: z >= Z_95 ? 'rarer' : z <= -Z_95 ? 'more' : 'same', now, before };
}

/** Worst first with small samples held back: by the low end of the rate's 80% range; no chance at all comes last. */
export const worth = (r: Rate) => (r.available ? wilson(r)[0] : -1);

const WRONG: ReadonlySet<Tag> = new Set<Tag>(['back_rank', 'endgame_technique', 'conversion', 'defence', 'time_trouble', 'pawn_break']);
/** The word for a pattern's bad games (profile.verb.*): a chance is missed, a situation goes wrong, a mistake happens.
 *  "Allowed a tactic: missed in 23 games" would say the opposite of what the name does. */
export const verbOf = (tag: Tag): 'missed' | 'wrong' | 'happened' => (tag.includes('missed') ? 'missed' : WRONG.has(tag) ? 'wrong' : 'happened');
