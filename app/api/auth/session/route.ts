import { cookie, currentUser, secret, SESSION } from '@/lib/server/session';
import { storeConfigured } from '@/lib/server/store';

// Who is signed in (never cached), and whether accounts are set up on this server at all.
export async function GET(req: Request) {
  const available = !!secret() && storeConfigured();
  const user = available ? await currentUser(req) : null;
  return Response.json({ available, user }, { headers: { 'Cache-Control': 'no-store' } });
}

/** Signs out on this device. */
export async function DELETE(req: Request) {
  return new Response(null, { status: 204, headers: { 'Set-Cookie': cookie(SESSION, '', 0, req) } });
}
