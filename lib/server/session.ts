// Signed cookies for the optional account (Sign in with Lichess). Server only: needs AUTH_SECRET.

export type User = { id: string; name: string };

const enc = new TextEncoder();
const b64url = (b: ArrayBuffer | Uint8Array) => Buffer.from(b instanceof Uint8Array ? b : new Uint8Array(b)).toString('base64url');

import { storeToken } from './store';

// AUTH_SECRET when set; otherwise a key derived from the database's own secret token under a fixed label, so
// connecting the database is the only setup. Rotating that token signs everyone out, which is safe.
export const secret = () => process.env.AUTH_SECRET || (storeToken() ? `blindspot-cookies-v1:${storeToken()}` : '');

async function key(s: string) {
  return crypto.subtle.importKey('raw', enc.encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** What a signed value is for; verify only accepts the purpose it asks for, so one cookie can't stand in for another. */
export type Purpose = 'session' | 'oauth';

/** "payload.signature", payload being base64url JSON with the purpose and an expiry (ms since epoch). */
export async function sign(value: unknown, typ: Purpose, ttlMs: number, s = secret()): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify({ typ, v: value, exp: Date.now() + ttlMs })));
  return `${body}.${b64url(await crypto.subtle.sign('HMAC', await key(s), enc.encode(body)))}`;
}

/** The signed value, or null when the signature, the purpose, the expiry or the shape is wrong. */
export async function verify<T>(token: string | undefined, typ: Purpose, s = secret()): Promise<T | null> {
  if (!token || !s) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await key(s), Buffer.from(sig, 'base64url'), enc.encode(body));
    if (!ok) return null;
    const d = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { typ?: unknown; v: T; exp?: unknown };
    return d.typ === typ && typeof d.exp === 'number' && d.exp > Date.now() ? d.v : null;
  } catch {
    return null;
  }
}

export const SESSION = 'bs_session';
export const SESSION_MS = 90 * 24 * 3600 * 1000;

/** The cookie header value pairs for a session cookie (HttpOnly, Secure outside localhost, Lax). */
export function cookie(name: string, value: string, maxAgeS: number, req: Request): string {
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeS}${secure}`;
}

export function readCookie(req: Request, name: string): string | undefined {
  const raw = req.headers.get('cookie') ?? '';
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return undefined;
}

export const USER_ID = /^[\w-]{2,30}$/;

/** The signed-in user, checked for shape as well as signature: the id names the stored data. */
export async function currentUser(req: Request): Promise<User | null> {
  const u = await verify<Partial<User>>(readCookie(req, SESSION), 'session');
  return u && typeof u.id === 'string' && USER_ID.test(u.id) && typeof u.name === 'string' ? { id: u.id, name: u.name } : null;
}
