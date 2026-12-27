// Otto's week: seven days of five panels. A panel is five by five squares cut out of a real board, with every piece on it inside
// the cut, so nothing outside can surprise anyone. White moves. story.test.ts and scripts/verify-otto.mjs prove each answer.
// The words are otto.<day>.<panel>.{cap,ask,say,learn} in the message files.
export type OttoPanel = {
  at: string; // the lower left square of the cut
  pos: string; // `wPe4`: colour, piece, square; Otto first
  best: string;
  who: string; // the piece that speaks when it is done
  beams?: string[]; // attacks to show then, from and to
};

/** Otto is the first piece of every panel. */
export const WEEK: OttoPanel[][] = [
  [ // 1 Otto alone
    { at: 'c3', pos: 'wPe4 wKg4 bNd5 bKg7', best: 'e4d5', who: 'd5' },
    { at: 'c3', pos: 'wPd5 wKg4 bNc7 bNe7 bKg7', best: 'd5d6', who: 'd6', beams: ['d6c7', 'd6e7'] },
    { at: 'c4', pos: 'wPd6 wKg4 bNc7 bNe7 bKf8', best: 'd6c7', who: 'c7' },
    { at: 'c4', pos: 'wPc7 wKg4 bNd5 bKf8', best: 'c7c8', who: 'c8' },
    { at: 'd4', pos: 'wQd4 wKf4 bKg8 bPf7 bPg7 bPh7', best: 'd4d8', who: 'd8' },
  ],
  [ // 2 the bishop
    { at: 'c3', pos: 'wPc4 wBg3 wKg4 bNd6 bKf7', best: 'g3d6', who: 'd6' },
    { at: 'c3', pos: 'wPd3 wBc3 wKe4 bRg3 bKc7', best: 'c3e5', who: 'e5', beams: ['e5c7', 'e5g3'] },
    { at: 'c3', pos: 'wPd3 wBg3 wKe3 bNe5 bPf6 bKc7', best: 'd3d4', who: 'd4', beams: ['d4e5'] },
    { at: 'c4', pos: 'wPd7 wBc4 wKg5 bRe8 bKg7', best: 'd7e8', who: 'e8' },
    { at: 'd4', pos: 'wQh5 wBe4 wKg4 bKg8 bRf8 bPf7 bPg7', best: 'h5h7', who: 'h7', beams: ['e4h7'] },
  ],
  [ // 3 the knight
    { at: 'c3', pos: 'wPc4 wNd4 wKg3 bBe6 bKg7', best: 'd4e6', who: 'e6' },
    { at: 'c4', pos: 'wPe5 wNd5 wKg5 bKg8 bQe8', best: 'd5f6', who: 'f6', beams: ['f6g8', 'f6e8'] },
    { at: 'c3', pos: 'wPe4 wKc3 wNf5 bRg3 bKc7', best: 'f5g3', who: 'g3' },
    { at: 'c4', pos: 'wPd5 wRe4 wNe5 wKc4 bKe8 bQg6 bPf7', best: 'e5g6', who: 'e4', beams: ['e4e8'] },
    { at: 'd4', pos: 'wPf5 wNe5 wKf4 bKh8 bRg8 bPg7 bPh7', best: 'e5f7', who: 'f7', beams: ['f7h8'] },
  ],
  [ // 4 the rook
    { at: 'c3', pos: 'wPe4 wRc3 wKc5 bNg3 bKg7', best: 'c3g3', who: 'g3' },
    { at: 'c3', pos: 'wPg5 wKc6 wRc3 bKe5 bQe7', best: 'c3e3', who: 'e3', beams: ['e3e5'] },
    { at: 'c4', pos: 'wPd7 wRd8 wKg5 bKg7 bRc7', best: 'd8g8', who: 'g8' },
    { at: 'c3', pos: 'wPd3 wRc4 wKg4 bKe7 bQe5', best: 'c4e4', who: 'e4', beams: ['e4e5'] },
    { at: 'c4', pos: 'wPe4 wRc7 wRg6 wKd4 bKe8', best: 'g6g8', who: 'g8', beams: ['g8e8'] },
  ],
  [ // 5 the king
    { at: 'c3', pos: 'wPg4 wKe4 bRe5 bKg7', best: 'e4e5', who: 'e5' },
    { at: 'c3', pos: 'wPc4 wKe4 bRe7 bRd6 bPg6 bPg5 bKc7', best: 'e4f3', who: 'f3' },
    { at: 'c4', pos: 'wPc5 wKg4 bKg6', best: 'c5c6', who: 'c6' },
    { at: 'c3', pos: 'wPe5 wKf3 bNg6 bKc7', best: 'f3e4', who: 'e4', beams: ['g6e5'] },
    { at: 'd4', pos: 'wPe5 wRd4 wKg6 bKg8', best: 'd4d8', who: 'g6', beams: ['d8g8'] },
  ],
  [ // 6 the queen
    { at: 'c4', pos: 'wQd5 wKc4 bQg5 bKf8', best: 'd5g5', who: 'g5' },
    { at: 'c4', pos: 'wQf6 wKf4 bKg8 bRc7', best: 'f6d8', who: 'd8', beams: ['d8g8', 'd8c7'] },
    { at: 'd4', pos: 'wQe4 wKd4 bRe6 bNh4 bKg7 bPf7 bPg6 bPh7', best: 'e4h4', who: 'h4' },
    { at: 'd4', pos: 'wQd4 wKe5 bQg4 bKg8 bPf7 bPg7 bPh7', best: 'd4d8', who: 'd8' },
    { at: 'd4', pos: 'wQh6 wPf6 wKe4 bKg8 bPf7 bPh7', best: 'h6g7', who: 'g7', beams: ['f6g7'] },
  ],
  [ // 7 everybody
    { at: 'c3', pos: 'wPe4 wKd4 bKd6 bRf6', best: 'e4e5', who: 'e5', beams: ['e5d6', 'e5f6'] },
    { at: 'c3', pos: 'wPd4 wBc3 wKg3 bKg7 bRe6', best: 'd4d5', who: 'd5', beams: ['c3g7', 'd5e6'] },
    { at: 'c3', pos: 'wPe3 wBf3 wKg3 bKf5 bQd7', best: 'f3g4', who: 'g4', beams: ['g4f5'] },
    { at: 'd4', pos: 'wPe7 wRe4 wKd4 bNe6 bKg8 bPf7 bPg7 bPh7', best: 'e4e6', who: 'e6' },
    { at: 'd4', pos: 'wPe7 wKd4 bKg8 bPe6 bPg7 bPh7', best: 'e7e8', who: 'e8' },
  ],
];
