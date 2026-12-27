// A game against a bot from an opening (/openings/play): what is kept, and where it stands against the main line.
import { guide, type GuideId } from '@/lib/openings/guides';
import { LEVELS } from '@/lib/bot/levels';
import type { OpponentSpec } from './opponents';
import { apply, newGame, resign, turn, type GameState, type Side } from './game';

/** `moves`: every move from the first of the game, the opening's own included; `start`: how many of them were on the board
 *  when play began. */
export type OpeningGame = { guide?: GuideId; /** an opening from the player's games that has no guide */ own?: string; start: number; moves: string[]; you: Side; spec: OpponentSpec; resigned?: true; /** when it finished (ms) */ ended?: number; /** its row in Games */ saved?: string };

export const PLAY_KEY = 'blindspot:opening-game';

/** The board's state; throws on an illegal move. */
export function stateOf(g: OpeningGame): GameState {
  const s = apply(newGame(), ...g.moves);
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

// Openings a guide's first moves can still turn into, by the moves that make them, with their ECO codes.
const TURNS: Record<string, [name: string, eco: string]> = {
  'd4 d5 c4 c6': ['Slav Defense', 'D10'],
  'd4 d5 c4 dxc4': ["Queen's Gambit Accepted", 'D20'],
  'd4 Nf6 c4 g6 Nc3 d5': ['Grünfeld Defense', 'D80'],
};

/** The tags that name the game's opening in Games: what was played, else the guide's; none without a guide. */
export function openingTags(g: OpeningGame): { Opening: string; ECO: string } | undefined {
  const own = guide(g.guide);
  if (!own) return undefined;
  const played = `${g.moves.join(' ')} `;
  const turned = Object.entries(TURNS).find(([line]) => played.startsWith(`${line} `))?.[1];
  return { Opening: turned?.[0] ?? own.families[0], ECO: turned?.[1] ?? own.eco };
}

/** Without your last move and the reply to it; the same game when you have not moved yet. */
export function takeBack(g: OpeningGame): OpeningGame {
  let n = g.moves.length - 1;
  while (n >= g.start && (n % 2 ? 'b' : 'w') !== g.you) n--;
  return n < g.start ? g : { ...g, moves: g.moves.slice(0, n) };
}

/** Which game to show when another tab's (`theirs`) arrives: theirs, it is the newer one. But the bots of two tabs may
 *  answer at the same moment, and each tab would take the other's reply: then both keep the same one of the two. */
export function agree(mine: OpeningGame | null, theirs: OpeningGame): OpeningGame {
  const n = theirs.moves.length - 1;
  const crossed = mine && !theirs.resigned && mine.moves.length === n + 1 && mine.moves.slice(0, n).join() === theirs.moves.slice(0, n).join();
  return crossed && mine.moves[n] < theirs.moves[n] ? mine : theirs;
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
