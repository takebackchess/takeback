import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import type { Analysis } from '@/lib/engine/uci';
import { updateSnapshot, weekStart } from '@/lib/profile';
import type { GameRow, MistakeRow, MoveRow } from '@/lib/types';
import { gameInsights } from './insights';
import { TAGGED_STRONG, TAGS_VERSION, taggedFor } from './tags';

/** A stored SAN line as UCI moves from `fen`; stops at the first move that doesn't parse. */
function sanToUci(fen: string, san: string[] = []): string[] {
  const out: string[] = [];
  try {
    const c = new Chess(fen);
    for (const s of san) {
      const m = c.move(s);
      out.push(m.from + m.to + (m.promotion ?? ''));
    }
  } catch { /* a bad position or move: keep what parsed */ }
  return out;
}

/** The engine result for the position before each move: the eval cache, else rebuilt from the stored move rows
 *  (best move, its line, and the score after the previous move, which is the score of this position). */
async function linesFor(moves: MoveRow[]): Promise<(Analysis | undefined)[]> {
  const cached = await db.evals.bulkGet(moves.map((m) => m.fen));
  return moves.map((m, i) => {
    const c = cached[i];
    if (c) return { bestUci: c.bestUci, score: c.score, pv: c.pv };
    if (!m.bestUci) return undefined;
    const pv = sanToUci(m.fen, m.bestLine);
    return { bestUci: m.bestUci, score: moves[i - 1]?.score, pv: pv.length ? pv : [m.bestUci] } as Analysis;
  });
}

/** These mistakes with the labels of today's tag set, also where retagGames has not come to their game yet: a game takes
 *  it a quarter of a second, a single move a few milliseconds. Nothing is stored. */
export async function relabel(rows: MistakeRow[]): Promise<MistakeRow[]> {
  const games = await db.games.bulkGet(rows.map((r) => r.gameId));
  return Promise.all(rows.map(async (r, i) => {
    const g = games[i];
    if (!g || (g.tagsVersion ?? 1) >= TAGS_VERSION) return r;
    // from your move before it (its clock) to the reply after it
    const near = await db.moves.where('[gameId+ply]').between([r.gameId, r.ply - 2], [r.gameId, r.ply + 1], true, true).sortBy('ply');
    if (near.some((m) => m.cls === undefined || m.winBefore === undefined || m.winAfter === undefined)) return r;
    return { ...r, tags: gameInsights(g, near, await linesFor(near), TAGGED_STRONG).mistakes.find((m) => m.id === r.id)?.tags ?? r.tags };
  }));
}

/** What a re-tag changed: games re-tagged, and review cards it added or took away (mistake rows that would become
 *  cards: with a best move, not a time scramble, no card yet). */
export type Retag = { games: number; added: number; removed: number };
const NONE: Retag = { games: 0, added: 0, removed: 0 };
let running: Promise<Retag> = Promise.resolve(NONE);
/** Re-tagged games given the deep pass alone, newest first: at up to a minute each, about 50 minutes at most. */
export const RECHECK_RECENT = 50;
const SLICE_MS = 50;
const yieldToPage = () => new Promise<void>((r) =>
  (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => r(), { timeout: 200 }) : setTimeout(r, 0)));
const cardable = (m: MistakeRow) => !!m.bestUci && !m.tags.includes('time_trouble'); // as lib/srs.ts syncCards

/**
 * Re-tags analysed games whose stored error definition (GameRow.errorsFrom) differs from the one `level` uses, or
 * whose tag set (GameRow.tagsVersion) is older than TAGS_VERSION, from the stored analysis alone (no engine): new tags, misses and mistake rows, as if analysed at this level. So
 * switching level doesn't leave old games on the other definition, which would keep the profile on the mistake-level
 * rule (profile.ts oneDefinition). A mistake row that loses its error status but already has a review card stays,
 * so no card loses its position. Runs one at a time; returns what it changed.
 */
export function retagGames(level: string): Promise<Retag> {
  running = running.catch(() => NONE).then(() => retag(level));
  return running;
}

async function retag(level: string): Promise<Retag> {
  const errors = taggedFor(level);
  const want = errors.has('inaccuracy') ? 'inaccuracy' : 'mistake';
  const current = (g?: GameRow) => (g?.errorsFrom ?? 'mistake') === want && (g?.tagsVersion ?? 1) >= TAGS_VERSION;
  // newest first: the games the profile and plan read most are right soonest
  const games = (await db.games.where('analysis').equals('done').toArray()).filter((g) => !current(g)).sort((a, b) => b.date - a.date);
  const out = { ...NONE };
  let flagged = 0, slice = performance.now();
  for (const g of games) {
    // tagging blocks the page: hand it back between games once a slice passes SLICE_MS
    if (performance.now() - slice > SLICE_MS) { await yieldToPage(); slice = performance.now(); }
    const moves = await db.moves.where('gameId').equals(g.id).sortBy('ply');
    if (!moves.length || moves.some((m) => m.cls === undefined || m.winBefore === undefined || m.winAfter === undefined)) continue;
    const { mistakes, opportunities } = gameInsights(g, moves, await linesFor(moves), errors);
    const done = await db.transaction('rw', [db.games, db.mistakes, db.opportunities, db.cards, db.snapshots], async () => {
      const now = await db.games.get(g.id);
      if (now?.analysis !== 'done' || current(now)) return false; // re-analysed or re-tagged meanwhile
      const fresh = new Set(mistakes.map((m) => m.id));
      const before = await db.mistakes.where('gameId').equals(g.id).toArray();
      const had = new Set(before.map((m) => m.id));
      const old = before.filter((m) => !fresh.has(m.id));
      const carded = await db.cards.bulkGet(old.map((m) => m.id));
      const gained = mistakes.filter((m) => !had.has(m.id) && cardable(m));
      const hasCard = await db.cards.bulkGet(gained.map((m) => m.id));
      out.added += hasCard.filter((c) => !c).length;
      out.removed += old.filter((m, i) => !carded[i] && cardable(m)).length;
      await db.mistakes.where('gameId').equals(g.id).delete();
      await db.opportunities.where('gameId').equals(g.id).delete();
      await db.mistakes.bulkPut([...mistakes, ...old.filter((_, i) => carded[i])]);
      await db.opportunities.bulkPut(opportunities);
      // inaccuracies are what depth changes most: the newest RECHECK_RECENT games newly on that definition get the
      // deep pass alone (queue.ts); one that only gains new tags keeps its flag; back at the mistake level it goes
      const deep = want === 'inaccuracy' && (now.errorsFrom ?? 'mistake') !== want && flagged < RECHECK_RECENT;
      if (deep) flagged++;
      const keep = want === 'inaccuracy' && (now.errorsFrom ?? 'mistake') === want && now.recheck;
      await db.games.update(g.id, { errorsFrom: want, tagsVersion: TAGS_VERSION, recheck: deep || keep ? true : undefined });
      await updateSnapshot(weekStart(g.date));
      return true;
    });
    if (done) out.games++;
  }
  return out;
}
