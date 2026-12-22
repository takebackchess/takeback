import { Chess } from 'chess.js';

function placementOf(board: string[]): string {
  const rows: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let row = '';
    let empty = 0;
    for (const c of board.slice(r * 8, r * 8 + 8)) {
      if (c) { row += (empty || '') + c; empty = 0; } else empty++;
    }
    rows.push(row + (empty || ''));
  }
  return rows.join('/');
}

export function makeEndgame(kind: 'KQ' | 'KR', rand: () => number): string {
  const piece = kind === 'KQ' ? 'Q' : 'R';
  for (let i = 0; i < 10000; i++) {
    const [wk, p, bk] = [0, 1, 2].map(() => Math.floor(rand() * 64));
    if (new Set([wk, p, bk]).size < 3) continue;
    if (Math.max(Math.abs((wk & 7) - (bk & 7)), Math.abs((wk >> 3) - (bk >> 3))) < 3) continue;
    const board = Array<string>(64).fill('');
    board[wk] = 'K';
    board[p] = piece;
    board[bk] = 'k';
    const pl = placementOf(board);
    try {
      // Black in check with white to move is illegal; test it with the sides swapped.
      if (new Chess(`${pl} w - - 0 1`).isGameOver() || new Chess(`${pl} b - - 0 1`).isCheck()) continue;
    } catch {
      continue;
    }
    return `${pl} w - - 0 1`;
  }
  throw new Error('makeEndgame: no position found');
}
