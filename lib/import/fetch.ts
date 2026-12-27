import type { GameRow } from '@/lib/types';
import { count } from '@/lib/count';
import { db } from '@/lib/db';
import { addGames, latestDate } from '@/lib/games';
import { lichessToGame, chesscomToGame, nameKeys, pgnToGame } from '@/lib/import/map';
import { statSpeed, type Speed } from '@/lib/settings';
import { calibrate, mayCalibrate, type Calibration } from '@/lib/import/calibrate';
import { LICHESS_FIELDS } from '@/lib/import/check';
import { parsePgn, splitPgns } from '@/lib/pgn/parse';
import type { T } from '@/lib/i18n/t';

// invalid: unparseable, variant or zero-ply; since: the auto-since cutoff used (latest stored game);
// calibrated: the level this import set from your ratings (lib/import/calibrate.ts); unmatched: PGN games neither of
// whose players has your names, and `players`: who plays in them, the most frequent first
export type Counts = { added: number; skipped: number; invalid: number; since?: number; calibrated?: Calibration; unmatched?: number; players?: string[];
  searched?: number /* Chess.com: stopped after this many monthly archives (MAX_MONTHS) */ };

let chain: Promise<unknown> = Promise.resolve();
// One request at a time, regardless of caller.
const serial = <T>(fn: () => Promise<T>): Promise<T> => {
  const p = chain.then(fn);
  chain = p.catch(() => undefined);
  return p;
};

const playable = (pgn: string) => { try { return parsePgn(pgn).plies.length > 0; } catch { return false; } };

/** The answer's text, from the site itself: a busy day must not get everyone limited through our server's one address.
 *  Its rate limit stands. For anything else but a good answer our proxy is asked, and that answer counts: a site may
 *  block a VPN, and Lichess tells what it takes for a bot that the player isn't there. */
async function request(site: string, proxy: string, name: string, onStatus: (s: string) => void, t: T, retry = true): Promise<string> {
  const direct = await fetch(site, { headers: { Accept: 'application/x-ndjson' }, credentials: 'omit', signal: AbortSignal.timeout(50_000) }).catch(() => null);
  if (direct?.ok) try { return await direct.text(); } catch { /* broke off halfway */ }
  const res = direct?.status === 429 ? direct : await fetch(proxy);
  if (res.status === 429 && retry) {
    onStatus(t('import.rateLimited'));
    await new Promise((r) => setTimeout(r, 60_000));
    return request(site, proxy, name, onStatus, t, false);
  }
  if (res.status === 404) throw new Error(t('import.notFound', { name }));
  if (res.status === 502 || res.status === 504) throw new Error(t('import.down', { site: proxy.includes('chesscom') ? 'Chess.com' : 'Lichess' }));
  if (!res.ok) throw new Error(t('import.failed', { status: res.status }));
  return res.text();
}

/** The rows that parse into a real game; the rest are counted as invalid. */
export const playableRows = (rows: (GameRow | null)[]) => rows.filter((r): r is GameRow => !!r && playable(r.pgn));

async function store(rows: (GameRow | null)[]): Promise<Counts> {
  const ok = playableRows(rows);
  const may = await mayCalibrate(); // only the first import with ratings may set the level
  const none = !(await db.games.count());
  const { added, skipped } = await addGames(ok);
  if (none && added) count('import');
  const calibrated = added ? await calibrate(may) : undefined;
  return { added, skipped, invalid: rows.length - ok.length, ...(calibrated && { calibrated }) };
}

/** The most games one request brings: Lichess sends about 20 a second, and we wait at most 50 s. */
export const MAX_BATCH = 300;
export const LONG_GAME_MS = 30 * 86_400_000;

export interface LichessOpts { username: string; max?: number; perfType?: string; rated?: boolean;
  color?: 'white' | 'black'; since?: number; until?: number }

/** What one read brought (null = a game that would not map, a variant say). `from`: every game asked for and played
 *  from then on is in it (0 = back to the first one); `to`: the newest game's time. Both count unmapped games too. */
export type Read = (GameRow | null)[] & { from: number; to?: number; searched?: number };
type Ask = LichessOpts & { speed?: Speed };

const SPAN = 'importSpan:'; // kept off backups and sync (lib/backup.ts): it speaks of the games stored in this browser
/** The unbroken stretch an import has read of a player's games, one per filter ('' = all games). */
type Span = { from: number; to: number };
async function spansOf(site: 'lichess' | 'chesscom', username: string): Promise<Record<string, Span | undefined>> {
  const p = `${SPAN}${site}:${username.toLowerCase()}:`;
  return Object.fromEntries((await db.settings.where('key').startsWith(p).toArray()).map((r) => [r.key.slice(p.length), r.value as Span]));
}
/** Adds a stretch: joined to the one before where they touch, else in its place (going older then walks the gap). */
const noteSpan = (site: 'lichess' | 'chesscom', username: string, filter: string, s: Span) => db.transaction('rw', db.settings, async () => {
  const key = `${SPAN}${site}:${username.toLowerCase()}:${filter}`;
  const old = (await db.settings.get(key))?.value as Span | undefined;
  const joined = old && s.from <= old.to + 1 && s.to >= old.from - 1;
  await db.settings.put({ key, value: joined ? { from: Math.min(old.from, s.from), to: Math.max(old.to, s.to) } : s });
});

/** The rows not stored yet, each once. */
async function unstored(rows: (GameRow | null)[]): Promise<(GameRow | null)[]> {
  const seen = new Set((await db.games.bulkGet(rows.flatMap((r) => (r ? [r.id] : [])))).flatMap((g) => (g ? [g.id] : [])));
  return rows.filter((r) => !r || (!seen.has(r.id) && seen.add(r.id)));
}

/** One import from a site. Without filters or dates: everything since the last one. `older`: the next games before
 *  what these filters have read so far, whatever else is stored from before it. */
async function importSite(site: 'lichess' | 'chesscom', { older, ...ask }: Ask & { older?: boolean }, read: (o: Ask) => Promise<Read>): Promise<Counts> {
  const { username, since, until } = ask;
  const filter = [ask.perfType, ask.speed, ask.color, ask.rated && 'rated'].filter(Boolean).join('+');
  let spans = await spansOf(site, username);
  if (!Object.keys(spans).length) {
    // games from before this was kept, a sync or a backup: an empty stretch at the newest one. It claims nothing as
    // read, and keeps a filtered import now from hiding what lies between them and the next plain one
    const newest = await latestDate(site, username);
    if (newest !== undefined) {
      await noteSpan(site, username, '', { from: newest + 1, to: newest });
      spans = await spansOf(site, username);
    }
  }
  if (older) {
    const counts: Counts = { added: 0, skipped: 0, invalid: 0 };
    const known = spans[filter] ?? spans['']; // all games read that far includes these
    // no stretch known: from the newest
    for (let from = known?.from; from !== 0 && !counts.added && !counts.searched;) {
      const rows = await read({ ...ask, since: undefined, until: from && from - 1, max: MAX_BATCH });
      const c = await store(await unstored(rows));
      await noteSpan(site, username, filter, { from: rows.from, to: from === undefined ? rows.to ?? 0 : Math.max(known?.to ?? 0, from - 1) });
      counts.added += c.added; counts.invalid += c.invalid;
      if (c.calibrated) counts.calibrated = c.calibrated;
      if (rows.searched) counts.searched = rows.searched;
      from = rows.from;
    }
    return counts;
  }
  // a filtered or dated import must not hide older or other-speed games: only a plain one starts from the last. After
  // filtered imports alone the newest game stored says nothing about the others
  const plain = !filter && since === undefined && until === undefined;
  const latest = plain && spans[''] ? spans[''].to || undefined : undefined;
  if (latest === undefined) {
    const rows = await read(ask);
    const counts = await store(rows);
    if (until === undefined) await noteSpan(site, username, filter, { from: rows.from, to: rows.to ?? rows.from });
    return { ...counts, ...(rows.searched && { searched: rows.searched }) };
  }
  // however many there are: stopping at `max` would leave a gap that no later import, starting after the newest
  // game, ever fills
  const rows: (GameRow | null)[] = [];
  let to = latest;
  for (let before: number | undefined; before === undefined || before > latest;) {
    const got = await read({ username, since: latest + 1, until: before, max: site === 'lichess' ? MAX_BATCH : Infinity });
    rows.push(...got);
    to = Math.max(to, got.to ?? 0);
    before = got.from - 1;
  }
  // Lichess filters by creation time and leaves out unfinished games: a second, small request looks back for a
  // correspondence game created before the latest stored one and finished since
  if (site === 'lichess') rows.push(...await read({ username, perfType: 'correspondence', since: latest + 1 - LONG_GAME_MS, max: MAX_BATCH }));
  const counts = await store(await unstored(rows));
  await noteSpan(site, username, '', { from: spans['']?.from ?? latest + 1, to });
  return { ...counts, since: latest };
}

export const importLichess = (opts: LichessOpts & { older?: boolean }, onStatus: (s: string) => void, t: T): Promise<Counts> =>
  importSite('lichess', opts, (o) => fetchLichess(o, onStatus, t));

/** A user's Lichess games as rows, in memory only (null = a game that would not map). */
export async function fetchLichess(opts: LichessOpts, onStatus: (s: string) => void, t: T): Promise<Read> {
  const { username, max = 50, since = 0, until = Infinity } = opts;
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(opts)) if (v !== undefined) q.set(k, String(v));
  onStatus(t('import.fetchLichess'));
  const direct = new URLSearchParams({ ...Object.fromEntries(q), max: String(max), ...LICHESS_FIELDS });
  direct.delete('username');
  const text = await serial(() => request(`https://lichess.org/api/games/user/${encodeURIComponent(username)}?${direct}`, `/api/lichess/games?${q}`, username, onStatus, t));
  const now = Date.now();
  const dates: number[] = [];
  const rows = text.split(/\r?\n/).filter((l) => l.trim()).map((l) => {
    try {
      const g = JSON.parse(l);
      if (typeof g.createdAt === 'number') dates.push(g.createdAt);
      return lichessToGame(g, username, now);
    } catch { return null; }
  });
  const full = rows.length >= max, oldest = Math.min(...dates);
  // a full answer with no older game in it than the last gives nowhere to go on from
  if (full && !(oldest < until + 1)) throw new Error(t('import.down', { site: 'Lichess' }));
  return Object.assign(rows, { from: full ? oldest : since, ...(dates.length && { to: Math.max(...dates) }) });
}

export interface ChesscomOpts { username: string; max?: number; speed?: Speed; since?: number; until?: number }

export const importChesscom = (opts: ChesscomOpts & { older?: boolean }, onStatus: (s: string) => void, t: T): Promise<Counts> =>
  importSite('chesscom', opts, (o) => fetchChesscom(o, onStatus, t));

export const MAX_MONTHS = 24; // monthly archives one import reads: a rarely played speed would otherwise walk them all

/** A user's newest Chess.com games (of one speed, from since to until, if given) as rows, in memory only. `searched`
 *  is set when the import stopped at MAX_MONTHS archives with older ones left. */
export async function fetchChesscom(opts: ChesscomOpts, onStatus: (s: string) => void, t: T): Promise<Read> {
  const { username, max = 50, since, speed, until } = opts;
  // an answer that isn't the JSON asked for (a proxy's error page) reads as Chess.com not answering, not a parse error
  const get = <K extends string>(list: K, year = '', month = '') => serial(async () => {
    const text = await request(`https://api.chess.com/pub/player/${encodeURIComponent(username.toLowerCase())}/games/${year ? `${year}/${month}` : 'archives'}`,
      `/api/chesscom/games?username=${encodeURIComponent(username)}${year && `&year=${year}&month=${month}`}`, username, onStatus, t);
    let body: Record<K, unknown> | null = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    if (!Array.isArray(body?.[list])) throw new Error(t('import.down', { site: 'Chess.com' }));
    return body;
  });
  onStatus(t('import.fetchArchives'));
  const { archives } = (await get('archives')) as { archives: string[] };
  const now = Date.now();
  const rows: Read = Object.assign([] as (GameRow | null)[], { from: since ?? 0 });
  let read = 0, last = 0, month0 = 0; // the last game taken; the start of the last month read
  done: for (const url of [...archives].reverse()) {
    if (rows.length >= max) { rows.from = last; break; }
    if (read === MAX_MONTHS) { rows.searched = MAX_MONTHS; rows.from = month0; break; }
    const [year, month] = url.split('/').slice(-2);
    // a month is a whole archive: skip those after until, stop at those ending before since (a day's slack for time zones)
    if (until !== undefined && Date.UTC(+year, +month - 1, 1) - 864e5 > until) continue;
    if (since !== undefined && Date.UTC(+year, +month, 1) + 864e5 < since) break;
    onStatus(t('import.fetchMonth', { month: `${year}-${month}` }));
    read++;
    month0 = Date.UTC(+year, +month - 1, 1);
    const { games } = (await get('games', year, month)) as { games: { end_time: number; time_class?: string }[] };
    for (const g of [...games].reverse()) {
      if (since !== undefined && g.end_time * 1000 < since) break done;
      if (rows.length >= max) { rows.from = last; break done; }
      if ((until !== undefined && g.end_time * 1000 > until) || (speed && statSpeed(g.time_class) !== speed)) continue;
      last = g.end_time * 1000;
      rows.to ??= last;
      try { rows.push(chesscomToGame(g, username, now)); } catch { rows.push(null); }
    }
  }
  return rows;
}

/** Games from PGN text, as `userColor`, or with your names set (comma-separated): each game's colour from its
 *  players, and games neither of them played left out (counted as unmatched). `speed`: what you said these games
 *  are, for those whose TimeControl gives no speed. */
export async function importPgnText(text: string, userColor: 'white' | 'black', names = '', speed?: Speed): Promise<Counts> {
  const now = Date.now();
  const keys = nameKeys(names);
  const side = keys.length ? keys : userColor;
  const pgns = splitPgns(text);
  const all = await Promise.all(pgns.map((p) => pgnToGame(p, side, now, speed).then((g) => g ?? undefined, () => null))); // undefined: not yours
  const counts = await store(all.filter((r) => r !== undefined));
  const theirs = pgns.filter((_, i) => all[i] === undefined);
  if (!theirs.length) return counts;
  const seen = new Map<string, number>();
  for (const p of theirs) { const h = parsePgn(p).headers; for (const n of [h.White, h.Black]) if (/\p{L}/u.test(n ?? '')) seen.set(n, (seen.get(n) ?? 0) + 1); }
  return { ...counts, unmatched: theirs.length, players: [...seen].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n]) => n) };
}
