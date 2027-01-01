/** Where the calm review stops: your mistakes that cost something, or the inaccuracies when there is nothing worse. */
export function calmPlies(flagged: { ply: number; cls?: string }[]): number[] {
  const bad = flagged.filter((m) => m.cls !== 'inaccuracy');
  return (bad.length ? bad : flagged).map((m) => m.ply);
}
