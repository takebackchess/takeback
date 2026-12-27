import { cookie, currentUser, secret, SESSION } from '@/lib/server/session';
import { getLichessToken, storeConfigured } from '@/lib/server/store';

// Who is signed in (never cached), and whether accounts are set up on this server at all. `?key=1`: also whether their
// Lichess key is still kept here ("Delete my synced data" removes it); no answer from the store leaves that out.
export async function GET(req: Request) {
  const available = !!secret() && storeConfigured();
  const user = available ? await currentUser(req) : null;
  const key = user && new URL(req.url).searchParams.has('key') ? await getLichessToken(user.id).then((k) => !!k, () => undefined) : undefined;
  return Response.json({ available, user, key }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Signs out on this device. */
export async function DELETE(req: Request) {
  return new Response(null, { status: 204, headers: { 'Set-Cookie': cookie(SESSION, '', 0, req) } });
}
