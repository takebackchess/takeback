/** The opponent's rating from the PGN's WhiteElo/BlackElo header (the side you didn't play); undefined when absent or not a number. */
export function opponentElo(pgn: string, userColor: 'white' | 'black'): number | undefined {
  const tag = userColor === 'white' ? 'BlackElo' : 'WhiteElo';
  const v = new RegExp(`\\[${tag} "\\s*(\\d+)\\s*"\\]`).exec(pgn)?.[1];
  return v ? Number(v) : undefined;
}
