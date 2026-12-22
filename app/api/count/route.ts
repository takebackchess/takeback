import { COUNTS, type Count } from '@/lib/count';
import { addCount, storeConfigured } from '@/lib/server/store';

export const maxDuration = 10;

const empty = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

/** Adds one to today's total of one of COUNTS. 204: counted; 202: not counted, which is no error of the player's.
 *  shortcut: no limit per address, since that would mean storing addresses; add one if someone inflates the totals. */
export async function POST(req: Request) {
  // JSON only: a cross-site page can't send it without a preflight
  if (!req.headers.get('content-type')?.startsWith('application/json')) return empty(415);
  if (Number(req.headers.get('content-length')) > 20) return empty(413);
  const what: unknown = await req.json().catch(() => null);
  if (!COUNTS.includes(what as Count)) return empty(400);
  if (!storeConfigured()) return empty(202);
  try { await addCount(what as Count, Date.now()); } catch { return empty(202); }
  return empty(204);
}
