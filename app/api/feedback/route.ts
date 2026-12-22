import { addFeedback, countFeedback, storeConfigured } from '@/lib/server/store';
import { cleanFeedback, FEEDBACK_MAX_BODY, FEEDBACK_PER_HOUR, plain } from '@/lib/feedback';

export const maxDuration = 10;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** The client's address as Vercel's edge sets it; requests without one share a single count. */
const ipOf = (req: Request) => req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

/** Stores one message from a tester: { text, path, locale, theme, viewport, digest }, with the browser and the build's
 *  commit added here. No account needed; at most FEEDBACK_PER_HOUR per address. */
export async function POST(req: Request) {
  if (!storeConfigured()) return json({ error: 'unavailable' }, 503);
  // JSON only: a cross-site form can't send it without a preflight
  if (!req.headers.get('content-type')?.startsWith('application/json')) return json({ error: 'shape' }, 415);
  // a character is at most 4 bytes: anything longer can't fit, so it isn't read
  if (Number(req.headers.get('content-length')) > FEEDBACK_MAX_BODY * 4) return json({ error: 'size' }, 413);
  const body = await req.text();
  if (body.length > FEEDBACK_MAX_BODY) return json({ error: 'size' }, 413);
  let fb: ReturnType<typeof cleanFeedback> = null;
  try { fb = cleanFeedback(JSON.parse(body)); } catch { /* not JSON */ }
  if (!fb) return json({ error: 'shape' }, 400);
  const now = Date.now();
  try {
    if ((await countFeedback(ipOf(req), now)) > FEEDBACK_PER_HOUR) return json({ error: 'rate' }, 429);
    await addFeedback(JSON.stringify({
      at: new Date(now).toISOString(), ...fb,
      ua: plain(req.headers.get('user-agent') ?? '').slice(0, 400) || undefined,
      commit: process.env.VERCEL_GIT_COMMIT_SHA,
    }));
  } catch {
    return json({ error: 'unavailable' }, 503);
  }
  return json({ ok: true });
}
