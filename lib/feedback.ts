// Tester feedback: the message and the context the form sends with it (app/api/feedback, components/feedback).
export const FEEDBACK_MAX_CHARS = 4000;
/** The posted JSON, in characters: the message at its longest plus room for the context. */
export const FEEDBACK_MAX_BODY = 2 * FEEDBACK_MAX_CHARS + 2048; // JSON doubles quotes, backslashes and newlines; plus the context
export const FEEDBACK_PER_HOUR = 5;

/** Control characters (C0 and C1) but newline and tab: a message could otherwise carry terminal escapes to whoever
 *  reads it in a terminal (scripts/read-feedback.mjs). */
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;
export const plain = (s: string) => s.replace(CONTROL, '');

/** The page a message came from, as it may be kept: without the part of the address that opens or names something of the
 *  player's (a share or homework link, a game, a comic sent to a friend), and without what follows a ? or #. */
export const pageOf = (path: string) => path.replace(/[?#][^]*$/, '').replace(/\/(shared|homework|games|comic)\/[^]+$/i, '/$1/…');
const short = (v: unknown, n: number) => (typeof v === 'string' && plain(v) ? plain(v).slice(0, n) : undefined);

/** The fields kept from a posted body, or null when the message is missing, blank or too long. Anything else sent is
 *  dropped, never stored. */
export function cleanFeedback(raw: unknown) {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const text = typeof r.text === 'string' ? plain(r.text).trim() : '';
  if (!text || text.length > FEEDBACK_MAX_CHARS) return null;
  return { text, path: typeof r.path === 'string' ? short(pageOf(plain(r.path)), 300) : undefined, locale: short(r.locale, 8), theme: short(r.theme, 10), viewport: short(r.viewport, 20), digest: short(r.digest, 40) };
}
