// A few moves from an opening, to see whether you like it (/openings/find).
import { guide, type GuideId } from '@/lib/openings/guides';
import { onLine, stateOf, type OpeningGame } from '@/lib/play/openingGame';
import { turn } from '@/lib/play/game';

export const TASTE = 4; // moves of your own in each

export const taste = (id: GuideId): OpeningGame => { const g = guide(id)!; return { guide: id, start: g.start, moves: g.line.slice(0, g.start), you: g.side, spec: { kind: 'bot', level: 1 } }; };
/** How many moves of your own you have made since the board was yours. */
export const made = (g: OpeningGame) => g.moves.slice(g.start).filter((_, i) => ((g.start + i) % 2 ? 'b' : 'w') === g.you).length;
/** Enough seen: your moves are made and answered, or the game is over. */
export const tasted = (g: OpeningGame) => { const s = stateOf(g); return s.status !== 'playing' || (made(g) >= TASTE && turn(s) === g.you); };
/** The guide's move to show you now; none once either side has left the line. */
export const hint = (g: OpeningGame) => { const { next, left } = onLine(g); return left === undefined && turn(stateOf(g)) === g.you ? next : undefined; };
