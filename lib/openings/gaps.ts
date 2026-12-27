import { Chess } from 'chess.js';
import { posKey, type FileMoves, type RepLine } from '@/lib/openings/repertoire';
import type { Filter } from '@/lib/masters/explorer';
import type { ExplorerResult, GameRow, MoveRow } from '@/lib/types';

// Repertoire gaps: in each position of your prepared lines where the opponent moves, the replies that players at your
// level and time controls choose (the Lichess database) and that neither your games nor your files know, weighted by how
// often you will meet them: the share of your games reaching the position times the reply's share there.
export const MIN_SHARE = 0.03;
export const MIN_GAMES = 20; // fewer games in the database say little
export const MAX_LOOKUPS = 40; // network lookups per refresh; cached answers are free
export const RATING_BUCKETS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500]; // the explorer's own
export const SPEEDS = ['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;
export type Speed = (typeof SPEEDS)[number];
export const DEFAULT_RATING = 2000; // the 1800–2200 band
const BAND = 200;
const RECENT = 20; // games for the rating
const MAIN_SPEED = 0.2; // a speed is one of yours from this share of your games
const DEFAULT_SPEEDS: string[] = ['blitz', 'rapid'];
const SPEED_OF: Record<string, string> = { daily: 'correspondence' }; // Chess.com's name

export type Color = 'white' | 'black';

/** The explorer's rating buckets that meet rating ± 200. */
export function ratingBuckets(rating: number): number[] {
  return RATING_BUCKETS.filter((b, i) => b < rating + BAND && (RATING_BUCKETS[i + 1] ?? Infinity) > rating - BAND);
}

const elo = (g: GameRow) => Number(g.pgn.match(new RegExp(`\\[${g.userColor === 'white' ? 'White' : 'Black'}Elo "(\\d+)"\\]`))?.[1]) || undefined;

/** The median of your ratings in your last RECENT rated games, else your puzzle rating once you have one, else 2000. */
// shortcut: Chess.com ratings are taken as Lichess ones; map them if the band looks off for Chess.com players.
export function userRating(games: GameRow[], puzzle?: { rating: number; n: number }): number {
  const rs = [...games].sort((a, b) => b.date - a.date).flatMap((g) => elo(g) ?? []).slice(0, RECENT).sort((a, b) => a - b);
  if (rs.length) return rs[Math.floor(rs.length / 2)];
  return puzzle && puzzle.n > 0 ? puzzle.rating : DEFAULT_RATING;
}

/** The speeds of at least MAIN_SPEED of your games, else blitz and rapid. */
export function mainSpeeds(games: GameRow[]): string[] {
  const n = new Map<string, number>();
  for (const g of games) {
    const s = g.speed && (SPEED_OF[g.speed] ?? g.speed);
    if (s && (SPEEDS as readonly string[]).includes(s)) n.set(s, (n.get(s) ?? 0) + 1);
  }
  const total = [...n.values()].reduce((a, b) => a + b, 0);
  const out = SPEEDS.filter((s) => n.has(s) && n.get(s)! >= total * MAIN_SPEED);
  return out.length ? out : DEFAULT_SPEEDS;
}

export const filterFor = (games: GameRow[], puzzle?: { rating: number; n: number }): Filter =>
  ({ ratings: ratingBuckets(userRating(games, puzzle)), speeds: mainSpeeds(games) });

const play = (fen: string, san: string) => { const c = new Chess(fen); c.move(san); return c.fen(); };
const playUci = (fen: string, uci: string) => { const c = new Chess(fen); c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return c.fen(); };

/** A position of your prepared lines with the opponent to move; reach = the share of your games with that colour reaching it. */
export type Target = { color: Color; fen: string; path: string[] /* SAN from the start */; reach: number };
/** faced: `color:position` you met with you to move or a file of yours answers, and `color:position:SAN` replies you met there. */
export type Prep = { targets: Target[]; faced: Set<string> };

export function prepTargets(games: GameRow[], moves: MoveRow[], lines: RepLine[], files: FileMoves = new Map()): Prep {
  const colorOf = new Map(games.map((g) => [g.id, g.userColor]));
  const played = { white: 0, black: 0 };
  for (const g of games) played[g.userColor]++;
  const reached = new Map<string, Set<string>>(); // opponent-to-move position: the games reaching it
  const faced = new Set<string>(files.keys());
  for (const m of moves) {
    const color = colorOf.get(m.gameId);
    if (!color) continue;
    const k = `${color}:${posKey(m.fen)}`;
    if (m.fen.split(' ')[1] === color[0]) faced.add(k); // their reply before it, met (transpositions too)
    else {
      (reached.get(k) ?? reached.set(k, new Set()).get(k)!).add(m.gameId);
      faced.add(`${k}:${m.san}`); // a reply past your last loaded ply still counts
    }
  }
  const targets = new Map<string, Target>();
  const add = (color: Color, fen: string, path: string[]) => {
    const k = `${color}:${posKey(fen)}`;
    const n = reached.get(k)?.size ?? 0;
    if (n && !targets.has(k)) targets.set(k, { color, fen, path, reach: n / played[color] });
  };
  add('black', new Chess().fen(), []); // as Black your prep starts before White's first move
  for (const l of lines) add(l.color, playUci(l.fen, l.uci), [...l.path, l.san]);
  return { targets: [...targets.values()].sort((a, b) => b.reach - a.reach), faced };
}

/** An unprepared reply: `fen` before it, `after` once played (you to move). You meet it in about 1 game in inN. */
export type Gap = { color: Color; path: string[]; fen: string; after: string; san: string; games: number; share: number; weight: number; inN: number };

export function gapsAt(t: Target, r: ExplorerResult, faced: Set<string>): Gap[] {
  if (!r.total) return [];
  const k = `${t.color}:${posKey(t.fen)}`;
  return r.moves.flatMap((m) => {
    const share = m.games / r.total;
    if (share < MIN_SHARE || m.games < MIN_GAMES || faced.has(`${k}:${m.san}`)) return [];
    let after;
    try { after = play(t.fen, m.san); } catch { return []; }
    if (faced.has(`${t.color}:${posKey(after)}`)) return [];
    const weight = t.reach * share;
    return [{ color: t.color, path: t.path, fen: t.fen, after, san: m.san, games: m.games, share, weight, inN: Math.max(1, Math.round(1 / weight)) }];
  });
}

export type Answer = { san: string; games: number; score: number /* your points per game */ };
export type Answers = { most?: Answer; best?: Answer };

/** In the position after their reply: your side's most played move and best-scoring one (of the moves played enough). */
export function answers(r: ExplorerResult, you: Color): Answers {
  const ok = r.moves.filter((m) => m.games >= MIN_GAMES && m.games >= r.total * MIN_SHARE)
    .map((m) => ({ san: m.san, games: m.games, score: ((you === 'white' ? m.white : m.black) + m.draws / 2) / m.games }));
  if (!ok.length) return {};
  return { most: ok.reduce((a, b) => (b.games > a.games ? b : a)), best: ok.reduce((a, b) => (b.score > a.score ? b : a)) };
}

export class Offline extends Error {}
export type Lookup = { cached(fen: string): Promise<ExplorerResult | undefined>; fetch(fen: string): Promise<ExplorerResult> };
export type Found = Gap & { answers?: Answers };
/** checked of `of` targets; more = some were left for the next refresh; error = the walk stopped there. */
export type Walk = { gaps: Found[]; checked: number; of: number; more: boolean; error?: unknown };

/** Asks the explorer about each target, most reached first, then about the position after each gap (biggest first) for
 *  your answers. Cached answers are free; at most `budget` network lookups; the first error or offline stops the walk. */
export async function walkGaps(prep: Prep, look: Lookup, budget = MAX_LOOKUPS, online = () => true): Promise<Walk> {
  let more = false;
  const get = async (fen: string) => {
    const hit = await look.cached(fen);
    if (hit) return hit;
    if (budget <= 0) { more = true; return undefined; }
    if (!online()) throw new Offline('offline');
    budget--;
    return look.fetch(fen);
  };
  const gaps: Found[] = [];
  let checked = 0;
  let error: unknown;
  try {
    for (const t of prep.targets) {
      const r = await get(t.fen);
      if (!r) continue;
      checked++;
      gaps.push(...gapsAt(t, r, prep.faced));
    }
    gaps.sort((a, b) => b.weight - a.weight);
    for (const g of gaps) {
      const r = await get(g.after);
      if (r) g.answers = answers(r, g.color);
    }
  } catch (e) {
    error = e;
    more = true;
  }
  return { gaps: gaps.sort((a, b) => b.weight - a.weight), checked, of: prep.targets.length, more, ...(error !== undefined && { error }) };
}

/** Where a prepared line ends: after your move, no line of yours follows any reply. Imported lines' ends come first. */
export type PrepEnd = { color: Color; path: string[] /* through your move */; fen: string; count: number; book?: true; from?: string /* see RepLine */ };

export function prepEnds(lines: RepLine[]): PrepEnd[] {
  const parents = new Set<string>();
  for (const l of lines) {
    if (l.before) { parents.add(`${l.color}:${posKey(l.before)}`); continue; } // an imported line: its start may be a [FEN]
    if (!l.path.length) continue;
    const c = new Chess();
    try { for (const s of l.path.slice(0, -1)) c.move(s); } catch { continue; }
    parents.add(`${l.color}:${posKey(c.fen())}`);
  }
  return lines.flatMap((l) => {
    const fen = playUci(l.fen, l.uci);
    return parents.has(`${l.color}:${posKey(fen)}`) ? [] : [{ color: l.color, path: [...l.path, l.san], fen, count: l.count, ...(l.book && { book: true as const }), ...(l.from && { from: l.from }) }];
  }).sort((a, b) => Number(!!b.book) - Number(!!a.book) || b.count - a.count);
}

/** The play-out page, started from `fen` with you playing `color`. */
export const playOutHref = (fen: string, color: Color) => `/puzzles/playout?${new URLSearchParams({ fen, side: color[0] })}`;
