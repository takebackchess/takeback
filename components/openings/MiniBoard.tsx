import { createElement } from 'react';

const ROLE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** A position as a still picture, in the player's board and pieces: chessground's own elements, placed without it. */
export default function MiniBoard({ fen, black = false, className = '' }: { fen: string; black?: boolean; className?: string }) {
  const pieces = fen.split(' ')[0].split('/').flatMap((row, r) => {
    let f = 0;
    return [...row].flatMap((ch) => {
      if (/\d/.test(ch)) { f += Number(ch); return []; }
      const [x, y] = black ? [7 - f, 7 - r] : [f, r];
      f++;
      return [createElement('piece', { key: `${x}${y}`, className: `${ch === ch.toUpperCase() ? 'white' : 'black'} ${ROLE[ch.toLowerCase()]}`, style: { left: `${x * 12.5}%`, top: `${y * 12.5}%` } })];
    });
  });
  return (
    <span aria-hidden="true" dir="ltr" className={`board-frame cg-wrap relative block aspect-square ${className}`}>
      {createElement('cg-container', { style: { width: '100%', height: '100%' } }, createElement('cg-board', null, ...pieces))}
    </span>
  );
}
