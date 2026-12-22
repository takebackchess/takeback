import type { NextRequest } from 'next/server';
import { validUsername } from '@/lib/import/check';

export const maxDuration = 60;

const PERF = new Set(['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence']);
const bad = (m: string) => new Response(m, { status: 400 });
/** A timeout answers 504, anything else 502. */
const upstreamFailed = (e: unknown) => (e as Error)?.name === 'TimeoutError'
  ? new Response('upstream timeout', { status: 504 })
  : new Response('upstream unreachable', { status: 502 });

export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const username = p.get('username') ?? '';
  if (!validUsername('lichess', username)) return bad('invalid username');
  const max = p.get('max') ?? '50';
  if (!/^\d+$/.test(max) || +max < 1 || +max > 300) return bad('invalid max');
  const q = new URLSearchParams({ max, evals: 'true', clocks: 'true', opening: 'true', pgnInJson: 'true' });
  for (const k of ['since', 'until']) {
    const v = p.get(k);
    if (v !== null) { if (!/^\d+$/.test(v)) return bad(`invalid ${k}`); q.set(k, v); }
  }
  const rated = p.get('rated');
  if (rated !== null) { if (rated !== 'true' && rated !== 'false') return bad('invalid rated'); q.set('rated', rated); }
  const perf = p.get('perfType');
  if (perf !== null) {
    if (!perf.split(',').every((x) => PERF.has(x))) return bad('invalid perfType');
    q.set('perfType', perf);
  }
  const color = p.get('color');
  if (color !== null) { if (color !== 'white' && color !== 'black') return bad('invalid color'); q.set('color', color); }

  let up: Response;
  try {
    up = await fetch(`https://lichess.org/api/games/user/${username}?${q}`, {
      headers: { 'User-Agent': 'Takeback/0.1', Accept: 'application/x-ndjson' },
      signal: AbortSignal.timeout(50_000),
    });
  } catch (e) {
    return upstreamFailed(e);
  }
  if (up.status === 429) return new Response('rate limited', { status: 429, headers: { 'Retry-After': '60' } });
  if (up.status === 404) return new Response('not found', { status: 404 });
  if (!up.ok) return new Response('upstream error', { status: 502 });
  return new Response(up.body, {
    headers: { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'public, s-maxage=60' },
  });
}
