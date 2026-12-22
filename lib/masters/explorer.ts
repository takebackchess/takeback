import { db } from '@/lib/db';
import type { ExplorerResult } from '@/lib/types';
import { getToken, tokenVersion } from '@/lib/masters/token';

export class TokenMissing extends Error {}
/** The token kept from "Sign in with Lichess" stopped working; the server has dropped it. A TokenMissing from now on. */
export class SignInExpired extends TokenMissing {}
export class TokenRejected extends Error {}
export class RateLimited extends Error {}

export const explorerKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** The Lichess database (not the masters') filtered to these rating buckets and speeds. */
export type Filter = { ratings: number[]; speeds: string[] };
export const FRESH_MS = 7 * 864e5; // a filtered answer is asked again after a week; masters' answers are kept
const keyOf = (fen: string, q?: Filter) => (q ? `lichess ${q.ratings.join(',')} ${q.speeds.join(',')} ${explorerKey(fen)}` : explorerKey(fen));
const query = (fen: string, q?: Filter) =>
  `/api/explorer?${q ? `db=lichess&ratings=${q.ratings.join(',')}&speeds=${q.speeds.join(',')}&` : ''}fen=${encodeURIComponent(fen)}`;

interface Deps { fetch?: typeof fetch; now?: () => number; sleep?: (ms: number) => Promise<void>; signedIn?: () => Promise<boolean> }

// throws when the check itself fails (offline, 5xx), so the explorer asks again rather than keep a false "no"
const signedInNow = () => fetch('/api/auth/session', { cache: 'no-store' })
  .then((r) => { if (!r.ok) throw new Error(`session ${r.status}`); return r.json() as Promise<{ user?: unknown }>; })
  .then((s) => !!s?.user);

export function createExplorer(deps: Deps = {}) {
  const doFetch = deps.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let chain: Promise<unknown> = Promise.resolve();
  let last = -Infinity;
  let rejectedAt: number | undefined; // token version that Lichess rejected
  let session: Promise<boolean> | undefined; // asked once (signing in reloads the page); a failed check is asked again

  const signedIn = () => (session ??= (deps.signedIn ?? signedInNow)().catch(() => { session = undefined; return false; }));

  const cached = async (fen: string, q?: Filter) => {
    const row = await db.explorer.get(keyOf(fen, q));
    return row && (!q || now() - row.at < FRESH_MS) ? row.data : undefined;
  };

  // No pasted token: the server uses the one from "Sign in with Lichess", or answers 401 { error: 'token' }.
  async function fetchOnce(fen: string, token: string | undefined, q?: Filter): Promise<Response> {
    const wait = last + 1000 - now();
    if (wait > 0) await sleep(wait);
    last = now();
    return doFetch(query(fen, q), token ? { headers: { 'X-Lichess-Token': token } } : {});
  }

  async function network(fen: string, q?: Filter): Promise<ExplorerResult> {
    const hit = await cached(fen, q); // an earlier queued call may have filled it
    if (hit) return hit;
    const token = await getToken();
    // the Lichess database with no pasted token and nobody signed in: the server could only answer 401 (the masters'
    // database needs no token)
    if (q && !token && !(await signedIn())) throw new TokenMissing('No Lichess token');
    const v = tokenVersion();
    if (rejectedAt === v) throw new TokenRejected('Lichess rejected the token');
    let res = await fetchOnce(fen, token, q);
    if (res.status === 429) {
      api.onPause?.(60000);
      await sleep(60000);
      res = await fetchOnce(fen, token, q);
      if (res.status === 429) throw new RateLimited('Lichess asked us to slow down');
    }
    if (res.status === 401) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (body.error === 'token') throw new TokenMissing('No Lichess token');
      if (body.error === 'signin') throw new SignInExpired('Sign in with Lichess again');
      rejectedAt = v;
      throw new TokenRejected('Lichess rejected the token');
    }
    if (!res.ok) throw new Error(`Explorer failed (${res.status})`);
    const data = (await res.json()) as ExplorerResult;
    await db.explorer.put({ fen: keyOf(fen, q), data, at: now() });
    return data;
  }

  const api: {
    lookup(fen: string, q?: Filter): Promise<ExplorerResult>;
    cached(fen: string, q?: Filter): Promise<ExplorerResult | undefined>;
    onPause?: (ms: number) => void;
    holdPause(fn: (ms: number) => void): () => void;
  } = {
    cached,
    /** Sets onPause; the release clears it only if no later run has replaced it since. */
    holdPause(fn) {
      api.onPause = fn;
      return () => { if (api.onPause === fn) api.onPause = undefined; };
    },
    async lookup(fen, q) {
      const hit = await cached(fen, q);
      if (hit) return hit;
      const run = chain.then(() => network(fen, q));
      chain = run.catch(() => undefined);
      return run;
    },
  };
  return api;
}

// No IndexedDB access at import time, so server components may import this.
export const explorer = createExplorer();
