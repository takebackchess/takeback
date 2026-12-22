import { db } from '@/lib/db';
import { concreteSan, timeControlOf } from '@/lib/analysis/tags';
import { likeForLike } from '@/lib/profile';
import { getStatSpeeds, SPEEDS, statSpeed, type Speed } from '@/lib/settings';
import type { GameRow, OpportunityRow } from '@/lib/types';

/**
 * A game's speed: the site's, else the PGN TimeControl's on Lichess's cuts (base + 40 x increment); a FIDE-style
 * "40/5400+30:1800+30" (moves/seconds periods) is classical. Undefined: no usable clock ("-", "?", none).
 */
export function gameSpeed(g: Pick<GameRow, 'speed' | 'timeControl'> & { source?: string }): Speed | undefined {
  const s = statSpeed(g.speed);
  const tc = timeControlOf(g);
  if (s || !tc) return s;
  if (/^1\/\d+$/.test(tc)) return 'correspondence'; // one move per n seconds: a daily game
  if (/^\d+\/\d+/.test(tc)) return 'classical';
  const m = /^(\d+)(?:\+(\d+))?$/.exec(tc);
  if (!m) return undefined;
  // the PGN standard is seconds, but hand-made exports write "15+2" in minutes: no real game has a base under a minute with an increment
  const base = Number(m[1]) < 60 && m[2] !== undefined ? Number(m[1]) * 60 : Number(m[1]);
  const est = base + 40 * Number(m[2] ?? 0);
  return est < 179 ? 'bullet' : est < 479 ? 'blitz' : est < 1499 ? 'rapid' : 'classical';
}

/**
 * Whether a game counts in stats under the player's speed setting (Settings), where a game of unknown speed always
 * does; or under `only` (the profile's own filter, already within the setting), where it never does.
 */
export async function countsInStats(only?: Speed[]): Promise<(g: Pick<GameRow, 'speed' | 'timeControl'>) => boolean> {
  const speeds = only ?? await getStatSpeeds();
  if (!only && speeds.length === SPEEDS.length) return () => true;
  return (g) => { const s = gameSpeed(g); return s ? speeds.includes(s) : !only; };
}

/** Every opportunity except those from games of a speed left out of stats (see countsInStats), under one error
 *  definition (profile.ts oneDefinition). */
export async function countedOpportunities(only?: Speed[]): Promise<OpportunityRow[]> {
  const [opps, counts] = await Promise.all([db.opportunities.toArray(), countsInStats(only)]);
  const out = new Set<string>(), strict = new Set<string>();
  await db.games.each((g) => { if (!counts(g)) out.add(g.id); else if (g.errorsFrom === 'inaccuracy') strict.add(g.id); });
  return retag(await likeForLike(out.size ? opps.filter((o) => !out.has(o.gameId)) : opps, strict));
}

/**
 * Tags are stored at analysis. An opening error saved before it had to be the miss no tactic explains is judged
 * again here, from the move's stored engine line, so old games need no re-analysis. Mistake rows (the game review,
 * cards) keep their stored tags until the game is analysed again.
 */
export async function retag(opps: OpportunityRow[]): Promise<OpportunityRow[]> {
  const stale = opps.filter((o) => o.missed.includes('opening_error'));
  if (!stale.length) return opps;
  const moves = await db.moves.bulkGet(stale.map((o) => [o.gameId, o.ply]));
  const wrong = new Set(moves.flatMap((m) => (m?.bestLine && m.uci !== m.bestUci && concreteSan(m.fen, m.bestLine) ? [`${m.gameId}:${m.ply}`] : [])));
  return wrong.size ? opps.map((o) => (wrong.has(`${o.gameId}:${o.ply}`) ? { ...o, missed: o.missed.filter((t) => t !== 'opening_error') } : o)) : opps;
}
