import { currentUser } from '@/lib/server/session';
import { addLink, countCreation, getLinks, MAX_CREATES_PER_DAY, putShare, removeLink, storeConfigured, type LinkKind } from '@/lib/server/store';
import { cleanSnapshot, MAX_HOMEWORK_LINKS, MAX_LINKS, SHARE_MAX_CHARS } from '@/lib/share/snapshot';
import { cleanHomework, HOMEWORK_MAX_CHARS } from '@/lib/share/homework';

export const maxDuration = 10;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const CAP: Record<LinkKind, number> = { profile: SHARE_MAX_CHARS, homework: HOMEWORK_MAX_CHARS };
/** Live links per account, per kind: a coach sets far more homework than a player shares snapshots. */
const LIVE: Record<LinkKind, number> = { profile: MAX_LINKS, homework: MAX_HOMEWORK_LINKS };
/** Your live links of one kind; reading them prunes expired ones. */
const live = async (userId: string, kind: LinkKind, now: number) => (await getLinks(userId, now)).filter((l) => l.kind === kind).length;

async function who(req: Request) {
  if (!storeConfigured()) return { error: json({ error: 'unavailable' }, 503) };
  const user = await currentUser(req);
  return user ? { user } : { error: json({ error: 'signin' }, 401) };
}

/** 128 random bits, base64url: 22 characters. */
const newId = () => Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url');

/** Your live links, newest first. */
export async function GET(req: Request) {
  const w = await who(req);
  if (w.error) return w.error;
  try {
    return json({ links: (await getLinks(w.user.id, Date.now())).reverse() });
  } catch {
    return json({ error: 'store' }, 502);
  }
}

/** Makes a link: { kind: 'profile', data: Snapshot } or { kind: 'homework', data: Homework }. Only the fields
 *  lib/share checks are kept; the rest is dropped, never stored. */
export async function POST(req: Request) {
  const w = await who(req);
  if (w.error) return w.error;
  // JSON only: a cross-site form can't send it without a preflight
  if (!req.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'shape' }, 415);
  const TOO_BIG = HOMEWORK_MAX_CHARS + 1000;
  if (Number(req.headers.get('content-length')) > TOO_BIG) return json({ error: 'size' }, 413); // before reading it
  const now = Date.now();
  try {
    // the day's count comes before the body is read, so a rejected request still counts
    if ((await countCreation(w.user.id, now)) > MAX_CREATES_PER_DAY) return json({ error: 'rate' }, 429);
  } catch {
    return json({ error: 'store' }, 502);
  }
  const body = await req.text();
  if (body.length > TOO_BIG) return json({ error: 'size' }, 413);
  let raw: { kind?: unknown; data?: unknown };
  try { raw = JSON.parse(body); } catch { return json({ error: 'shape' }, 400); }
  const kind = raw?.kind;
  if (kind !== 'profile' && kind !== 'homework') return json({ error: 'shape' }, 400);
  try {
    if ((await live(w.user.id, kind, now)) >= LIVE[kind]) return json({ error: 'cap' }, 409); // before the replay
  } catch {
    return json({ error: 'store' }, 502);
  }
  const data = kind === 'profile' ? cleanSnapshot(raw.data) : cleanHomework(raw.data);
  if (!data) return json({ error: 'shape' }, 400);
  if (JSON.stringify(data).length > CAP[kind]) return json({ error: 'size' }, 413);
  try {
    const id = newId();
    const title = 'title' in data ? data.title : data.name;
    // listed before it exists, so no link is ever unlisted (and so unrevocable); the cap is checked after the write,
    // so two requests at once can't both slip under it
    await addLink(w.user.id, { id, kind, at: now, ...(title ? { title } : {}) });
    if ((await live(w.user.id, kind, now)) > LIVE[kind]) {
      await removeLink(w.user.id, id);
      return json({ error: 'cap' }, 409);
    }
    if (!(await putShare(id, { owner: w.user.id, kind, at: now, data }))) {
      await removeLink(w.user.id, id);
      return json({ error: 'store' }, 502);
    }
    return json({ id, at: now }, 201);
  } catch {
    return json({ error: 'store' }, 502);
  }
}
