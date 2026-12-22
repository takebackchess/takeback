// Must-know theoretical endings. Every FEN is checked against the Lichess tablebase by scripts/verify-endgames.mjs,
// which writes lib/endgames/syllabus.fixture.json; lib/endgames/syllabus.test.ts holds the list to it offline.
// No imports: the script loads this file with Node's type stripping.

export type EndgameKind =
  | 'kp-opposition' | 'kp-key-squares' | 'kp-zugzwang' | 'kp-triangulation' | 'kp-square' | 'kp-rook-pawn'
  | 'kp-breakthrough'
  | 'rook-philidor' | 'rook-back-rank' | 'rook-lucena' | 'rook-rook-pawn' | 'rook-cut-off' | 'rook-short-side'
  | 'rook-behind-pawn' | 'rook-vancura' | 'rook-vs-pawn' | 'rook-vs-bishop' | 'rook-vs-knight'
  | 'rook-two-pawns' | 'rook-bishop-vs-rook'
  | 'queen-vs-pawn' | 'queen-vs-rook' | 'bishop-wrong-rook-pawn' | 'opposite-bishops' | 'same-bishops'
  | 'knight-vs-pawn' | 'knight-rook-pawn' | 'bishop-vs-pawns' | 'two-bishops-mate' | 'bishop-knight-mate';

/** The one-sentence idea of a position: `puzzles.endgames.idea.<Idea>` in the messages. Mirrored positions share one. */
export type Idea =
  | 'oppositionWin'
  | 'kingFirst'
  | 'oppositionDraw'
  | 'pawnSeventh'
  | 'keySquares'
  | 'rookPawnCorner'
  | 'reti'
  | 'square'
  | 'lucena'
  | 'philidor'
  | 'philidorBehind'
  | 'vancura'
  | 'shortSide'
  | 'rookVsPawn'
  | 'rookVsPawnDraw'
  | 'queenVsPawn'
  | 'stalemateBishopPawn'
  | 'stalemateRookPawn'
  | 'queenVsPawnKing'
  | 'wrongBishop'
  | 'knightVsPawn'
  | 'twoBishops'
  | 'bishopKnight'
  | 'trebuchet'
  | 'triangulation'
  | 'correspondingSquares'
  | 'counterattack'
  | 'rookPawnShutOut'
  | 'breakthrough'
  | 'backRankDraw'
  | 'backRankLoses'
  | 'rookPawnLucenaDraw'
  | 'rookPawnLucenaWin'
  | 'cutOffOneFile'
  | 'cutOffTwoFiles'
  | 'rookBehind'
  | 'rightCorner'
  | 'wrongCorner'
  | 'knightNearKing'
  | 'queenVsRookPawnKing'
  | 'philidorQueen'
  | 'oppositeBishops'
  | 'sameBishops'
  | 'knightRookPawn'
  | 'bishopVsPawns'
  | 'fhPawns'
  | 'secondRankDefence';

export type Position = {
  id: string;
  type: EndgameKind;
  fen: string; // the player is the side to move
  goal: 'win' | 'draw';
  idea: Idea;
  limit: number; // your moves: a win must be finished within them, a draw held for them
};

// In teaching order: new positions are introduced in this order. An id ending in -b is the colour-flipped twin of the one before it.
export const SYLLABUS: Position[] = [
  { id: 'opp-1', type: 'kp-opposition', fen: '8/8/8/4k3/8/3K4/4P3/8 w - - 0 1', goal: 'win', idea: 'oppositionWin', limit: 20 },
  { id: 'opp-1-b', type: 'kp-opposition', fen: '8/4p3/3k4/8/4K3/8/8/8 b - - 0 1', goal: 'win', idea: 'oppositionWin', limit: 20 },
  { id: 'opp-2', type: 'kp-opposition', fen: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', goal: 'win', idea: 'kingFirst', limit: 21 },
  { id: 'opp-3', type: 'kp-opposition', fen: '8/8/3k4/8/8/3K4/3P4/8 b - - 0 1', goal: 'draw', idea: 'oppositionDraw', limit: 15 },
  { id: 'opp-3-b', type: 'kp-opposition', fen: '8/3p4/3k4/8/8/3K4/8/8 w - - 0 1', goal: 'draw', idea: 'oppositionDraw', limit: 15 },
  { id: 'key-1', type: 'kp-key-squares', fen: '3k4/8/3PK3/8/8/8/8/8 w - - 0 1', goal: 'win', idea: 'pawnSeventh', limit: 7 },
  { id: 'key-2', type: 'kp-key-squares', fen: '8/4k3/8/5K2/4P3/8/8/8 w - - 0 1', goal: 'win', idea: 'keySquares', limit: 11 },
  { id: 'key-2-b', type: 'kp-key-squares', fen: '8/8/8/4p3/5k2/8/4K3/8 b - - 0 1', goal: 'win', idea: 'keySquares', limit: 11 },
  { id: 'sq-1', type: 'kp-square', fen: '8/8/8/5k2/P7/8/8/7K b - - 0 1', goal: 'draw', idea: 'square', limit: 15 },
  { id: 'sq-1-b', type: 'kp-square', fen: '7k/8/8/p7/5K2/8/8/8 w - - 0 1', goal: 'draw', idea: 'square', limit: 15 },
  { id: 'reti', type: 'kp-square', fen: '7K/8/k1P5/7p/8/8/8/8 w - - 0 1', goal: 'draw', idea: 'reti', limit: 15 },
  { id: 'reti-b', type: 'kp-square', fen: '8/8/8/8/7P/K1p5/8/7k b - - 0 1', goal: 'draw', idea: 'reti', limit: 15 },
  { id: 'rp-2', type: 'kp-rook-pawn', fen: '8/8/8/8/P3k3/8/8/1K6 b - - 0 1', goal: 'draw', idea: 'rookPawnCorner', limit: 15 },
  { id: 'rp-3', type: 'kp-rook-pawn', fen: '8/3k4/1K6/8/P7/8/8/8 w - - 0 1', goal: 'win', idea: 'rookPawnShutOut', limit: 9 },
  { id: 'rp-3-b', type: 'kp-rook-pawn', fen: '8/8/8/p7/8/1k6/3K4/8 b - - 0 1', goal: 'win', idea: 'rookPawnShutOut', limit: 9 },
  { id: 'rp-4', type: 'kp-rook-pawn', fen: '8/3k4/1K6/8/P7/8/8/8 b - - 0 1', goal: 'draw', idea: 'rookPawnCorner', limit: 15 },
  { id: 'zz-1', type: 'kp-zugzwang', fen: '8/8/K7/2p5/2P5/4k3/8/8 w - - 0 1', goal: 'win', idea: 'trebuchet', limit: 14 },
  { id: 'zz-1-b', type: 'kp-zugzwang', fen: '8/8/4K3/2p5/2P5/k7/8/8 b - - 0 1', goal: 'win', idea: 'trebuchet', limit: 14 },
  { id: 'tri-1', type: 'kp-triangulation', fen: '8/3k4/2p5/2Pp4/3P1K2/8/8/8 w - - 0 1', goal: 'win', idea: 'triangulation', limit: 23 },
  { id: 'tri-1-b', type: 'kp-triangulation', fen: '8/8/8/3p1k2/2pP4/2P5/3K4/8 b - - 0 1', goal: 'win', idea: 'triangulation', limit: 23 },
  { id: 'zz-2', type: 'kp-zugzwang', fen: '8/2k5/3p4/3P4/4K3/8/8/8 w - - 0 1', goal: 'win', idea: 'correspondingSquares', limit: 14 },
  { id: 'zz-2-b', type: 'kp-zugzwang', fen: '8/8/8/4k3/3p4/3P4/2K5/8 b - - 0 1', goal: 'win', idea: 'correspondingSquares', limit: 14 },
  { id: 'zz-3', type: 'kp-zugzwang', fen: '8/4k3/3p4/3P4/2K5/8/8/8 b - - 0 1', goal: 'draw', idea: 'counterattack', limit: 15 },
  { id: 'zz-3-b', type: 'kp-zugzwang', fen: '8/8/8/2k5/3p4/3P4/4K3/8 w - - 0 1', goal: 'draw', idea: 'counterattack', limit: 15 },
  { id: 'brk-1', type: 'kp-breakthrough', fen: '8/pp6/8/PPPk4/8/8/8/7K w - - 0 1', goal: 'win', idea: 'breakthrough', limit: 18 },
  { id: 'brk-1-b', type: 'kp-breakthrough', fen: '7k/8/8/8/pppK4/8/PP6/8 b - - 0 1', goal: 'win', idea: 'breakthrough', limit: 18 },
  { id: 'phil-1', type: 'rook-philidor', fen: '3k4/7R/r7/3PK3/8/8/8/8 b - - 0 1', goal: 'draw', idea: 'philidor', limit: 15 },
  { id: 'phil-1-b', type: 'rook-philidor', fen: '8/8/8/8/3pk3/R7/7r/3K4 w - - 0 1', goal: 'draw', idea: 'philidor', limit: 15 },
  { id: 'phil-2', type: 'rook-philidor', fen: '3k4/7R/r2P4/4K3/8/8/8/8 b - - 0 1', goal: 'draw', idea: 'philidorBehind', limit: 15 },
  { id: 'phil-2-b', type: 'rook-philidor', fen: '8/8/8/8/4k3/R2p4/7r/3K4 w - - 0 1', goal: 'draw', idea: 'philidorBehind', limit: 15 },
  { id: 'back-1', type: 'rook-back-rank', fen: '1k5r/3R4/1PK5/8/8/8/8/8 b - - 0 1', goal: 'draw', idea: 'backRankDraw', limit: 15 },
  { id: 'back-1-b', type: 'rook-back-rank', fen: '8/8/8/8/8/1pk5/3r4/1K5R w - - 0 1', goal: 'draw', idea: 'backRankDraw', limit: 15 },
  { id: 'back-2', type: 'rook-back-rank', fen: '1r2k3/R7/4K3/4P3/8/8/8/8 w - - 0 1', goal: 'win', idea: 'backRankLoses', limit: 14 },
  { id: 'back-2-b', type: 'rook-back-rank', fen: '8/8/8/8/4p3/4k3/r7/1R2K3 b - - 0 1', goal: 'win', idea: 'backRankLoses', limit: 14 },
  { id: 'luc-1', type: 'rook-lucena', fen: '1K1k4/1P6/8/8/8/8/r7/2R5 w - - 0 1', goal: 'win', idea: 'lucena', limit: 12 },
  { id: 'luc-1-b', type: 'rook-lucena', fen: '2r5/R7/8/8/8/8/1p6/1k1K4 b - - 0 1', goal: 'win', idea: 'lucena', limit: 12 },
  { id: 'luc-2', type: 'rook-lucena', fen: '4k1K1/6P1/8/8/8/8/7r/5R2 w - - 0 1', goal: 'win', idea: 'lucena', limit: 12 },
  { id: 'luc-3', type: 'rook-lucena', fen: '3K4/3P1k2/8/8/8/8/2r5/4R3 w - - 0 1', goal: 'win', idea: 'lucena', limit: 9 },
  { id: 'lucrp-1', type: 'rook-rook-pawn', fen: 'K7/P2k4/8/8/8/8/1R6/2r5 b - - 0 1', goal: 'draw', idea: 'rookPawnLucenaDraw', limit: 15 },
  { id: 'lucrp-1-b', type: 'rook-rook-pawn', fen: '2R5/1r6/8/8/8/8/p2K4/k7 w - - 0 1', goal: 'draw', idea: 'rookPawnLucenaDraw', limit: 15 },
  { id: 'lucrp-2', type: 'rook-rook-pawn', fen: 'K7/P3k3/8/8/8/8/1r6/2R5 w - - 0 1', goal: 'win', idea: 'rookPawnLucenaWin', limit: 18 },
  { id: 'lucrp-2-b', type: 'rook-rook-pawn', fen: '2r5/1R6/8/8/8/8/p3K3/k7 b - - 0 1', goal: 'win', idea: 'rookPawnLucenaWin', limit: 18 },
  { id: 'cut-1', type: 'rook-cut-off', fen: 'r7/8/2k5/8/4P3/4K3/8/3R4 b - - 0 1', goal: 'draw', idea: 'cutOffOneFile', limit: 15 },
  { id: 'cut-2', type: 'rook-cut-off', fen: 'r7/8/7k/8/4P3/4K3/8/6R1 w - - 0 1', goal: 'win', idea: 'cutOffTwoFiles', limit: 24 },
  { id: 'cut-2-b', type: 'rook-cut-off', fen: '6r1/8/4k3/4p3/8/7K/8/R7 b - - 0 1', goal: 'win', idea: 'cutOffTwoFiles', limit: 24 },
  { id: 'short-1', type: 'rook-short-side', fen: '4k3/7R/3KP3/8/8/8/8/r7 b - - 0 1', goal: 'draw', idea: 'shortSide', limit: 15 },
  { id: 'short-1-b', type: 'rook-short-side', fen: 'R7/8/8/8/8/3kp3/7r/4K3 w - - 0 1', goal: 'draw', idea: 'shortSide', limit: 15 },
  { id: 'behind-1', type: 'rook-behind-pawn', fen: 'r7/7p/6k1/P7/8/6K1/7P/4R3 w - - 0 1', goal: 'win', idea: 'rookBehind', limit: 10 },
  { id: 'rfh-1', type: 'rook-two-pawns', fen: '6k1/8/R7/5P1P/6K1/8/8/1r6 b - - 0 1', goal: 'draw', idea: 'fhPawns', limit: 15 },
  { id: 'rvp-1', type: 'rook-vs-pawn', fen: '8/8/8/2K5/4k3/4p3/8/7R w - - 0 1', goal: 'win', idea: 'rookVsPawn', limit: 9 },
  { id: 'rvp-1-b', type: 'rook-vs-pawn', fen: '7r/8/4P3/4K3/2k5/8/8/8 b - - 0 1', goal: 'win', idea: 'rookVsPawn', limit: 9 },
  { id: 'rvp-2', type: 'rook-vs-pawn', fen: '8/8/8/8/1K2k3/4p3/8/7R w - - 0 1', goal: 'win', idea: 'rookVsPawn', limit: 9 },
  { id: 'rvp-3', type: 'rook-vs-pawn', fen: '7K/8/8/8/8/2k5/3p4/6R1 b - - 0 1', goal: 'draw', idea: 'rookVsPawnDraw', limit: 15 },
  { id: 'van-1', type: 'rook-vancura', fen: 'R7/6k1/P4r2/8/4K3/8/8/8 b - - 0 1', goal: 'draw', idea: 'vancura', limit: 15 },
  { id: 'van-2', type: 'rook-vancura', fen: 'R7/6k1/P7/8/3K4/8/1r6/8 b - - 0 1', goal: 'draw', idea: 'vancura', limit: 15 },
  { id: 'van-2-b', type: 'rook-vancura', fen: '8/1R6/8/3k4/8/p7/6K1/r7 w - - 0 1', goal: 'draw', idea: 'vancura', limit: 15 },
  { id: 'rvb-1', type: 'rook-vs-bishop', fen: '6bk/8/6K1/8/8/8/8/R7 b - - 0 1', goal: 'draw', idea: 'rightCorner', limit: 15 },
  { id: 'rvb-1-b', type: 'rook-vs-bishop', fen: 'r7/8/8/8/8/6k1/8/6BK w - - 0 1', goal: 'draw', idea: 'rightCorner', limit: 15 },
  { id: 'rvb-2', type: 'rook-vs-bishop', fen: '8/8/8/8/4K3/8/2R5/5b1k w - - 0 1', goal: 'win', idea: 'wrongCorner', limit: 10 },
  { id: 'rbr-1', type: 'rook-bishop-vs-rook', fen: '4k3/3r4/4K3/8/2B5/8/8/7R b - - 0 1', goal: 'draw', idea: 'secondRankDefence', limit: 25 },
  { id: 'rbr-2', type: 'rook-bishop-vs-rook', fen: '3k4/2r5/3K4/8/8/5B2/8/7R b - - 0 1', goal: 'draw', idea: 'secondRankDefence', limit: 25 },
  { id: 'rvn-1', type: 'rook-vs-knight', fen: '8/8/8/3k4/8/3n4/8/3R2K1 b - - 0 1', goal: 'draw', idea: 'knightNearKing', limit: 15 },
  { id: 'rvn-1-b', type: 'rook-vs-knight', fen: '3r2k1/8/3N4/8/3K4/8/8/8 w - - 0 1', goal: 'draw', idea: 'knightNearKing', limit: 15 },
  { id: 'qvp-1', type: 'queen-vs-pawn', fen: 'K7/1Q6/8/8/8/8/2kp4/8 w - - 0 1', goal: 'win', idea: 'queenVsPawn', limit: 35 },
  { id: 'qvp-1-b', type: 'queen-vs-pawn', fen: '8/2KP4/8/8/8/8/1q6/k7 b - - 0 1', goal: 'win', idea: 'queenVsPawn', limit: 35 },
  { id: 'qvp-2', type: 'queen-vs-pawn', fen: 'K7/8/6Q1/8/8/8/1kp5/8 b - - 0 1', goal: 'draw', idea: 'stalemateBishopPawn', limit: 15 },
  { id: 'qvp-4', type: 'queen-vs-pawn', fen: '8/8/8/8/8/4K3/1kp5/3Q4 w - - 0 1', goal: 'win', idea: 'queenVsPawnKing', limit: 7 },
  { id: 'qvp-5', type: 'queen-vs-pawn', fen: '8/8/6Q1/8/4K3/8/p7/1k6 w - - 0 1', goal: 'win', idea: 'queenVsRookPawnKing', limit: 11 },
  { id: 'qvp-3', type: 'queen-vs-pawn', fen: '8/8/8/6K1/8/8/p5Q1/1k6 b - - 0 1', goal: 'draw', idea: 'stalemateRookPawn', limit: 15 },
  { id: 'qvp-3-b', type: 'queen-vs-pawn', fen: '1K6/P5q1/8/8/6k1/8/8/8 w - - 0 1', goal: 'draw', idea: 'stalemateRookPawn', limit: 15 },
  { id: 'qvr-1', type: 'queen-vs-rook', fen: '1k6/1r6/2K5/Q7/8/8/8/8 w - - 0 1', goal: 'win', idea: 'philidorQueen', limit: 12 },
  { id: 'wb-1', type: 'bishop-wrong-rook-pawn', fen: '8/3k4/8/P1B5/8/2K5/8/8 b - - 0 1', goal: 'draw', idea: 'wrongBishop', limit: 15 },
  { id: 'wb-1-b', type: 'bishop-wrong-rook-pawn', fen: '8/8/2k5/8/p1b5/8/3K4/8 w - - 0 1', goal: 'draw', idea: 'wrongBishop', limit: 15 },
  { id: 'wb-2', type: 'bishop-wrong-rook-pawn', fen: '8/4k3/8/7P/4B3/5K2/8/8 b - - 0 1', goal: 'draw', idea: 'wrongBishop', limit: 15 },
  { id: 'ocb-1', type: 'opposite-bishops', fen: '8/4k3/8/4PP2/2K5/8/3B4/7b b - - 0 1', goal: 'draw', idea: 'oppositeBishops', limit: 15 },
  { id: 'ocb-1-b', type: 'opposite-bishops', fen: '7B/3b4/8/2k5/4pp2/8/4K3/8 w - - 0 1', goal: 'draw', idea: 'oppositeBishops', limit: 15 },
  { id: 'sb-1', type: 'same-bishops', fen: '8/K7/1P6/8/8/4B3/7b/5k2 w - - 0 1', goal: 'win', idea: 'sameBishops', limit: 11 },
  { id: 'nvp-1', type: 'knight-vs-pawn', fen: '7K/8/8/8/6N1/8/2kp4/8 w - - 0 1', goal: 'draw', idea: 'knightVsPawn', limit: 15 },
  { id: 'nvp-1-b', type: 'knight-vs-pawn', fen: '8/2KP4/8/6n1/8/8/8/7k b - - 0 1', goal: 'draw', idea: 'knightVsPawn', limit: 15 },
  { id: 'nrp-1', type: 'knight-rook-pawn', fen: '8/P1k5/8/1N6/8/8/8/5K2 b - - 0 1', goal: 'draw', idea: 'knightRookPawn', limit: 15 },
  { id: 'nrp-1-b', type: 'knight-rook-pawn', fen: '5k2/8/8/8/1n6/8/p1K5/8 w - - 0 1', goal: 'draw', idea: 'knightRookPawn', limit: 15 },
  { id: 'bvp-1', type: 'bishop-vs-pawns', fen: '4k3/7B/8/8/7K/1p3p2/8/8 w - - 0 1', goal: 'draw', idea: 'bishopVsPawns', limit: 15 },
  { id: 'bb-1', type: 'two-bishops-mate', fen: '8/8/3k4/8/8/8/8/2B1KB2 w - - 0 1', goal: 'win', idea: 'twoBishops', limit: 24 },
  { id: 'bb-1-b', type: 'two-bishops-mate', fen: '2b1kb2/8/8/8/8/3K4/8/8 b - - 0 1', goal: 'win', idea: 'twoBishops', limit: 24 },
  { id: 'bb-2', type: 'two-bishops-mate', fen: '7k/8/5K2/8/8/8/8/2B2B2 w - - 0 1', goal: 'win', idea: 'twoBishops', limit: 7 },
  { id: 'bn-1', type: 'bishop-knight-mate', fen: '8/8/8/4k3/8/8/8/1N2KB2 w - - 0 1', goal: 'win', idea: 'bishopKnight', limit: 45 },
  { id: 'bn-2', type: 'bishop-knight-mate', fen: '7k/8/5K2/8/8/8/8/3BN3 w - - 0 1', goal: 'win', idea: 'bishopKnight', limit: 33 },
  { id: 'bn-2-b', type: 'bishop-knight-mate', fen: '3bn3/8/8/8/8/5k2/8/7K b - - 0 1', goal: 'win', idea: 'bishopKnight', limit: 33 },
];
