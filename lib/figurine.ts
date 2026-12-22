// A SAN piece move (Nf3, Rxe1+, Qh4#, Nbd7): its piece letter, then the rest, which must hold a square. A letter
// inside a word doesn't count. Pawn moves and castling have no piece letter, so they stay text.
const MOVE = /(?<![\p{L}\p{N}])([KQRBN])([a-h]?[1-8]?x?[a-h][1-8][+#]?)/u;

// "1. Nf3 d5" -> ["1. ", "N", "f3", " d5"]: text, then a piece letter and the rest of its move, then text again.
export const splitPieces = (s: string) => s.split(MOVE);

// Any SAN move (piece, pawn, capture, promotion, castling, check), with its move number if it has one ("12... Nf6",
// "12...Nf6"), or a signed number ("−12%", "+1.5"): the things that turn around inside a right-to-left sentence.
const SAN = String.raw`(?:\d+\.(?:\.\.|…)?\s?)?(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?(?:[!?]{1,2})?`;
const SIGNED = String.raw`[+\-−]\d+(?:[.,]\d+)?(?:\s?%)?`;
const RUN = new RegExp(String.raw`(?<![\p{L}\p{N}])(${SAN}(?:\s+${SAN})*|${SIGNED})(?![\p{L}\p{N}])`, 'u');

// "In the game: 12... exd5+, −8%" -> ["In the game: ", "12... exd5+", ", ", "−8%", ""]: text, then a run of moves
// (or a signed number) to set apart left-to-right, then text again.
export const splitMoves = (s: string) => s.split(RUN);
