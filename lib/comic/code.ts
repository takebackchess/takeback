import { Chess } from 'chess.js';
import { tryMove } from '@/lib/puzzles/line';

// A comic as the last part of its address (/comic/…): the position, the move played, the better one, what followed and
// the seconds it took. Nothing is stored anywhere, and no name is in it.

export type Comic = { fen: string; uci: string; best: string; line: string[]; secs?: number };
const LINE = 9; // the longest reply line that is drawn

export const encodeComic = (c: Comic) =>
  btoa([c.fen, c.uci, c.best, c.line.slice(0, LINE).join(' '), c.secs ?? ''].join('|')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** The comic an address holds; undefined unless every move in it is legal. Anyone can write an address. */
export function decodeComic(code: string): Comic | undefined {
  if (!/^[\w-]{20,400}$/.test(code)) return undefined;
  try {
    const [fen, uci, best, moves, secs, ...rest] = atob(code.replace(/-/g, '+').replace(/_/g, '/')).split('|');
    if (rest.length || secs === undefined || !/^\d{0,4}$/.test(secs)) return undefined;
    const c = new Chess(fen), line = moves ? moves.split(' ') : [];
    if (uci === best || !tryMove(new Chess(fen), best) || !tryMove(c, uci) || line.length > LINE || !line.every((u) => tryMove(c, u))) return undefined;
    return { fen: new Chess(fen).fen(), uci, best, line, ...(secs && { secs: Number(secs) }) };
  } catch { return undefined; }
}
