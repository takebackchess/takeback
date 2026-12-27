import { cookie, readCookie, SESSION, SESSION_MS, sign, USER_ID, verify, type User } from '@/lib/server/session';
import { CLIENT_ID, failedAt, OAUTH, revokeLichessToken as revoke } from '@/lib/server/oauth';
import { getLichessToken, setLichessToken } from '@/lib/server/store';

export const maxDuration = 10;

// Lichess sends you back here: check the state, swap the code for a token, read who you are, keep the token in the
// store (server side only) so master moves work without a pasted token.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const pending = await verify<{ verifier: string; state: string; back: string }>(readCookie(req, OAUTH), 'oauth');
  const back = pending?.back ?? '/settings';
  const fail = (why: string) => {
    const headers = new Headers({ Location: new URL(failedAt(back, why), u.origin).toString() });
    headers.append('Set-Cookie', cookie(OAUTH, '', 0, req));
    return new Response(null, { status: 303, headers });
  };
  const code = u.searchParams.get('code');
  if (!pending || !code || u.searchParams.get('state') !== pending.state) return fail('failed');
  try {
    const tok = await fetch('https://lichess.org/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: pending.verifier, redirect_uri: `${u.origin}/api/auth/lichess/callback`, client_id: CLIENT_ID }),
      signal: AbortSignal.timeout(8000),
    });
    const { access_token: access, expires_in: ttl } = (await tok.json()) as { access_token?: unknown; expires_in?: unknown };
    if (!tok.ok || typeof access !== 'string') return fail('failed');
    const acc = await fetch('https://lichess.org/api/account', { headers: { Authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(8000) });
    const me = (await acc.json()) as { id?: unknown; username?: unknown };
    if (!acc.ok || typeof me.id !== 'string' || typeof me.username !== 'string' || !USER_ID.test(me.id)) {
      revoke(access);
      return fail('failed');
    }
    const user: User = { id: me.id.toLowerCase(), name: me.username };
    // Lichess gives about a year; the session lasts 90 days. A store failure only costs master moves, not the sign-in.
    const keep = Math.min(typeof ttl === 'number' && ttl > 0 ? Math.floor(ttl) : Infinity, SESSION_MS / 1000);
    try {
      const old = await getLichessToken(user.id);
      await setLichessToken(user.id, access, keep);
      if (old && old !== access) revoke(old);
    } catch {
      revoke(access);
    }
    const headers = new Headers({ Location: new URL(`${back}?account=signedin`, u.origin).toString() });
    headers.append('Set-Cookie', cookie(OAUTH, '', 0, req));
    headers.append('Set-Cookie', cookie(SESSION, await sign(user, 'session', SESSION_MS), SESSION_MS / 1000, req));
    return new Response(null, { status: 303, headers });
  } catch {
    return fail('failed');
  }
}
