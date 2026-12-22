export type Strategy = 'bypass' | 'network-first' | 'cache-first';

// public/sw.js keeps a copy of this function body (a worker can't import TS); route.test.ts checks they match.
// BEGIN route
export function route(url: URL, method: string, mode: string): Strategy {
  if (method !== 'GET' || url.origin !== location.origin) return 'bypass';
  const p = url.pathname;
  if (p === '/sw.js' || p.startsWith('/api/')) return 'bypass';
  // A malformed address (/games/%) is refused by the host with a protocol error, which would look like being offline.
  try { decodeURIComponent(p); } catch { return 'bypass'; }
  // Small files that change with a deploy: fresh online, the cached copy offline.
  if (p === '/puzzles/index.json' || p === '/memory/real.json' || p === '/masters/classics.json' || /^\/masters\/lessons\/[^/]+\.json$/.test(p)) return 'network-first';
  if (
    p.startsWith('/_next/static/') ||
    p.startsWith('/engine/') ||
    /^\/puzzles\/.+\.json$/.test(p) ||
    /^\/(memory|masters)\/[^/]+\.json$/.test(p)
  ) return 'cache-first';
  if (mode === 'navigate') return 'network-first';
  return 'bypass';
}
// END route

/**
 * How a successful online navigation to `path` refreshes the cached game shell (/games/_, which serves every game
 * offline): a game page's own response is the shell ('response'); after a deploy (a re-cached page named new assets)
 * the shell is fetched again ('fetch'), so offline game pages never boot an old build against a newer database.
 */
// BEGIN shellRefresh
export function shellRefresh(path: string, deployed: boolean, locales: readonly string[]): 'response' | 'fetch' | null {
  const first = path.split('/')[1];
  const rest = locales.includes(first) ? path.slice(first.length + 1) : path;
  if (/^\/games\/[^/]+$/.test(rest) && rest !== '/games/_') return 'response';
  return deployed ? 'fetch' : null;
}
// END shellRefresh

/** The worker script to register: the installed one when there is one, so a language switch doesn't reinstall it. */
export const workerUrl = (installed: string | undefined, locale: string) => installed ?? `/sw.js?locale=${locale}`;
