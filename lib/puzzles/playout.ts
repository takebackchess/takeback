// "Play it out": positions from your games where you let an edge slip (or failed to hold), replayed against Stockfish.
import { heldBack } from '@/lib/review/self';
import { db } from '@/lib/db';
import { dayKey } from '@/lib/plan/day';
import { checkClock, reviewCard, reviewStored } from '@/lib/srs';
import type { GameState, Side } from '@/lib/play/game';
import type { GameRow, MistakeRow, Score, StoredCard } from '@/lib/types';

export const MAX_MOVES = 12; // your moves; the drill ends after the engine's reply to the last one
export const OPENING_MOVES = 15; // a ?fen= start from the opening plays on longer
export const ENGINE_MOVETIME_MS = 300;
export const FINAL_DEPTH = 14;
const CONVERT_AT = 150; // cp, your side
export const MATE_CP = 10_000; // a stand-in for a mate, never shown as pawns

export type Goal = { kind: 'convert' | 'hold'; cp: number };
export type Playout = { id: string; fen: string; side: Side; goal: Goal; gameId: string; ply: number; winDrop: number };

/** Centipawns from the mover's win percentage (inverse of classify.winPct), clamped for mate-like values. */
export function cpFromWin(win: number): number {
  const w = Math.min(99.9, Math.max(0.1, win));
  return Math.round(Math.log(w / (100 - w)) / 0.00368208);
}

/** The goal for a start position you stood at `winBefore` %, or null when it is lost already. */
export function goalFor(winBefore: number): Goal | null {
  const cp = cpFromWin(winBefore);
  // keep all but a pawn of the edge, capped at +4: from +5 you must keep +4
  if (cp >= CONVERT_AT + 100) return { kind: 'convert', cp: Math.max(CONVERT_AT, Math.min(cp - 100, 400)) };
  if (winBefore < 25) return null;
  return holdFrom(cp);
}

/** "Hold" means not losing more than a pawn of where you start: from +2.0 stay above +1.0. */
export const holdFrom = (cp: number): Goal => ({ kind: 'hold', cp: Math.floor((cp - 100) / 50) * 50 });

const TAGS = new Set(['conversion', 'defence', 'endgame_technique']);

/** Your technique slips, one per position, the biggest drop first. `winBefore` is keyed by mistake id. */
export function selectPlayouts(mistakes: MistakeRow[], winBefore: Map<string, number>): Playout[] {
  const seen = new Set<string>();
  return mistakes
    .filter((m) => m.tags.some((t) => TAGS.has(t)))
    .sort((a, b) => b.winDrop - a.winDrop)
    .flatMap((m) => {
      const w = winBefore.get(m.id);
      const goal = w === undefined ? null : goalFor(w);
      const key = m.fen.split(' ').slice(0, 4).join(' ');
      if (!goal || seen.has(key)) return [];
      seen.add(key);
      return [{ id: m.id, fen: m.fen, side: m.fen.split(' ')[1] as Side, goal, gameId: m.gameId, ply: m.ply, winDrop: m.winDrop }];
    });
}

/** Your score in centipawns at the end: mate and draws decided by the rules, otherwise the engine (white POV). */
export function finalCp(s: GameState, you: Side, score?: Score): number | null {
  if (s.status === 'checkmate' || s.status === 'resigned') return s.winner === you ? MATE_CP : -MATE_CP;
  if (s.status === 'stalemate' || s.status === 'draw') return 0;
  if (!score || (score.cp === undefined && score.mate === undefined)) return null;
  const white = score.mate !== undefined ? Math.sign(score.mate) * MATE_CP : score.cp!;
  return you === 'w' ? white : -white;
}

export const passed = (goal: Goal, cp: number) => (goal.kind === 'convert' ? cp >= goal.cp : cp > goal.cp);

/** The drill is over: a finished game, or your MAX_MOVES moves and the reply to the last. */
export const drillOver = (s: GameState, max = MAX_MOVES) => s.status !== 'playing' || s.moves.length >= max * 2;

// One settings row per result (`playout:<id>`), so sync, which merges rows by key, merges them across devices.
const KEY = 'playout';
export type Results = Record<string, StoredCard>;

const isCard = (c: unknown): c is StoredCard => typeof (c as StoredCard)?.due === 'number';

export async function loadResults(): Promise<Results> {
  // synced from other devices: keep only rows shaped like a card
  const rows = await db.settings.where('key').startsWith(`${KEY}:`).toArray();
  return Object.fromEntries(rows.flatMap((r) => (isCard(r.value) ? [[r.key.slice(KEY.length + 1), r.value]] : [])));
}

export async function recordResult(id: string, pass: boolean, now = Date.now()): Promise<StoredCard> {
  return db.transaction('rw', db.settings, db.cards, db.mistakes, async () => {
    const old = (await db.settings.get(`${KEY}:${id}`))?.value;
    const card = reviewStored(isCard(old) ? old : undefined, pass, now);
    await db.settings.put({ key: `${KEY}:${id}`, value: card });
    if (pass && (await db.cards.get(id))) await reviewCard(id, true, now); // the position's mistake card is answered too
    return card;
  });
}

export type Listed = Playout & { game?: GameRow; card?: StoredCard };

/** Every available position with its source game and card, due (or new) first; one played today comes after the new ones. */
export async function listPlayouts(now = Date.now()): Promise<Listed[]> {
  const held = await heldBack();
  const mistakes = (await db.mistakes.toArray()).filter((m) => m.tags.some((t) => TAGS.has(t)) && !held.has(m.gameId));
  const moves = await db.moves.bulkGet(mistakes.map((m) => [m.gameId, m.ply] as [string, number]));
  const win = new Map(mistakes.flatMap((m, i) => (moves[i]?.winBefore === undefined ? [] : [[m.id, moves[i]!.winBefore!] as const])));
  const list = selectPlayouts(mistakes, win);
  const [games, results] = await Promise.all([db.games.bulkGet([...new Set(list.map((p) => p.gameId))]), loadResults()]);
  await checkClock(Object.values(results), now);
  const byId = new Map(games.flatMap((g) => (g ? [[g.id, g] as const] : [])));
  const today = dayKey(now), due = (p: Listed) => (!p.card ? now : p.card.last_review !== undefined && dayKey(p.card.last_review) === today ? Math.max(p.card.due, now + 1) : p.card.due);
  return list.map((p) => ({ ...p, game: byId.get(p.gameId), card: results[p.id] })).sort((a, b) => due(a) - due(b));
}
