import type { GameRow, LichessEval } from '@/lib/types';
import { parsePgn } from '@/lib/pgn/parse';
import { gameSpeed } from '@/lib/stats';
import type { Speed } from '@/lib/settings';
import { tagValue } from '@/lib/games/filter';

type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** A positive whole rating, else nothing (so the row keeps no `rating` key). */
const rated = (v: unknown) => { const n = Math.round(Number(v)); return n > 0 ? { rating: n } : {}; };

const tag = (pgn: unknown, name: string) => new RegExp(`\\[${name} "([^"]*)"\\]`).exec(String(pgn ?? ''))?.[1];
/** The event and round the row keeps (V21), only those given. */
const eventTags = (event: unknown, round: unknown) => {
  const e = tagValue(event), r = tagValue(round);
  return { ...(e && { event: e }), ...(r && { round: r }) };
};

// chess the engine and the statistics understand: the usual start, or a set-up position
export const STANDARD = /^(?:|standard|normal|from\s?position|chess)$/i;

/** Throws for a variant. */
export function lichessToGame(g: unknown, username: string, now: number): GameRow {
  const x = g as Obj;
  if (!STANDARD.test(x.variant ?? '')) throw new Error('variant');
  const result = x.winner === 'white' ? '1-0' : x.winner === 'black' ? '0-1'
    : x.status !== 'started' && x.status !== 'created' ? '1/2-1/2' : '*';
  const userColor = x.players.white.user?.id === username.toLowerCase() ? 'white' : 'black';
  return {
    id: `lichess:${x.id}`, source: 'lichess', url: `https://lichess.org/${x.id}`,
    white: x.players.white.user?.name ?? 'Anonymous', black: x.players.black.user?.name ?? 'Anonymous',
    userColor, ...rated(x.players[userColor].rating),
    result, speed: x.speed,
    timeControl: x.clock ? `${x.clock.initial}+${x.clock.increment}` : undefined,
    date: x.createdAt, pgn: x.pgn, importedAt: now, analysis: 'pending',
    lichessAnalysis: x.analysis as LichessEval[] | undefined,
    // an arena or Swiss game: its name (the PGN's Event then names it too); any other game's Event is just "Rated blitz game"
    ...(x.arenaTour || x.swiss || x.tournament ? eventTags(x.arenaTour?.name ?? tag(x.pgn, 'Event'), tag(x.pgn, 'Round')) : {}),
  };
}

function pgnResult(r?: string): GameRow['result'] {
  return r === '1-0' || r === '0-1' || r === '1/2-1/2' ? r : '*';
}

export function chesscomToGame(g: unknown, username: string, now: number): GameRow | null {
  const x = g as Obj;
  if (x.rules !== 'chess') return null;
  const userColor = x.white.username.toLowerCase() === username.toLowerCase() ? 'white' : 'black';
  return {
    id: `chesscom:${x.url}`, source: 'chesscom', url: x.url,
    white: x.white.username, black: x.black.username,
    userColor, ...rated(x[userColor].rating),
    result: pgnResult(tag(x.pgn, 'Result')), timeControl: x.time_control, speed: x.time_class,
    date: x.end_time * 1000, pgn: x.pgn, importedAt: now, analysis: 'pending',
    // a tournament or team-match game: the PGN's Event names it; any other game's is just "Live Chess"
    ...(x.tournament || x.match ? eventTags(tag(x.pgn, 'Event'), tag(x.pgn, 'Round')) : {}),
  };
}

/** A name as a set of words, so "Surname, First" matches "First Surname" and "Ann-Lee" matches "Ann Lee"; case and
 *  accents don't count. */
const nameKey = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().split(/[\s,.\-\u2010\u2011]+/).filter(Boolean).sort().join(' ');
/** Comma-separated names ("me, First Surname") as match keys. A comma also stands inside a name written as in a PGN
 *  ("Surname, First"), so each two parts side by side count as one name too. */
export const nameKeys = (names: string) => {
  const parts = names.split(',').filter((p) => nameKey(p));
  return [...parts, ...parts.slice(1).map((p, i) => `${parts[i]} ${p}`)].map(nameKey);
};
/** The side these names (nameKeys) played in a game, from its White and Black tags; undefined when neither matches. When both
 *  do, the fuller name is you: "Smith, John" also reads as "John" alone (307). */
export const sideOf = (headers: Record<string, string>, keys: string[]): 'white' | 'black' | undefined => {
  const [white, black] = [headers.White, headers.Black].map((h) => { const k = nameKey(h ?? ''); return keys.includes(k) ? k.split(' ').length : 0; });
  return black > white ? 'black' : white ? 'white' : undefined;
};

/** A PGN game as a row. `side` is your colour, or your names' keys (nameKeys): then null when neither player is you.
 *  `fallback`: the speed you said these games are, for a game whose TimeControl gives none. */
export async function pgnToGame(pgn: string, side: 'white' | 'black' | string[], now: number, fallback?: Speed): Promise<GameRow | null> {
  const { headers } = parsePgn(pgn);
  if (!STANDARD.test(tagValue(headers.Variant) ?? '')) throw new Error('variant');
  const userColor = typeof side === 'string' ? side : sideOf(headers, side);
  if (!userColor) return null;
  const speed = gameSpeed({ source: 'pgn', timeControl: headers.TimeControl }) ?? fallback; // so the games list's speed filter finds it
  // the day at 10:00 UTC, which is that same calendar day from Hawaii to New Zealand
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(pgn.trim()));
  const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  const d = /^([12]\d{3})(?:\.(0[1-9]|1[0-2])(?:\.(0[1-9]|[12]\d|3[01]))?)?/.exec(headers.Date ?? ''); // "1998.??.??": sorted by its year, but no day to show
  return {
    id: `pgn:${hex}`, source: 'pgn', white: headers.White ?? '?', black: headers.Black ?? '?',
    userColor, ...rated(headers[userColor === 'white' ? 'WhiteElo' : 'BlackElo']), result: pgnResult(headers.Result), timeControl: headers.TimeControl,
    ...(speed && { speed }), ...eventTags(headers.Event, headers.Round), date: d ? Date.UTC(+d[1], +(d[2] ?? 1) - 1, +(d[3] ?? 1), 10) : now, ...(!d?.[3] && { undated: true as const }), pgn, importedAt: now, analysis: 'pending',
  };
}
