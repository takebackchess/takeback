// What an import form may send, checked in the browser before anything is fetched. The game proxies
// (app/api/lichess/games, app/api/chesscom/games) apply the same username rules, so the two never disagree.
export const USERNAME = {
  lichess: { min: 2, max: 30 },
  chesscom: { min: 3, max: 25 },
} as const;
export type Site = keyof typeof USERNAME;

/** What each Lichess game should carry, asked for directly and by the proxy alike. */
export const LICHESS_FIELDS = { evals: 'true', clocks: 'true', opening: 'true', pgnInJson: 'true' };

/** Letters, digits, _ and -, within the site's length. */
export const validUsername = (site: Site, name: string) =>
  new RegExp(`^[A-Za-z0-9_-]{${USERNAME[site].min},${USERNAME[site].max}}$`).test(name);

/** The problem with an import's fields, or null: a bad username first, then a "Since" date after "Until" (both
 *  yyyy-mm-dd, so they compare as text). */
export function importProblem(site: Site, username: string, since: string, until: string): 'username' | 'range' | null {
  if (!validUsername(site, username)) return 'username';
  if (since && until && since > until) return 'range';
  return null;
}
