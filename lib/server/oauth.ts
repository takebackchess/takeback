import { localeHref, splitLocale } from '@/lib/i18n/config';

export const OAUTH = 'bs_oauth';
export const CLIENT_ID = 'blindspot';
/** Gives a Lichess token back (best effort): it stops working at once. */
export const revokeLichessToken = (t: string) =>
  void fetch('https://lichess.org/api/token', { method: 'DELETE', headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(8000) }).catch(() => {});
/** Where to send you back after signing in: a path on this site only. */
export const safeBack = (v: string | null) => (v && /^\/(?!\/)[\w\-/]*$/.test(v) ? v : '/settings');
/** Where a sign-in that did not work ends: Settings, the page that says why, in the language you came from. */
export const failedAt = (back: string, why: string) => `${localeHref(splitLocale(back)[0], '/settings')}?account=${why}#account-h`;
/** Compressed sync data stays under Vercel's 4.5 MB request limit. */
export const MAX_SYNC_CHARS = 4_000_000;
