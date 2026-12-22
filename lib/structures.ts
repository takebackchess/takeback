import { structures, type Kind, type Structure } from '@/lib/analysis/structure';
import { phaseOf } from '@/lib/analysis/motifs';
import { db } from '@/lib/db';
import type { GameRow, MoveRow } from '@/lib/types';

/** The pawn structures that shape a middlegame plan; the detector's imbalances (passed pawn, open file…) don't. */
export const PAWN_KINDS: readonly Kind[] = ['iqp', 'hanging', 'carlsbad', 'maroczy', 'french', 'kid', 'stonewall'];
/** A game's middlegame structure, kept on the game at analysis, with your mistakes and blunders in that game. */
export type GameStructure = { kind: Kind; who: Structure['who']; mistakes: number };

const FROM_PLY = 16;
const MIN_PLIES = 6; // a structure that lasts under three moves is a passing moment, not the game's

/** The structure present for the most plies from ply 16 to the endgame, from your side; null when none lasts. */
export function gameStructure(g: Pick<GameRow, 'userColor'>, moves: MoveRow[]): GameStructure | null {
  const me = g.userColor === 'white' ? 'w' : 'b';
  const plies = new Map<string, number>();
  for (const m of moves) {
    if (m.ply < FROM_PLY || phaseOf(m.fen) === 'endgame') continue;
    for (const s of structures(m.fen, me)) if (PAWN_KINDS.includes(s.kind)) plies.set(`${s.kind}.${s.who}`, (plies.get(`${s.kind}.${s.who}`) ?? 0) + 1);
  }
  const [key, n] = [...plies].reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0]);
  if (n < MIN_PLIES) return null;
  const [kind, who] = key.split('.') as [Kind, Structure['who']];
  const mistakes = moves.filter((m) => m.fen.split(' ')[1] === me && (m.cls === 'mistake' || m.cls === 'blunder')).length;
  return { kind, who, mistakes };
}

const BACKFILL = 150; // old games worked out per profile load, so a big library never freezes the page
let backfilling: Promise<void> | undefined; // one backfill at a time: the profile reloads while games are analysed

/** Works out the structure once for done games analysed before it was kept on the game (they mutate in place),
 *  BACKFILL at a time: the rest follow on later loads. */
export async function withStructures(games: GameRow[]): Promise<GameRow[]> {
  if (backfilling) await backfilling;
  const missing = games.filter((g) => g.structure === undefined).slice(0, BACKFILL);
  if (missing.length) {
    backfilling = (async () => {
      const byGame = new Map<string, MoveRow[]>();
      for (const m of await db.moves.where('gameId').anyOf(missing.map((g) => g.id)).toArray()) {
        const l = byGame.get(m.gameId);
        if (l) l.push(m); else byGame.set(m.gameId, [m]);
      }
      for (const g of missing) g.structure = gameStructure(g, (byGame.get(g.id) ?? []).sort((a, b) => a.ply - b.ply));
      await db.games.bulkUpdate(missing.map((g) => ({ key: g.id, changes: { structure: g.structure } })));
    })().finally(() => { backfilling = undefined; });
    await backfilling;
  }
  return games;
}

export type StructureRow = { kind: Kind; who: Structure['who']; games: number; score: number; accuracy?: number; mistakes: number };

const points = (g: GameRow) => (g.result === '1/2-1/2' ? 0.5 : g.result === (g.userColor === 'white' ? '1-0' : '0-1') ? 1 : 0);

/** One row per structure and side, most played first. `games` are the counted, analysed games, structure worked out. */
export function structureStats(games: GameRow[]): StructureRow[] {
  const groups = new Map<string, { kind: Kind; who: Structure['who']; games: number; pts: number; acc: number[]; mistakes: number }>();
  for (const g of games) {
    const s = g.structure;
    if (!s || g.result === '*') continue;
    const key = `${s.kind}.${s.who}`;
    const row = groups.get(key) ?? groups.set(key, { kind: s.kind, who: s.who, games: 0, pts: 0, acc: [], mistakes: 0 }).get(key)!;
    row.games++;
    row.pts += points(g);
    row.mistakes += s.mistakes;
    const a = g.accuracy?.[g.userColor];
    if (a !== undefined) row.acc.push(a);
  }
  return [...groups.values()]
    .map(({ pts, acc, mistakes, ...r }) => ({ ...r, score: pts / r.games, mistakes: mistakes / r.games, accuracy: acc.length ? acc.reduce((x, y) => x + y, 0) / acc.length : undefined }))
    .sort((a, b) => b.games - a.games || a.kind.localeCompare(b.kind) || String(a.who).localeCompare(String(b.who)));
}

export const WEAK_MIN_GAMES = 5;
/** The structure you score worst in, among those with enough games to say so. */
export const weakest = (rows: StructureRow[]) =>
  rows.filter((r) => r.games >= WEAK_MIN_GAMES).reduce<StructureRow | undefined>((a, r) => (!a || r.score < a.score ? r : a), undefined);
