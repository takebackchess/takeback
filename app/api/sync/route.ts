import { currentUser } from '@/lib/server/session';
import { deleteData, getData, getLichessToken, setData, storeConfigured } from '@/lib/server/store';
import { revokeLichessToken } from '@/lib/server/oauth';
import { MAX_SYNC_CHARS } from '@/lib/server/oauth';

export const maxDuration = 10;


const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function who(req: Request) {
  if (!storeConfigured()) return { error: json({ error: 'unavailable' }, 503) };
  const user = await currentUser(req);
  if (!user) return { error: json({ error: 'signin' }, 401) };
  // a page signed in as someone else before another tab signed in again must not write into this account
  const expected = req.headers.get('x-sync-account');
  return expected && expected !== user.id ? { error: json({ error: 'account' }, 409) } : { user };
}

// Your synced data: { v: database version, at: ISO time, z: base64 gzip of the backup tables }. The server
// checks the shape and size only; it never reads your games.
export async function GET(req: Request) {
  const w = await who(req);
  if (w.error) return w.error;
  try {
    const raw = await getData(w.user.id);
    return json(raw ? JSON.parse(raw) : null);
  } catch {
    return json({ error: 'store' }, 502);
  }
}

export async function PUT(req: Request) {
  const w = await who(req);
  if (w.error) return w.error;
  const text = await req.text();
  if (text.length > MAX_SYNC_CHARS + 200) return json({ error: 'size' }, 413);
  let d: { v?: unknown; at?: unknown; z?: unknown } | null;
  try { d = JSON.parse(text); } catch { return json({ error: 'shape' }, 400); }
  if (typeof d?.v !== 'number' || typeof d.at !== 'string' || typeof d.z !== 'string' || !/^[A-Za-z0-9+/=]*$/.test(d.z) || Number.isNaN(Date.parse(d.at)))
    return json({ error: 'shape' }, 400);
  // The copy this upload was merged from must still be the one here, or another device's upload since would be lost (177).
  // An app from before this check sends no base, and a store that doesn't answer stops no upload: both as it was.
  // shortcut: read and write are two commands, so two uploads in the same instant can still cross; the later device's
  // next sync mends it. A script in the store (EVAL) would close that, and save reading the whole copy
  const base = req.headers.get('x-sync-base');
  if (base !== null) {
    const held = await getData(w.user.id).then((raw) => (raw ? (JSON.parse(raw) as { at?: string }).at ?? '' : '')).catch(() => base);
    if (held !== base) return json({ error: 'changed' }, 412);
  }
  try {
    await setData(w.user.id, JSON.stringify({ v: d.v, at: d.at, z: d.z }));
    return json({ ok: true, at: d.at });
  } catch {
    return json({ error: 'store' }, 502);
  }
}

/** Deletes everything synced for you; this device keeps its own copy. */
export async function DELETE(req: Request) {
  const w = await who(req);
  if (w.error) return w.error;
  try {
    const token = await getLichessToken(w.user.id).catch(() => null);
    await deleteData(w.user.id); // the sync data and the kept Lichess token
    if (token) revokeLichessToken(token);
    return new Response(null, { status: 204 });
  } catch {
    return json({ error: 'store' }, 502);
  }
}
