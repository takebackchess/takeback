import type { NextRequest } from 'next/server';
import { validUsername } from '@/lib/import/check';

export const maxDuration = 60;

const bad = (m: string) => new Response(m, { status: 400 });
/** A timeout answers 504, anything else 502. */
const upstreamFailed = (e: unknown) => (e as Error)?.name === 'TimeoutError'
  ? new Response('upstream timeout', { status: 504 })
  : new Response('upstream unreachable', { status: 502 });

export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const username = p.get('username') ?? '';
  if (!validUsername('chesscom', username)) return bad('invalid username');
  const year = p.get('year');
  const month = p.get('month');
  let url = `https://api.chess.com/pub/player/${username.toLowerCase()}/games/archives`;
  if (year !== null || month !== null) {
    if (!/^\d{4}$/.test(year ?? '') || !/^(0[1-9]|1[0-2])$/.test(month ?? '')) return bad('invalid year/month');
    url = `https://api.chess.com/pub/player/${username.toLowerCase()}/games/${year}/${month}`;
  }
  let up: Response;
  try {
    // Chess.com writes to the address in the user agent before it blocks an app
    up = await fetch(url, { headers: { 'User-Agent': 'Takeback/0.1 (+https://takebackchess.com; hello@takebackchess.com)' }, signal: AbortSignal.timeout(50_000) });
  } catch (e) {
    return upstreamFailed(e);
  }
  if (up.status === 429) return new Response('rate limited', { status: 429, headers: { 'Retry-After': '60' } });
  if (up.status === 404) return new Response('not found', { status: 404 });
  if (!up.ok) return new Response('upstream error', { status: 502 });
  return new Response(up.body, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, s-maxage=60' },
  });
}
