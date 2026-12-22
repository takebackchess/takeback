import { currentUser } from '@/lib/server/session';
import { deleteShare, getLinks, getShare, removeLink, storeConfigured } from '@/lib/server/store';
import { LINK_ID as ID } from '@/lib/share/snapshot';

export const maxDuration = 10;

const json = (body: unknown, status = 200, cache = 'no-store') =>
  Response.json(body, { status, headers: { 'Cache-Control': cache, 'X-Robots-Tag': 'noindex' } });
// GET answers may sit in the CDN for a minute: a revoked link can show that long.
const CACHED = 'public, s-maxage=60';

/** A link's content, for anyone with the link: its kind, when it was made, and the data. Never the owner. */
export async function GET(_req: Request, ctx: RouteContext<'/api/share/[id]'>) {
  const { id } = await ctx.params;
  if (!storeConfigured()) return json({ error: 'unavailable' }, 503);
  if (!ID.test(id)) return json({ error: 'expired' }, 404, CACHED);
  try {
    const rec = await getShare(id);
    return rec ? json({ kind: rec.kind, at: rec.at, data: rec.data }, 200, CACHED) : json({ error: 'expired' }, 404); // a miss isn't cached: a link just made must open
  } catch {
    return json({ error: 'store' }, 502);
  }
}

/** Revokes one of your links. Someone else's link answers as if it didn't exist, and stays. */
export async function DELETE(req: Request, ctx: RouteContext<'/api/share/[id]'>) {
  const { id } = await ctx.params;
  if (!storeConfigured()) return json({ error: 'unavailable' }, 503);
  const user = await currentUser(req);
  if (!user) return json({ error: 'signin' }, 401);
  if (!ID.test(id)) return json({ error: 'expired' }, 404);
  try {
    const [rec, links] = await Promise.all([getShare(id), getLinks(user.id, 0)]);
    const listed = links.some((l) => l.id === id);
    if (rec ? rec.owner !== user.id : !listed) return json({ error: 'expired' }, 404);
    if (rec) await deleteShare(id);
    if (listed) await removeLink(user.id, id);
    return new Response(null, { status: 204 });
  } catch {
    return json({ error: 'store' }, 502);
  }
}
