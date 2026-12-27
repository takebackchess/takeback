import { cookie, secret, sign } from '@/lib/server/session';
import { storeConfigured } from '@/lib/server/store';
import { CLIENT_ID, failedAt, OAUTH, safeBack } from '@/lib/server/oauth';


const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url');


// Starts "Sign in with Lichess": OAuth with PKCE, no scopes (Lichess only tells us who you are).
export async function GET(req: Request) {
  const u = new URL(req.url);
  const back = safeBack(u.searchParams.get('back'));
  if (!secret() || !storeConfigured()) return Response.redirect(new URL(failedAt(back, 'unavailable'), u.origin), 303);
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const to = new URL('https://lichess.org/oauth');
  to.search = new URLSearchParams({
    response_type: 'code', client_id: CLIENT_ID, redirect_uri: `${u.origin}/api/auth/lichess/callback`,
    code_challenge_method: 'S256', code_challenge: challenge, state,
  }).toString();
  const headers = new Headers({ Location: to.toString() });
  headers.append('Set-Cookie', cookie(OAUTH, await sign({ verifier, state, back }, 'oauth', 10 * 60 * 1000), 600, req));
  return new Response(null, { status: 303, headers });
}
