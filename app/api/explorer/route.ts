import { Chess } from 'chess.js';
import type { ExplorerResult } from '@/lib/types';
import { currentUser } from '@/lib/server/session';
import { deleteLichessToken, getLichessToken, storeConfigured } from '@/lib/server/store';

export const maxDuration = 10;

interface Up {
  white: number; draws: number; black: number;
  moves?: { uci: string; san: string; white: number; draws: number; black: number }[];
  topGames?: { id: string; white?: { name?: string }; black?: { name?: string }; year?: number; winner?: string | null }[];
}
const json = (body: unknown, status: number) => Response.json(body, { status });

// The Lichess database's filters (lib/openings/gaps.ts picks them); anything else is refused, not forwarded.
const RATINGS = new Set(['0', '1000', '1200', '1400', '1600', '1800', '2000', '2200', '2500']);
const SPEEDS = new Set(['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence']);
const list = (v: string | null, ok: Set<string>) => (v && v.split(',').every((x) => ok.has(x)) ? v : null);

async function sessionToken(req: Request): Promise<{ token: string; userId: string } | null> {
  if (!storeConfigured()) return null;
  const user = await currentUser(req);
  const token = user && (await getLichessToken(user.id).catch(() => null));
  return token ? { token, userId: user.id } : null;
}

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const fen = q.get('fen') ?? '';
  try { new Chess(fen); } catch { return json({ error: 'fen' }, 400); }
  const lichess = q.get('db') === 'lichess';
  const ratings = list(q.get('ratings'), RATINGS);
  const speeds = list(q.get('speeds'), SPEEDS);
  if (lichess && (!ratings || !speeds)) return json({ error: 'filter' }, 400);
  // a pasted token first; otherwise the one kept from "Sign in with Lichess" (it never leaves the server)
  const pasted = request.headers.get('X-Lichess-Token')?.trim();
  const kept = pasted ? null : await sessionToken(request);
  const token = pasted || kept?.token;
  // the masters' database answers without a token; only the Lichess database needs one
  if (!token && lichess) return json({ error: 'token' }, 401);

  let up: Response;
  try {
    const url = lichess
      ? `https://explorer.lichess.ovh/lichess?${new URLSearchParams({ fen, moves: '12', topGames: '0', recentGames: '0', ratings: ratings!, speeds: speeds! })}`
      : `https://explorer.lichess.ovh/masters?${new URLSearchParams({ fen, moves: '12', topGames: '4' })}`;
    up = await fetch(url, {
      headers: { ...(token && { Authorization: `Bearer ${token}` }), 'User-Agent': 'Takeback/0.1', Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return json({ error: 'upstream' }, 502);
  }
  if (up.status === 401 || up.status === 403) {
    // the sign-in's token stopped working (the app was revoked on lichess.org): forget it, and ask for a new sign-in
    if (kept) {
      await deleteLichessToken(kept.userId).catch(() => {});
      return json({ error: 'signin' }, 401);
    }
    if (!token) return json({ error: 'token' }, 401); // the masters started asking for one
    return json({ error: 'unauthorized' }, 401);
  }
  if (up.status === 429) return json({ error: 'rate' }, 429);
  if (!up.ok) return json({ error: 'upstream' }, up.status >= 500 ? up.status : 502);

  let d: Up;
  try { d = await up.json(); } catch { return json({ error: 'upstream' }, 502); }
  if (typeof d?.white !== 'number') return json({ error: 'upstream' }, 502); // null, or no counts
  const out: ExplorerResult = {
    fen,
    total: d.white + d.draws + d.black,
    moves: (d.moves ?? []).map((m) => ({ uci: m.uci, san: m.san, games: m.white + m.draws + m.black, white: m.white, draws: m.draws, black: m.black })),
    topGames: (d.topGames ?? []).map((g) => ({
      id: g.id, white: g.white?.name ?? '?', black: g.black?.name ?? '?', year: g.year ?? 0,
      winner: g.winner === 'white' || g.winner === 'black' ? g.winner : null,
    })),
  };
  return json(out, 200);
}
