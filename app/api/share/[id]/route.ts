import { currentUser } from '@/lib/server/session';
import { deleteShare, getLinks, getShare, removeLink, storeConfigured } from '@/lib/server/store';
import { cleanSnapshot, LINK_ID as ID } from '@/lib/share/snapshot';

export const maxDuration = 10;

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });

/** A link's content, for anyone with the link: its kind, when it was made, and the data. Never the owner. */
export async function GET(_req: Request, ctx: RouteContext<'/api/share/[id]'>) {
  const { id } = await ctx.params;
  if (!storeConfigured()) return json({ error: 'unavailable' }, 503);
  if (!ID.test(id)) return json({ error: 'expired' }, 404);
  try {
    const rec = await getShare(id);
    // profiles stored before 2026-12-25 hold their homework's link ids: checked again here, they go out without them
    return rec ? json({ kind: rec.kind, at: rec.at, data: rec.kind === 'profile' ? cleanSnapshot(rec.data) : rec.data }) : json({ error: 'expired' }, 404); // never cached: revoked means gone
  } catch {
    return json({ error: 'store' }, 502);
  }
}

/** Revokes one of your links. Someone else's (another account signed in in another tab) says so, and stays. */
export async function DELETE(req: Request, ctx: RouteContext<'/api/share/[id]'>) {
  const { id } = await ctx.params;
  if (!storeConfigured()) return json({ error: 'unavailable' }, 503);
  const user = await currentUser(req);
  if (!user) return json({ error: 'signin' }, 401);
  if (!ID.test(id)) return json({ error: 'expired' }, 404);
  try {
    const [rec, links] = await Promise.all([getShare(id), getLinks(user.id, 0)]);
    const listed = links.some((l) => l.id === id);
    if (rec && rec.owner !== user.id) return json({ error: 'account' }, 403);
    if (!rec && !listed) return json({ error: 'expired' }, 404);
    if (rec) await deleteShare(id);
    if (listed) await removeLink(user.id, id);
    return new Response(null, { status: 204 });
  } catch {
    return json({ error: 'store' }, 502);
  }
}
