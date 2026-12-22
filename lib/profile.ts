import { db } from '@/lib/db';
import type { EndgameType, Phase } from '@/lib/analysis/motifs';
import type { OpportunityRow } from '@/lib/types';
import { gameRates, type Rate } from '@/lib/rates';

export { byGame, computeRates, gameRates, type Rate } from '@/lib/rates';

const PHASES: Phase[] = ['opening', 'middlegame', 'endgame'];
const ENDGAMES: EndgameType[] = ['pawn', 'rook', 'minor', 'queen'];

/**
 * One error definition for a set of rows, so rates compare like with like. At the strong level inaccuracies are errors
 * too (tags.ts taggedFor), recorded per game as GameRow.errorsFrom; `strict` holds the games analysed that way. Their
 * inaccuracy misses count only when every row's game is strict; otherwise an inaccuracy is no error in any row (no
 * miss, not bad), the mistake-level definition all games share. stats.ts countedOpportunities applies it to the whole
 * counted set every reader starts from, so both sides of any before/after or week/week comparison share a definition.
 */
export function oneDefinition(rows: OpportunityRow[], strict: ReadonlySet<string>): OpportunityRow[] {
  if (rows.every((r) => strict.has(r.gameId))) return rows;
  return rows.map((r) => (r.bad && r.cls === 'inaccuracy' ? { ...r, bad: false, missed: [] } : r));
}

/** oneDefinition, after looking up the class of strict games' error rows saved before rows kept it. */
export async function likeForLike(rows: OpportunityRow[], strict: ReadonlySet<string>): Promise<OpportunityRow[]> {
  const old = rows.some((r) => !strict.has(r.gameId)) ? rows.filter((r) => r.bad && !r.cls && strict.has(r.gameId)) : [];
  if (old.length) {
    const moves = await db.moves.bulkGet(old.map((r) => [r.gameId, r.ply] as [string, number]));
    old.forEach((r, i) => { r.cls = moves[i]?.cls; });
  }
  return oneDefinition(rows, strict);
}

// ruling 8: describes the sample size, not the player. `games`: games with a chance (byGame), so one game can't
// make a pattern look certain
export function confidence(games: number): 'not enough data' | 'likely' | 'clear' {
  return games < 10 ? 'not enough data' : games < 30 ? 'likely' : 'clear';
}

const pad = (n: number) => String(n).padStart(2, '0');

export function weekStart(ms: number): string {
  const d = new Date(ms);
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));
  return `${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(m.getDate())}`;
}

export async function updateSnapshot(week: string): Promise<void> {
  const [y, m, d] = week.split('-').map(Number);
  const from = new Date(y, m - 1, d).getTime();
  const to = new Date(y, m - 1, d + 7).getTime(); // Date constructor handles DST
  const rows = await db.opportunities.where('date').between(from, to, true, false).toArray();
  if (!rows.length) await db.snapshots.delete(week);
  // per game, as every rate is; a week stored before that keeps its per-move counts until a game in it changes
  else await db.snapshots.put({ weekStart: week, rates: gameRates(rows) });
}

function group<K extends string>(keys: K[], rows: OpportunityRow[], key: (r: OpportunityRow) => K | undefined) {
  const out = Object.fromEntries(keys.map((k) => [k, { missed: 0, available: 0 }])) as Record<K, Rate>;
  for (const r of rows) {
    const k = key(r);
    if (k === undefined) continue;
    out[k].available++;
    if (r.bad) out[k].missed++;
  }
  return out;
}

export const phaseRates = (rows: OpportunityRow[]) => group(PHASES, rows, (r) => r.phase);
export const endgameRates = (rows: OpportunityRow[]) => group(ENDGAMES, rows, (r) => r.endgame);

export function avgSpentMs(rows: OpportunityRow[]): Record<Phase, number | undefined> {
  return Object.fromEntries(PHASES.map((p) => {
    const s = rows.filter((r) => r.phase === p && r.spentMs !== undefined).map((r) => r.spentMs!);
    return [p, s.length ? s.reduce((a, b) => a + b, 0) / s.length : undefined];
  })) as Record<Phase, number | undefined>;
}
