// A game against a bot from an opening (/openings/play): what is kept, and where it stands against the main line.
import { guide, type GuideId } from '@/lib/openings/guides';
import { LEVELS } from '@/lib/bot/levels';
import type { OpponentSpec } from './opponents';
import { apply, newGame, resign, turn, type GameState, type Side } from './game';

/** `moves`: every move from the first of the game, the opening's own included; `start`: how many of them were on the board
 *  when play began. */
export type OpeningGame = { guide?: GuideId; /** an opening from the player's games that has no guide */ own?: string; start: number; moves: string[]; you: Side; spec: OpponentSpec; resigned?: true; /** its row in Games, once sent to review */ saved?: string };

export const PLAY_KEY = 'blindspot:opening-game';

/** The board's state; throws on an illegal move. */
export function stateOf(g: OpeningGame): GameState {
  const s = g.moves.reduce(apply, newGame());
  return g.resigned ? resign(s, g.you) : s;
}

/** Where the game stands against its guide's main line: `next` is the line's move while the game follows it; `left`, the
 *  ply (from 0) where it first went another way. Neither: the line is over, or there is none. */
export function onLine(g: OpeningGame): { next?: string; left?: number } {
  const line = guide(g.guide)?.line;
  if (!line) return {};
  const i = g.moves.findIndex((m, k) => k < line.length && m !== line[k]);
  return i >= 0 ? { left: i } : { next: line[g.moves.length] };
}

/** Without your last move and the reply to it; the same game when you have not moved yet. */
export function takeBack(g: OpeningGame): OpeningGame {
  let n = g.moves.length - 1;
  while (n >= g.start && (n % 2 ? 'b' : 'w') !== g.you) n--;
  return n < g.start ? g : { ...g, moves: g.moves.slice(0, n) };
}

/** A kept game, or null for anything that is not one (storage can hold an older shape). */
export function parseGame(raw: string | null): OpeningGame | null {
  try {
    const g = JSON.parse(raw ?? 'null') as OpeningGame | null;
    if (!g || (g.you !== 'w' && g.you !== 'b') || !Array.isArray(g.moves) || !(g.start >= 0 && g.start <= g.moves.length)) return null;
    if (g.guide !== undefined && !guide(g.guide)) return null;
    if (!(g.spec?.kind === 'stockfish' ? g.spec.elo > 0 : LEVELS.some((l) => l.id === (g.spec as { level?: number })?.level))) return null;
    return turn(stateOf(g)) ? g : null;
  } catch {
    return null;
  }
}

/** The moves most of these games share from the first on, at most `max` plies: the start of an opening of your own. */
export function commonStart(games: string[][], max = 8): string[] {
  const out: string[] = [];
  let left = games;
  while (out.length < max) {
    const count = new Map<string, number>();
    for (const g of left) if (g[out.length]) count.set(g[out.length], (count.get(g[out.length]) ?? 0) + 1);
    const [san, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
    if (!n || n * 2 <= games.length) break;
    left = left.filter((g) => g[out.length] === san);
    out.push(san);
  }
  return out;
}
