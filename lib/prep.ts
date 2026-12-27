import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { tagValue } from '@/lib/games/filter';
import { nameKeys, sideOf, STANDARD } from '@/lib/import/map';
import { splitPgns } from '@/lib/pgn/parse';
import { posKey, REP_PLIES, repertoirePgn, type RepLine } from '@/lib/openings/repertoire';
import { openingFamily, points } from '@/lib/openings';
import type { GameRow, MoveRow } from '@/lib/types';

// Opponent prep: what an opponent plays in the opening against your colour, read from their public games or a PGN
// of them (held in memory only, never stored as games), and what your own repertoire answers there. A sheet you name
// after an event is kept as one settings row, so it syncs.
export const PREP_PLIES = 14;
// Online samples run to hundreds of games, so a position is prepped once 1 game in 25 reaches it (4 of the default
// 100), with their two main choices there and at most TOP_BRANCHES moves. A PGN of an over-the-board opponent holds a
// handful: every move of theirs is kept, even one played once, up to PGN_BRANCHES (a big file stays readable and
// small enough to sync). So is an online sample of SMALL_SAMPLE games or fewer, where 1 in REACH_SHARE is one game.
export const TOP_BRANCHES = 24;
export const PGN_BRANCHES = 200;
export const PGN_GAMES = 500; // their newest games in a PGN
export const PGN_MAX_BYTES = 2_000_000;
export const SHEET_MAX_CHARS = 200_000; // a saved sheet, well inside the sync limit
export const MOVES_PER_POSITION = 2; // their main choices, not every sideline
export const REACH_SHARE = 25; // online: games per game a position needs to be reached in
export const SMALL_SAMPLE = REACH_SHARE; // games: up to this many is an over-the-board volume, read like a PGN
export const HALF_LIFE_DAYS = 90; // a game this old counts half
export const DEFAULT_GAMES = 100;
export const MAX_GAMES = 300;

export type Side = 'white' | 'black';

export type Branch = {
  path: string[] /* SAN from the start, before their move */; fen: string /* before their move */; after: string;
  san: string; uci: string; games: number; weight: number /* recency-weighted games, for the order only */;
  share: number /* of their games that reach the position */; score: number /* their points per game */;
  you?: { san: string; best?: string /* the engine's move when yours is a hole */; once?: true /* from one game of yours (playedOnce) */ };
};

/** The first n plies of a PGN game, read without replaying the whole game as parsePgn does (hundreds of games stay
 *  quick); null when unreadable or not from the starting position. */
export function openingPlies(pgn: string, n: number): { fen: string; san: string; uci: string }[] | null {
  if (/^\[FEN\s/m.test(pgn)) return null;
  let text = pgn.replace(/^\[.*\]\s*$/gm, '').replace(/\{[^}]*\}|;.*$/gm, ' ');
  for (let prev = ''; prev !== text;) { prev = text; text = text.replace(/\([^()]*\)/g, ' '); } // variations, nested
  const sans = text.split(/\s+/).map((s) => s.replace(/^\d+\.+/, ''))
    .filter((s) => s && !/^(\$\d+|1-0|0-1|1\/2-1\/2|\*)$/.test(s)).slice(0, n);
  const c = new Chess();
  try {
    const out = sans.map((san) => { const fen = c.fen(); const m = c.move(san); return { fen, san: m.san, uci: m.from + m.to + (m.promotion ?? '') }; });
    return out.length ? out : null;
  } catch { return null; }
}


/** An opponent's games from PGN text, as opponentBranches reads them: their colour from `name` (comma-separated names
 *  match as in the PGN import); games they didn't play are left out. Undated games count as new. The newest PGN_GAMES. */
export function pgnGames(text: string, name: string, now = Date.now()): GameRow[] {
  const keys = nameKeys(name);
  return [...new Set(splitPgns(text).map((pgn) => pgn.trim()))].flatMap((pgn): GameRow[] => { // the same game twice counts once, as in the import
    const h = Object.fromEntries([...pgn.matchAll(/^\[(\w+)\s+"(.*)"\]\s*$/gm)].map((m) => [m[1], m[2]]));
    const side = STANDARD.test(tagValue(h.Variant) ?? '') ? sideOf(h, keys) : undefined;
    const d = /^(\d{4})\.(\d\d)\.(\d\d)$/.exec(h.Date ?? '');
    const result = ['1-0', '0-1', '1/2-1/2'].includes(h.Result) ? h.Result : '*';
    return side ? [{ id: '', userColor: side, result, pgn, date: d ? Date.UTC(+d[1], +d[2] - 1, +d[3]) : now } as unknown as GameRow] : [];
  }).sort((a, b) => b.date - a.date).slice(0, PGN_GAMES);
}

export type SavedSheet = { key: string; event: string; name: string /* the opponent */; at: number;
  sides: { you: Side; branches: Branch[]; openings?: (Tally & { name: string })[] /* absent on sheets saved before */ }[] };
const KEY = 'prep';
const isSheet = (v: unknown): v is Omit<SavedSheet, 'key'> => {
  const s = v as Partial<SavedSheet> | null;
  return typeof s?.event === 'string' && typeof s.name === 'string' && typeof s.at === 'number' && Array.isArray(s.sides);
};

/** Your saved prep sheets, newest first. */
export async function savedSheets(): Promise<SavedSheet[]> {
  const rows = await db.settings.where('key').startsWith(`${KEY}:`).toArray();
  return rows.flatMap((r) => (isSheet(r.value) ? [{ ...r.value, key: r.key }] : [])).sort((a, b) => b.at - a.at);
}

/** Saves a sheet under its event name, replacing one saved for the same event and opponent (another round's
 *  opponent, at the same event, gets a sheet of their own). The key isn't the name, so a name that looks secret to
 *  sync (backup.ts isSecret) still syncs. */
export async function saveSheet(s: Omit<SavedSheet, 'key'>): Promise<boolean> {
  const value = { ...s, event: s.event.trim() };
  if (JSON.stringify(value).length > SHEET_MAX_CHARS) return false; // over SHEET_MAX_CHARS: not saved
  const low = (x: string) => x.trim().toLowerCase();
  const same = (await savedSheets()).find((x) => low(x.event) === low(value.event) && low(x.name) === low(value.name));
  await db.settings.put({ key: same?.key ?? `${KEY}:${s.at.toString(36)}`, value });
  return true;
}

export const deleteSheet = (key: string) => db.settings.delete(key);

/** A sheet's id for a link (`/prep?sheet=<id>`): its key without the prefix. */
export const sheetId = (key: string) => key.slice(KEY.length + 1);
/** The saved sheet a `?sheet=` value names (its id, or its whole key); undefined for none or an unknown one. */
export const sheetFromParam = (list: SavedSheet[], param: string | null) =>
  param ? list.find((s) => s.key === param || sheetId(s.key) === param) : undefined;

const sanOf = (fen: string, uci: string) => new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;

/** Their moves in the first PREP_PLIES plies of their games against `you`, transpositions merged under the move order most
 *  of the games took; recent games come
 *  first (half every HALF_LIFE_DAYS), while the shown counts, shares and scores are exact. `every` (a PGN), or a sample
 *  of SMALL_SAMPLE games or fewer: all of them, even one played once, the PGN_BRANCHES most played; else at most
 *  MOVES_PER_POSITION per position reached in 1 of REACH_SHARE games, TOP_BRANCHES in all, and the moves
 *  of theirs that lead to those. */
export function opponentBranches(games: GameRow[], you: Side, lines: RepLine[], now = Date.now(), every = false): Branch[] {
  const them = you === 'white' ? 'black' : 'white';
  type Move = { san: string; uci: string; games: number; weight: number; points: number };
  /** `ways`: how many games came from each position before it (`posKey|SAN`); `path`: the first of them, whole. */
  type Pos = { path: string[]; ways: Map<string, number>; reached: number; moves: Map<string, Move> };
  const pos = new Map<string, Pos>(); // your positions too: a path runs through both sides' moves
  let read = 0;
  for (const g of games) {
    if (g.userColor !== them || g.result === '*') continue;
    const plies = openingPlies(g.pgn, PREP_PLIES);
    if (!plies) continue;
    read++;
    const w = 0.5 ** (Math.max(0, now - g.date) / 864e5 / HALF_LIFE_DAYS);
    const points = g.result === '1/2-1/2' ? 0.5 : g.result === (them === 'white' ? '1-0' : '0-1') ? 1 : 0;
    const met = new Set<string>();
    plies.forEach((p, i) => {
      const k = posKey(p.fen);
      if (met.has(`${k}|${p.uci}`)) return; // a game that repeats a position counts once for each move it played there (239)
      met.add(`${k}|${p.uci}`);
      const s = pos.get(k) ?? pos.set(k, { path: plies.slice(0, i).map((x) => x.san), ways: new Map(), reached: 0, moves: new Map() }).get(k)!;
      if (i) { const way = `${posKey(plies[i - 1].fen)}|${plies[i - 1].san}`; s.ways.set(way, (s.ways.get(way) ?? 0) + 1); }
      s.reached++;
      const m = s.moves.get(p.uci) ?? s.moves.set(p.uci, { san: p.san, uci: p.uci, games: 0, weight: 0, points: 0 }).get(p.uci)!;
      m.games++;
      m.weight += w;
      m.points += points;
    });
  }
  // the usual way to a position, step by step back to the start: a line then always runs on from the one before it
  const pathTo = (k: string): string[] => {
    const path: string[] = [], been = new Set<string>();
    for (let at = k; ;) {
      const [way] = [...pos.get(at)!.ways].sort((a, b) => b[1] - a[1])[0] ?? [];
      if (!way) return path;
      if (been.has(at)) return pos.get(k)!.path; // pieces going back and forth: no way leads to the start
      been.add(at);
      const [from, san] = way.split('|');
      path.unshift(san);
      at = from;
    }
  };
  const all = every || read <= SMALL_SAMPLE;
  const min = all ? 1 : Math.ceil(read / REACH_SHARE);
  // most played first; on a tie the earlier move, so a line reads top-down
  const order = (a: { weight: number; path: string[] }, b: { weight: number; path: string[] }) => b.weight - a.weight || a.path.length - b.path.length;
  const main = [...pos].filter(([k, s]) => k.split(' ')[1] === them[0] && s.reached >= min).flatMap(([k, s]) => {
    const path = pathTo(k);
    return [...s.moves.values()].sort((a, b) => b.weight - a.weight).slice(0, all ? undefined : MOVES_PER_POSITION).map((m) => ({ path, san: m.san, weight: m.weight }));
  }).sort(order).slice(0, all ? PGN_BRANCHES : TOP_BRANCHES);
  // with each, their earlier moves on its path, a third choice too: a line without its start would show the share of a later position
  const out = new Map<string, Branch>();
  for (const { path, san } of main) {
    const c = new Chess();
    [...path, san].forEach((played, i, line) => {
      const fen = c.fen(), k = posKey(fen), id = `${k}|${played}`;
      c.move(played);
      const s = pos.get(k), m = s && [...s.moves.values()].find((x) => x.san === played);
      if (!m || fen.split(' ')[1] !== them[0] || out.has(id)) return;
      out.set(id, {
        path: line.slice(0, i), fen, after: c.fen(), san: m.san, uci: m.uci, games: m.games, weight: m.weight, share: m.games / s.reached,
        score: m.points / m.games,
      });
    });
  }
  return withAnswers([...out.values()].sort(order), you, lines);
}

/** Your answer after each of their moves, from your repertoire as it is now: a saved sheet is answered again when it
 *  opens, so it picks up a file imported after it was built. Where the repertoire has no line, the move you played the
 *  one time you reached the position (`once`, from playedOnce). */
export function withAnswers(branches: Branch[], you: Side, lines: RepLine[], once: ReadonlyMap<string, string> = new Map()): Branch[] {
  const mine = new Map(lines.filter((l) => l.color === you).map((l) => [posKey(l.fen), l]));
  return branches.map(({ you: _old, ...b }) => {
    void _old;
    const l = mine.get(posKey(b.after)), san = once.get(`${you}:${posKey(b.after)}`);
    const answer = l ? { san: l.san, ...(l.weak && { best: sanOf(l.fen, l.answer) }) } : san ? { san, once: true as const } : undefined;
    return answer ? { ...b, you: answer } : b;
  });
}

/** Your move in each opening position of your games (REP_PLIES deep) that you reached in one game only, by
 *  `colour:position` as a repertoire line's id. The repertoire wants MIN_SEEN games for a line; over the board one
 *  game, against this very opponent perhaps, is already the line you know. */
export function playedOnce(games: GameRow[], moves: MoveRow[]): Map<string, string> {
  const colour = new Map(games.map((g) => [g.id, g.userColor]));
  const seen = new Map<string, string | null>(); // null: reached more than once
  for (const m of moves) {
    const c = colour.get(m.gameId);
    if (!c || m.ply > REP_PLIES || m.fen.split(' ')[1] !== c[0]) continue;
    const k = `${c}:${posKey(m.fen)}`;
    seen.set(k, seen.has(k) ? null : m.san);
  }
  return new Map([...seen].filter((e): e is [string, string] => e[1] !== null));
}

/** A sheet row: their moves from where a line splits to where it splits again, under the row it splits from. */
export type Row = { depth: number; from: number /* plies before the row */; sans: string[]; branches: Branch[] };

/** The branches as a tree, most played first: a row runs while each move of theirs has one follow-up on the sheet,
 *  played in as many games with the same score, so its figures are true of all of it; it splits where you or they played different moves
 *  (5.Re1 and 5.d4 both under 4...Nxe4), or where some of the games went another way. A branch reached only by a
 *  transposition starts its own row from move 1. */
export function prepRows(branches: Branch[]): Row[] {
  const full = (b: Branch) => [...b.path, b.san];
  const key = (sans: string[]) => sans.join(' ');
  const byLine = new Map(branches.map((b) => [key(full(b)), b]));
  const parent = (b: Branch) => {
    for (let n = b.path.length; n > 0; n--) { const p = byLine.get(key(b.path.slice(0, n))); if (p) return p; }
  };
  const kids = new Map<Branch | undefined, Branch[]>();
  for (const b of [...branches].sort((x, y) => y.weight - x.weight || x.path.length - y.path.length)) {
    const p = parent(b);
    kids.set(p, [...(kids.get(p) ?? []), b]);
  }
  const rows: Row[] = [];
  const walk = (b: Branch, depth: number, from: number, row?: Row) => {
    if (!row) rows.push(row = { depth, from, sans: [], branches: [] });
    row.branches.push(b);
    row.sans = full(b).slice(from);
    const next = kids.get(b) ?? [];
    if (next.length === 1 && next[0].share === 1 && next[0].games === b.games && next[0].score === b.score) walk(next[0], depth, from, row);
    else for (const k of next) walk(k, depth + 1, full(b).length);
  };
  for (const b of kids.get(undefined) ?? []) walk(b, 0, 0);
  return rows;
}

/** "1. e4 c5 2. Nf3"; from ply `from`, "4... Nxe4 5. Re1". */
export const movesText = (sans: string[], from = 0) =>
  sans.map((s, i) => ((from + i) % 2 ? (i ? s : `${(from + 1) / 2}... ${s}`) : `${(from + i) / 2 + 1}. ${s}`)).join(' ');

/** Their branches with your answers as one PGN game (your colour's tree), for any PGN reader. */
export function prepPgn(branches: Branch[], you: Side, title: string, hole: (played: string) => string, lines: RepLine[]): string {
  const mine = new Map(lines.filter((l) => l.color === you).map((l) => [posKey(l.fen), l]));
  return repertoirePgn(branches.flatMap((b) => {
    const l = mine.get(posKey(b.after));
    return [
      { color: you, path: b.path, fen: b.fen, answer: b.uci, weak: false, san: b.san },
      ...(l ? [{ color: you, path: [...b.path, b.san], fen: b.after, answer: l.answer, weak: l.weak, san: l.san }] : []),
    ];
  }), you, title, hole, true);
}

/** Games and points per game (0-1) for one side. */
export type Tally = { games: number; score: number };
export const EDGE_MIN = 3; // your games a position needs before your score there counts
export const OPENINGS_MAX = 8;

const tally = (pts: number[]): Tally => ({ games: pts.length, score: pts.reduce((a, b) => a + b, 0) / pts.length });

/** The score of whoever plays `color` (the games' userColor) by opening family (openingFamily), most played first. */
function byOpening(games: GameRow[], color: Side): (Tally & { name: string })[] {
  const by = new Map<string, number[]>();
  for (const g of games) {
    if (g.userColor !== color || g.result === '*') continue;
    const name = openingFamily(g.pgn, openingPlies(g.pgn, 4)?.map((p) => p.san) ?? []);
    (by.get(name) ?? by.set(name, []).get(name)!).push(points(g));
  }
  return [...by].map(([name, pts]) => ({ name, ...tally(pts) })).sort((a, b) => b.games - a.games);
}

/** Their score by opening family in their games against `you`, most played first. */
export const theirOpenings = (games: GameRow[], you: Side) => byOpening(games, you === 'white' ? 'black' : 'white').slice(0, OPENINGS_MAX);

/** Your score as `you` by opening family, keyed as theirOpenings names its rows, whichever site each side's games come from. */
export const yourOpenings = (games: GameRow[], you: Side): Map<string, Tally> =>
  new Map(byOpening(games, you).map(({ name, ...t }) => [name, t]));

/** Your score as `you` in your games that reached each opening position (posKey), each game counted once. */
export function yourScores(games: GameRow[], moves: MoveRow[], you: Side): Map<string, Tally> {
  const pts = new Map(games.filter((g) => g.userColor === you && g.result !== '*').map((g) => [g.id, points(g)]));
  const at = new Map<string, Map<string, number>>(); // position → game → your points
  for (const m of moves) {
    const p = pts.get(m.gameId);
    if (p === undefined || m.ply > PREP_PLIES + 1) continue;
    const k = posKey(m.fen);
    (at.get(k) ?? at.set(k, new Map()).get(k)!).set(m.gameId, p);
  }
  return new Map([...at].map(([k, g]) => [k, tally([...g.values()])]));
}

/** Their moves after which you score better than they do (your score in the position the move leaves, from at least
 *  EDGE_MIN games of yours, against their score with the move): lines to steer into, the widest gap first. */
export function edges(branches: Branch[], mine: ReadonlyMap<string, Tally>, min = EDGE_MIN): { branch: Branch; you: Tally }[] {
  return branches.flatMap((b) => {
    const y = mine.get(posKey(b.after));
    return y && y.games >= min && y.score > b.score ? [{ branch: b, you: y }] : [];
  }).sort((a, b) => b.you.score - b.branch.score - (a.you.score - a.branch.score));
}

/** A move played in your games from one position: how often, whether it was yours, your score after it. */
export type PlayedMove = Tally & { san: string; yours: boolean };
export const EXPLORE_PLIES = 40;

/** Every move of your games in their first EXPLORE_PLIES plies, by the position it was played from (posKey), most
 *  played first; your points per game after it. For the free board. */
export function movesByPosition(games: GameRow[], moves: MoveRow[]): Map<string, PlayedMove[]> {
  const game = new Map(games.filter((g) => g.result !== '*').map((g) => [g.id, g]));
  const at = new Map<string, Map<string, { san: string; yours: boolean; pts: number[] }>>();
  for (const m of moves) {
    const g = game.get(m.gameId);
    if (!g || m.ply > EXPLORE_PLIES) continue;
    const k = posKey(m.fen);
    const here = at.get(k) ?? at.set(k, new Map()).get(k)!;
    const yours = m.fen.split(' ')[1] === g.userColor[0], id = `${yours}:${m.san}`; // the same move by you and by opponents: two rows
    const row = here.get(id) ?? here.set(id, { san: m.san, yours, pts: [] }).get(id)!;
    row.pts.push(points(g));
  }
  return new Map([...at].map(([k, here]) => [k, [...here.values()]
    .map(({ pts, ...r }) => ({ ...r, ...tally(pts) })).sort((a, b) => b.games - a.games)]));
}
