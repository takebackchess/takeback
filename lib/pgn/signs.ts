// Signs people and programs write in and around moves, taken out so that every reader (PGN, a move tree, a typed line)
// sees plain SAN. Only signs go: letters and numbers stay, so a move that can't be played is still refused.
const PIECES = 'KQRBN';
const FIGURINES = '♔♕♖♗♘♙♚♛♜♝♞♟';
// not \uFFFD or a private-use letter: there a file lost its piece letter, and the rest would read as a pawn move
const SIGN = String.raw`[^\p{L}\p{N}\p{Co}\uFFFD\s(){}\[\];$*]`;
const MOVE = String.raw`(?:[a-h][1-8](?:=?[QRBN])?|O-O|0-0)`;

const RULES: [RegExp, string | ((...m: string[]) => string)][] = [
  [new RegExp(`([${FIGURINES}])\\uFE0E?\\uFE0F?[ \\t]*`, 'gu'), (_, f) => PIECES[FIGURINES.indexOf(f) % 6] ?? ''], // ♘f3; a pawn has no letter
  [/…/g, '...'],
  [/(?<=[012O½])[‐‑–—−](?=[01O½])/g, '-'], // 1–0, O–O
  [/½-½/g, '1/2-1/2'],
  [/(?<=[a-h][18])(?:\(([QRBN])\)|\/([QRBN])(?![\p{L}\p{N}]))/gu, (_, a, b) => `=${a ?? b}`], // bxa8(Q), bxa8/Q
  [/(?<=[a-h][1-8]?x?[a-h][36][+#]?)\s*(?:\(e\.?\s?p\.?\)|e\.?\s?p\.?(?![\p{L}\p{N}]))/giu, ''], // exd6 e.p.
  [/\+\++/g, '+'], // Qh4++
  [/([!?]{2})[!?]+/g, '$1'],
  [new RegExp(`(?<=${MOVE}[+#]?[!?]{0,2})(?![+#!?.])${SIGN}+(?![\\p{L}\\p{N}])`, 'gu'), ''], // Nf3±, Qh5+-
  [new RegExp(`(?<!\\S)(?!(?:--|\\.+|[!?]{1,2})(?!\\S))${SIGN}+(?!\\S)`, 'gu'), ''], // a sign on its own, but not a null move, dots or a mark
];

/** Move text with its figurines as letters and without signs that are no part of a move ("exd6 e.p.", "Qh4++", "♘f3 ±"). */
export const plainMoves = (text: string): string => RULES.reduce((s, [re, to]) => s.replace(re, to as string), text);
