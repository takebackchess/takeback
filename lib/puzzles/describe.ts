import { Chess, type PieceSymbol } from 'chess.js';
import enPuzzles from '@/messages/en/puzzles.json';
import { createT, type T } from '@/lib/i18n/t';

const ORDER: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n'];
// Blindfold callers have no t yet, so English is the default.
const EN = createT('en', enPuzzles);

/** Screen-reader text for the pieces: "White: Kg1, Ra1, pawns f2, g2. Black: …" (German "Weiß: Kg1, Ta1, …") */
export function describePieces(fen: string, t: T = EN): string {
  const c = new Chess(fen);
  const letters = t('puzzles.describe.letters').split(' '); // the page language's letters, in ORDER
  const side = (color: 'w' | 'b') => {
    const pcs = c.board().flat().filter((p) => p?.color === color).map((p) => p!).sort((a, b) => a.square.localeCompare(b.square));
    const parts = ORDER.flatMap((x, i) => pcs.filter((p) => p.type === x).map((p) => letters[i] + p.square));
    const pawns = pcs.filter((p) => p.type === 'p').map((p) => p.square);
    if (pawns.length) parts.push(t('puzzles.describe.pawns', { count: pawns.length, squares: pawns.join(', ') }));
    return t(color === 'w' ? 'puzzles.describe.white' : 'puzzles.describe.black', { pieces: parts.join(', ') });
  };
  return `${side('w')} ${side('b')}`;
}

/** describePieces plus the side to move: "… White to move." */
export function describePosition(fen: string, t: T): string {
  const turn = new Chess(fen).turn() === 'w' ? 'puzzles.describe.whiteToMove' : 'puzzles.describe.blackToMove';
  return `${describePieces(fen, t)} ${t(turn)}`;
}
