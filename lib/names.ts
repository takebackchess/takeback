import type { T } from '@/lib/i18n/t';
import type { GameRow } from '@/lib/types';

/** The PGN Event of a game played here against a bot: one text in every language, so the game is known by it. */
export const BOT_EVENT = 'Game against a bot';
const BOT_EVENTS = new Set([BOT_EVENT, 'Партия с ботом', 'Partie gegen einen Bot', 'Partida contra un bot']); // the first games were saved in the page's language
export const againstBot = (g: Pick<GameRow, 'source' | 'event'>) => g.source === 'pgn' && BOT_EVENTS.has(g.event ?? '');
export const BOT_LEVELS = [1, 3, 5, 8] as const; // of the eight levels (lib/bot/levels.ts), those a sentence can tell apart
/** How a saved game names the bot: the same in every language; displayName gives the reader's words for it. */
export const botName = (level: number) => `Bot level ${level}`;

/** A player's name to show: "Surname, First" (the PGN order) as "First Surname", a bot in the reader's language; other
 *  names unchanged. Stored names stay as the PGN gave them, since name matching (lib/import/map.ts, lib/prep.ts) reads
 *  either order. */
export const displayName = (name: string, t: T) => {
  const bot = BOT_LEVELS.find((l) => name === botName(l));
  if (bot) return t(`games.bot.${bot}`);
  const m = /^([^,]+),([^,]+)$/.exec(name.trim());
  return m && m[1].trim() && m[2].trim() ? `${m[2].trim()} ${m[1].trim()}` : name;
};

const words = (s: string) => s.toLowerCase().replace(/\b(19|20)\d\d\b/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Two event names as one event: case, punctuation and a year don't count ("Spring Open" and "Spring Open 2026"), and
 *  one may start the other ("Spring Open" and "Spring Open, Section A") when it is two words or 6 letters at least, so a
 *  bare "Open" doesn't match every open. An empty name matches nothing. */
export const sameEvent = (a: string, b: string) => {
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length);
  if (!x.length || x.some((w, i) => w !== y[i])) return false;
  return x.length === y.length || x.length >= 2 || x[0].length >= 6;
};
