import { LINK_DAYS } from '@/lib/share/snapshot';

// Upstash Redis over its REST API (no client library). The Vercel Marketplace integration sets KV_REST_API_*;
// a direct Upstash database sets UPSTASH_REDIS_REST_*.

const url = () => process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL ?? '';
export const storeToken = () => process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? '';

export const storeConfigured = () => !!(url() && storeToken());

async function redis(cmd: (string | number)[]): Promise<unknown> {
  const r = await fetch(url(), {
    method: 'POST',
    headers: { Authorization: `Bearer ${storeToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`store ${r.status}`);
  const d = (await r.json()) as { result?: unknown; error?: string };
  if (d.error) throw new Error(`store ${d.error}`);
  return d.result;
}

const k = (userId: string) => `blindspot:sync:${userId}`;
const tk = (userId: string) => `blindspot:lichess-token:${userId}`;
export const getData = async (userId: string) => {
  const v = await redis(['GET', k(userId)]);
  return typeof v === 'string' ? v : null;
};
export const setData = (userId: string, value: string) => redis(['SET', k(userId), value]);
/** Everything kept for you: the synced data, the Lichess token kept from signing in, and every share or homework link
 *  you made with its index. */
export async function deleteData(userId: string) {
  const ids = Object.keys(await readIndex(userId));
  return redis(['DEL', k(userId), tk(userId), ik(userId), ...ids.map(sk)]);
}

// The Lichess token from "Sign in with Lichess" (no scopes): kept here, server side, so the explorer proxy can
// use it; it is never sent to the browser. One per account, shared by the account's devices.
export const getLichessToken = async (userId: string) => {
  const v = await redis(['GET', tk(userId)]);
  return typeof v === 'string' && v ? v : null;
};
export const setLichessToken = (userId: string, token: string, ttlS: number) => redis(['SET', tk(userId), token, 'EX', ttlS]);
export const deleteLichessToken = (userId: string) => redis(['DEL', tk(userId)]);

// Share and homework links (T31). A link is `blindspot:share:<id>`, the id 128 random bits, holding
// { owner, kind, at, data } for SHARE_TTL_S. Each user's links are a hash, `blindspot:links:<userId>`, one field per
// id (single-field writes, so concurrent requests never lose each other's entries), refreshed to the same lifetime on
// every new link. Creations are counted per user and UTC day in `blindspot:linkrate:...`.
export { MAX_CREATES_PER_DAY, MAX_LINKS } from '@/lib/share/snapshot';
export const SHARE_TTL_S = LINK_DAYS * 24 * 3600;
export type LinkKind = 'profile' | 'homework';
export type LinkEntry = { id: string; kind: LinkKind; at: number; title?: string };
export type LinkRecord = { owner: string; kind: LinkKind; at: number; data: unknown };

const sk = (id: string) => `blindspot:share:${id}`;
const ik = (userId: string) => `blindspot:links:${userId}`;

export async function getShare(id: string): Promise<LinkRecord | null> {
  const v = await redis(['GET', sk(id)]);
  if (typeof v !== 'string') return null;
  try { return JSON.parse(v) as LinkRecord; } catch { return null; }
}
/** NX: an id is never reused, even in the unlikely event of a clash. */
export const putShare = async (id: string, rec: LinkRecord) => (await redis(['SET', sk(id), JSON.stringify(rec), 'EX', SHARE_TTL_S, 'NX'])) === 'OK';
export const deleteShare = (id: string) => redis(['DEL', sk(id)]);

/** The index as id -> entry. An index from before it was a hash (one JSON string) is moved into a hash first. */
async function readIndex(userId: string): Promise<Record<string, Omit<LinkEntry, 'id'>>> {
  let flat: unknown;
  try {
    flat = await redis(['HGETALL', ik(userId)]);
  } catch (e) {
    if (!String(e).includes('WRONGTYPE')) throw e;
    const old = await redis(['GET', ik(userId)]);
    let list: LinkEntry[] = [];
    try { list = JSON.parse(String(old)) as LinkEntry[]; } catch { /* unreadable: nothing to keep */ }
    await redis(['DEL', ik(userId)]);
    for (const l of Array.isArray(list) ? list : []) if (l && typeof l.id === 'string') await addLink(userId, l);
    flat = await redis(['HGETALL', ik(userId)]);
  }
  const out: Record<string, Omit<LinkEntry, 'id'>> = {};
  const a = Array.isArray(flat) ? flat : [];
  for (let i = 0; i + 1 < a.length; i += 2) {
    try { out[String(a[i])] = JSON.parse(String(a[i + 1])); } catch { out[String(a[i])] = { kind: 'profile', at: 0 }; } // still deletable
  }
  return out;
}

/** Your links still alive at `now`, oldest first; expired ones are dropped from the index on the way (0: all). */
export async function getLinks(userId: string, now: number): Promise<LinkEntry[]> {
  const all = Object.entries(await readIndex(userId)).map(([id, e]) => ({ ...e, id }));
  const dead = now ? all.filter((l) => !(l.at + SHARE_TTL_S * 1000 > now)) : [];
  if (dead.length) await redis(['HDEL', ik(userId), ...dead.map((l) => l.id)]);
  return all.filter((l) => !dead.includes(l)).sort((a, b) => a.at - b.at);
}
/** Adds one entry and returns how many the index holds now. */
export async function addLink(userId: string, l: LinkEntry): Promise<number> {
  const { id, ...e } = l;
  await redis(['HSET', ik(userId), id, JSON.stringify(e)]);
  await redis(['EXPIRE', ik(userId), SHARE_TTL_S]);
  return Number(await redis(['HLEN', ik(userId)]));
}
export const removeLink = (userId: string, id: string) => redis(['HDEL', ik(userId), id]);

/** Counts one creation for the user today (UTC) and returns the count so far. The counter is made with its expiry in
 *  one command, so it can never outlive the day. */
export async function countCreation(userId: string, now: number): Promise<number> {
  const key = `blindspot:linkrate:${userId}:${new Date(now).toISOString().slice(0, 10)}`;
  await redis(['SET', key, 0, 'EX', 24 * 3600, 'NX']);
  return Number(await redis(['INCR', key]));
}

// Tester feedback (app/api/feedback): one JSON record per message in the list `feedback`, newest first, the newest
// FEEDBACK_KEEP kept. Read it with scripts/read-feedback.mjs. Sends are counted per IP and UTC hour.
export const FEEDBACK_KEY = 'feedback';
export const FEEDBACK_KEEP = 2000;
export async function addFeedback(record: string) {
  await redis(['LPUSH', FEEDBACK_KEY, record]);
  await redis(['LTRIM', FEEDBACK_KEY, 0, FEEDBACK_KEEP - 1]);
}
/** Counts one send from this IP in the current UTC hour and returns the count so far. */
export async function countFeedback(ip: string, now: number): Promise<number> {
  const key = `blindspot:feedbackrate:${ip}:${new Date(now).toISOString().slice(0, 13)}`;
  await redis(['SET', key, 0, 'EX', 3600, 'NX']);
  return Number(await redis(['INCR', key]));
}

// Daily totals (app/api/count): one hash per deployment kind and UTC day, so previews stay out of the live figures.
// Read them with scripts/read-counts.mjs.
export const addCount = (what: string, now: number) =>
  redis(['HINCRBY', `blindspot:count:${process.env.VERCEL_ENV ?? 'local'}:${new Date(now).toISOString().slice(0, 10)}`, what, 1]);
