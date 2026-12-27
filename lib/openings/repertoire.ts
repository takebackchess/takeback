import { db } from '@/lib/db';
import { movesOf } from '@/lib/games';
import { IMPRECISE } from '@/lib/analysis/notes';
import { askedFrom, checkClock, NEW_PER_DAY, recordAttempt, reviewStored } from '@/lib/srs';
import { loadTournament, newPaused } from '@/lib/plan/tournament';
import { savedSheets, type SavedSheet } from '@/lib/prep';
import { Chess, DEFAULT_POSITION } from 'chess.js';
import { splitPgns } from '@/lib/pgn/parse';
import { gameSpeed } from '@/lib/stats';
import { againstBot } from '@/lib/names';
import { parsePgnTree, type PgnMove } from '@/lib/pgn/tree';
import type { GameRow, MoveRow, StoredCard } from '@/lib/types';
import { heldBack } from '@/lib/review/self';
import { REP_PLIES } from '@/lib/openings';
import { saveResult } from '@/lib/saving';

// Your repertoire, read from your own games: in each opening position you reach with the move, the move you play
// most often. The engine checks it: a move that loses HOLE_DROP win % or more on average is a hole, and its card asks
// for the engine's move instead; a smaller loss (IMPRECISE or more) only notes that the engine prefers another move,
// and the card keeps yours. The analysis re-checks these moves deeper (queue.ts recheckMoves). Cards are drilled with FSRS.
export { REP_PLIES };
export const MIN_SEEN = 2; // a move played once is not yet a repertoire choice (unless in a long game: buildRepertoire)
export const FEW_LINES = 5; // fewer lines of yours from games: the page points to importing a prepared repertoire
export const HOLE_DROP = 10; // an inaccuracy (classify.ts): less is a matter of taste at this depth

export type RepLine = {
  id: string; color: 'white' | 'black'; fen: string; path: string[] /* SAN from the start */;
  uci: string; san: string; count: number; reached: number;
  drop: number /* your move's win % loss, by its deepest search */; bestUci?: string; weak: boolean;
  prefers: boolean /* not a hole, but the engine prefers bestUci */;
  answer: string /* the move a card asks for */;
  was?: string /* the move cards without a stored answer were learnt for, where the rule then (every search averaged) chose another */;
  deviation?: { gameId: string; san: string; date: number; ply: number } /* the newest game here played something else */;
  // an imported repertoire's line (bookLines): its id, the PGN comment on your move, the opponent's move before it
  // (played on the board first: `before` is the position before it, `reply` the move) and other moves the PGN gives here
  book?: string; bookName?: string; comment?: string; before?: string; reply?: string; alts?: string[];
  notes?: Record<string, string> /* the PGN's comments on those other moves, by UCI */;
  from?: string /* a [FEN]-start game's start: `path` runs from there */;
  prep?: boolean /* the next event's prep sheet reaches this position: drilled first */;
  tries?: Record<string, Try> /* W20: by UCI, your moves the file marks ?, ?! or ?? here: never accepted */;
};
/** A refuted try: the file's variation from the marked move on, as numbered SAN with its signs ("3. Ng5? Qxg5! 4. d4
 *  Qg6"), and the file's note on the move. */
export type Try = { line: string; comment?: string };

/** "1. e4 c5 2. Nf3" from the moves before the position, numbered from `from` (a FEN) or the standard start. */
export function numberedPath(path: string[], from?: string): string {
  const [, side, , , , full] = (from ?? '').split(' ');
  const ply0 = from ? (Math.max(1, Number(full) || 1) - 1) * 2 + (side === 'b' ? 1 : 0) : 0;
  return path.map((s, i) => { const p = ply0 + i; return p % 2 ? (i ? s : `${(p + 1) / 2}... ${s}`) : `${p / 2 + 1}. ${s}`; }).join(' ');
}

// Transpositions meet: the move counters are not part of the position.
export const posKey = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

export function buildRepertoire(games: GameRow[], moves: MoveRow[]): RepLine[] {
  const byGame = new Map<string, MoveRow[]>();
  for (const m of moves) if (m.ply <= REP_PLIES) (byGame.get(m.gameId) ?? byGame.set(m.gameId, []).get(m.gameId)!).push(m);
  type Seen = { color: 'white' | 'black'; fen: string; path: string[]; plays: { m: MoveRow; date: number; gameId: string }[] };
  const pos = new Map<string, Seen>();
  // a position reached once counts from a long game: classical, correspondence, or a PGN with no clock (an OTB game,
  // not one you played here against a bot, which has no clock either)
  const long = new Set(games.filter((g) => { const sp = gameSpeed(g); return sp === 'classical' || sp === 'correspondence' || (!sp && g.source === 'pgn' && !againstBot(g)); }).map((g) => g.id));
  for (const g of [...games].sort((a, b) => a.date - b.date)) {
    const ms = (byGame.get(g.id) ?? []).sort((a, b) => a.ply - b.ply);
    ms.forEach((m, i) => {
      if (m.fen.split(' ')[1] !== g.userColor[0]) return;
      const k = `${g.userColor}:${posKey(m.fen)}`;
      const s = pos.get(k) ?? pos.set(k, { color: g.userColor, fen: m.fen, path: ms.slice(0, i).map((x) => x.san), plays: [] }).get(k)!;
      s.plays.push({ m, date: g.date, gameId: g.id });
    });
  }
  const out: RepLine[] = [];
  for (const [id, s] of pos) {
    const counts = new Map<string, MoveRow[]>();
    for (const p of s.plays) (counts.get(p.m.uci) ?? counts.set(p.m.uci, []).get(p.m.uci)!).push(p.m);
    const [uci, mine] = [...counts].sort((a, b) => b[1].length - a[1].length)[0];
    if (mine.length < MIN_SEEN && !(s.plays.length === 1 && long.has(s.plays[0].gameId))) continue;
    const scored = mine.filter((m) => m.winBefore !== undefined && m.winAfter !== undefined);
    const average = (ms: MoveRow[]) => (ms.length ? ms.reduce((sum, m) => sum + Math.max(0, m.winBefore! - m.winAfter!), 0) / ms.length : 0);
    // the deepest search of your move decides, whatever shallower ones said of it; equally deep ones are averaged
    const deepest = Math.max(...scored.map((m) => m.depth ?? 0));
    const drop = average(scored.filter((m) => (m.depth ?? 0) === deepest));
    // the deepest search's best move
    const bestUci = mine.filter((m) => m.bestUci).sort((a, b) => (b.depth ?? 0) - (a.depth ?? 0))[0]?.bestUci;
    const differs = !!bestUci && bestUci !== uci;
    if (drop >= HOLE_DROP && !bestUci) continue; // a mistake with no better move known: never asked for
    const weak = differs && drop >= HOLE_DROP;
    const answer = weak ? bestUci : uci, was = differs && average(scored) >= HOLE_DROP ? bestUci : uci;
    const last = s.plays[s.plays.length - 1];
    out.push({
      id, color: s.color, fen: s.fen, path: s.path, uci, san: mine[0].san, count: mine.length, reached: s.plays.length,
      drop, bestUci, weak, prefers: differs && !weak && drop >= IMPRECISE, answer, ...(was !== answer && { was }),
      ...(last.m.uci !== uci && { deviation: { gameId: last.gameId, san: last.m.san, date: last.date, ply: last.m.ply } }),
    });
  }
  // holes first, then fresh deviations, then the positions you reach most
  return out.sort((a, b) => Number(b.weak) - Number(a.weak) || Number(!!b.deviation) - Number(!!a.deviation) || b.reached - a.reached);
}

// One settings row per card (`repertoire:<line id>`), so sync, which merges rows by key, merges cards across devices.
const KEY = 'repertoire';
export type Card = StoredCard & { introducedAt?: number /* first review: drives the daily cap on new lines */;
  answer?: string /* the move it was learnt for */; past?: Record<string, Card> /* its cards for other moves the line asked for before, by move */ };
export type Cards = Record<string, Card>;

const isCard = (c: unknown): c is Card => typeof (c as Card)?.due === 'number';

export async function loadCards(): Promise<Cards> {
  const rows = await db.settings.where('key').startsWith(`${KEY}:`).toArray();
  return Object.fromEntries(rows.flatMap((r) => (isCard(r.value) ? [[r.key.slice(KEY.length + 1), r.value]] : [])));
}

type Asked = Pick<RepLine, 'id' | 'answer' | 'was' | 'alts'>;
const learntFor = (l: Asked, c: Card) => c.answer ?? l.was ?? l.answer;
/** The line's card for the move it asks for now: one learnt for another move is no card for this one. */
function cardFor(l: Asked, c: Card | undefined): Card | undefined {
  if (!c) return undefined;
  const move = learntFor(l, c);
  return move === l.answer || l.alts?.includes(move) ? c : c.past?.[l.answer];
}
/** The stored cards as the lines ask now (cardFor): a line that asks for another move than its card has none. */
export function currentCards(lines: Asked[], stored: Cards): Cards {
  const cards = { ...stored };
  for (const l of lines) { const c = cardFor(l, stored[l.id]); if (c) cards[l.id] = c; else delete cards[l.id]; }
  return cards;
}

/** `introduce`: a first review counts as the line's introduction (the daily cap on new lines); line mode passes false,
 *  since a line played through is not a new line let in from the queue. */
export const reviewLine = (l: Asked, solved: boolean, timeMs = 0, now = Date.now(), introduce = true) =>
  saveResult(db.transaction('rw', db.settings, db.puzzleAttempts, async () => {
    const key = `${KEY}:${l.id}`, value = (await db.settings.get(key))?.value;
    const row = isCard(value) ? value : undefined, prev = cardFor(l, row);
    let past = row?.past;
    if (row && prev !== row) { // the line asks for another move now: its card so far is kept beside the new one
      const { past: before, ...card } = row;
      past = { ...before, [learntFor(l, row)]: card };
      delete past[l.answer];
    }
    const introducedAt = prev ? prev.introducedAt : introduce ? now : undefined;
    await db.settings.put({ key, value: { ...reviewStored(prev, solved, now), answer: l.answer, ...(introducedAt !== undefined && { introducedAt }), ...(past && { past }) } });
    await recordAttempt({ puzzleId: l.id, mode: 'repertoire', solved, timeMs, at: now }); // counts toward the streak
  }));

/** Lines due now, in repertoire order: every review that has come due, plus up to `newPerDay` new lines a (local) day
 *  (0 just before and during a tournament: lib/plan/tournament.ts newPaused). `learn`: new lines let in today past
 *  the cap ("Learn this chapter now"), which don't use it up either. */
export function dueLines(lines: RepLine[], cards: Cards, now: number, newPerDay = NEW_PER_DAY, learn: ReadonlySet<string> = new Set()): RepLine[] {
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  let room = newPerDay - Object.entries(cards).filter(([id, c]) => !learn.has(id) && (c.introducedAt ?? -Infinity) >= midnight).length;
  return lines.filter((l) => (cards[l.id] ? askedFrom(cards[l.id], now) <= now : learn.has(l.id) || room-- > 0));
}

// U15 pace, as settings rows (so they sync): new lines a day, and the chapters to learn today past that cap
export const NEW_MIN = 5, NEW_MAX = 30;
const NEW_KEY = 'repNew', LEARN_KEY = 'repLearn';
export const clampNew = (v: unknown) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(NEW_MAX, Math.max(NEW_MIN, n)) : NEW_PER_DAY; };
export const getNewPerDay = async () => clampNew((await db.settings.get(NEW_KEY))?.value ?? NEW_PER_DAY);
export const setNewPerDay = (v: number) => db.settings.put({ key: NEW_KEY, value: clampNew(v) });
/** Today's lines to learn past the cap (a row from another day counts for nothing). */
async function learnToday(now: number): Promise<Set<string>> {
  const v = (await db.settings.get(LEARN_KEY))?.value as { day?: unknown; ids?: unknown } | undefined;
  return v?.day === new Date(now).setHours(0, 0, 0, 0) && Array.isArray(v.ids) ? new Set(v.ids.filter((x): x is string => typeof x === 'string')) : new Set();
}
/** "Learn this chapter now": every new line of the chapter is due today, whatever the daily cap. */
export async function learnNow(ids: string[], now = Date.now()): Promise<void> {
  const day = new Date(now).setHours(0, 0, 0, 0);
  await db.transaction('rw', db.settings, async () => {
    await db.settings.put({ key: LEARN_KEY, value: { day, ids: [...new Set([...(await learnToday(now)), ...ids])] } });
  });
}

/** The positions (as line ids, by your colour) an event's prep sheets say the opponent reaches: every position on
 *  their branches, before and after their move. */
export function prepReach(sheets: Pick<SavedSheet, 'sides'>[]): Set<string> {
  const out = new Set<string>();
  for (const { you, branches } of sheets.flatMap((s) => s.sides)) {
    for (const b of branches) {
      const c = new Chess();
      for (const san of b.path) { out.add(`${you}:${posKey(c.fen())}`); try { c.move(san); } catch { break; } }
      out.add(`${you}:${posKey(b.fen)}`);
      out.add(`${you}:${posKey(b.after)}`);
    }
  }
  return out;
}
// Each sheet's reach by key and save time (a sheet saved again gets a new time): every load after the first, on the
// plan, home, Due today or this page, replays no moves.
const reached = new Map<string, Set<string>>();
export function sheetReach(s: SavedSheet): Set<string> {
  const k = `${s.key}:${s.at}`;
  return reached.get(k) ?? reached.set(k, prepReach([s])).get(k)!;
}
/** The prep sheets the next event links (lib/plan/tournament.ts), if any. */
async function eventSheets(now: number): Promise<SavedSheet[]> {
  const t = await loadTournament(now);
  return t?.prep.length ? (await savedSheets()).filter((s) => t.prep.includes(s.key)) : [];
}

const sanOf = (fen: string, uci: string) => new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
type Node = { kids: Map<string, Node>; note?: string; tries?: string[] };

type PgnLine = Pick<RepLine, 'color' | 'path' | 'fen' | 'answer' | 'weak' | 'san' | 'from' | 'alts' | 'comment' | 'notes' | 'tries'>;
/** The repertoire of one colour as PGN: one game with sidelines, your other answers, your notes and a comment on each
 *  hole; then a game per set-up position the lines from a [FEN] start begin at (the ones added in the app: addLine).
 *  Each game says whose it is ([Orientation]), so the file read back (bookLines) gives the same lines. */
export function repertoirePgn(lines: PgnLine[], color: 'white' | 'black', title: string, hole: (played: string) => string, oneTree = false): string {
  const starts = new Map<string | undefined, PgnLine[]>([[undefined, []]]);
  const mine = lines.filter((l) => l.color === color), asked = new Map(mine.map((l) => [posKey(l.fen), l]));
  // A move of yours on a line's way that is no answer there (a slip in a game, one the file refutes) would come back from
  // an import as an answer (247): such a line starts from the position after it. `oneTree` (a prep sheet, which holds only
  // some of the lines, for any PGN reader): every line keeps its whole way.
  type Way = { fen: string; from?: string; path: string[] };
  const ways = new Map<string, Way>();
  const wayOf = (path: string[], from?: string): Way => {
    if (!path.length) return { fen: from ?? DEFAULT_POSITION, from, path };
    const k = `${from}|${path.join(' ')}`, had = ways.get(k);
    if (had) return had;
    const w = wayOf(path.slice(0, -1), from), c = new Chess(w.fen), l = asked.get(posKey(w.fen));
    const m = c.move(path[path.length - 1]), uci = m.from + m.to + (m.promotion ?? '');
    const stray = !oneTree && m.color === color[0] && uci !== l?.answer && !l?.alts?.includes(uci);
    const way = stray ? { fen: c.fen(), from: c.fen(), path: [] } : { fen: c.fen(), from: w.from, path: [...w.path, m.san] };
    ways.set(k, way);
    return way;
  };
  for (const l of mine) {
    const { from, path } = wayOf(l.path, l.from);
    (starts.get(from) ?? starts.set(from, []).get(from)!).push({ ...l, path });
  }
  return [...starts].filter(([from, ls]) => ls.length || (!from && starts.size === 1)).map(([from, ls]) => gamePgn(ls, color, title, hole, from)).join('\n');
}

function gamePgn(lines: PgnLine[], color: 'white' | 'black', title: string, hole: (played: string) => string, from?: string): string {
  const root: Node = { kids: new Map() };
  const step = (n: Node, s: string) => n.kids.get(s) ?? n.kids.set(s, { kids: new Map() }).get(s)!;
  // shallowest first: a position's own answer is its main move, whatever deeper line passes it by another
  for (const l of [...lines].sort((a, b) => a.path.length - b.path.length)) {
    const at = l.path.reduce(step, root), n = step(at, sanOf(l.fen, l.answer));
    if (l.weak || l.comment) n.note = l.weak ? hole(l.san) : l.comment;
    for (const u of l.alts ?? []) { const alt = step(at, sanOf(l.fen, u)); if (l.notes?.[u]) alt.note = l.notes[u]; }
    // the moves the file refutes, with their signs, so an import refuses them again (248)
    at.tries = Object.values(l.tries ?? {}).map((x) => (x.comment ? x.line.replace(/^\S+ \S+/, (first) => `${first} {${x.comment}}`) : x.line));
  }
  const num = (ply: number, force: boolean) => (ply % 2 === 0 ? `${ply / 2 + 1}. ` : force ? `${(ply + 1) / 2}... ` : '');
  const say = (san: string, n: Node, ply: number, force: boolean) => `${num(ply, force)}${san}${n.note ? ` {${n.note}}` : ''}`;
  function walk(n: Node, ply: number, force: boolean): string[] {
    const kids = [...n.kids];
    if (!kids.length) return [];
    const [[san, main], ...alts] = kids;
    const out = [say(san, main, ply, force)];
    for (const x of n.tries ?? []) out.push(`(${x})`);
    for (const [s, k] of alts) out.push(`(${[say(s, k, ply, true), ...walk(k, ply + 1, false)].join(' ')})`);
    return [...out, ...walk(main, ply + 1, alts.length > 0 || !!n.tries?.length || !!main.note)];
  }
  return `[Event "${title}"]
[White "${color === 'white' ? 'Me' : '?'}"]
[Black "${color === 'black' ? 'Me' : '?'}"]
[Result "*"]
[Orientation "${color}"]
${from ? `[SetUp "1"]\n[FEN "${from}"]\n` : ''}
${[...walk(root, from ? plyOf(from) : 0, true), '*'].join(' ')}
`;
}

// Imported repertoires: one settings row each (`repbook:<id>`), so they sync; the PGN is kept as compactPgn writes it
// (rows synced or saved before that, as given) and read on load.
const BOOK = 'repbook';
export const MAX_BOOK_CHARS = 200_000; // stored, after compactPgn: a deep repertoire with notes on your moves is well under this
// as given: more than this isn't read at all. Measured (2026-12-04, Node): 200k characters of moves parse in about
// 2.6 s, and saveBook parses twice; movesText refuses more moves than that before any parse, so the rest is notes,
// which only the tokeniser reads (2 MB of them: 60 ms)
export const MAX_RAW_CHARS = 2_000_000;
/** Thrown when a repertoire is still past MAX_BOOK_CHARS once compacted; `size` is the length measured (bookSize). */
export class BookTooBig extends Error {
  constructor(public size: number) { super('size'); }
}
// all imported repertoires together: the sync upload (MAX_SYNC_CHARS, 4M) also carries games and prep sheets
export const MAX_BOOKS_CHARS = 1_000_000;
/** `depth` (W21, "Drill to move N"): your moves after full move N are in line mode but are not cards. */
export type Book = { id: string; name: string; color: 'white' | 'black'; pgn: string; at: number; depth?: number };
export const DEPTHS = [10, 15, 20, 25, 30];
const moveNo = (fen: string) => Number(fen.split(' ')[5]) || 1;

const isBook = (b: unknown): b is Omit<Book, 'id'> => {
  const x = b as Book;
  return typeof x?.name === 'string' && (x.color === 'white' || x.color === 'black') && typeof x.pgn === 'string' && typeof x.at === 'number';
};

export async function loadBooks(): Promise<Book[]> {
  const rows = await db.settings.where('key').startsWith(`${BOOK}:`).toArray();
  return rows.flatMap((r) => (isBook(r.value) ? [{ ...r.value, id: r.key.slice(BOOK.length + 1) }] : [])).sort((a, b) => a.at - b.at);
}

/** The book a colour's prepared positions go to (U16 "Prepare this position"). */
const ADDED = 'mine-';
export const addedId = (color: 'white' | 'black') => `${ADDED}${color}`;

/** U16 "Prepare this position": the opponent's move `reply` from `before`, then your `answer`, as a new game of your
 *  additions book for that colour (one settings row, so it syncs). Throws 'size' past MAX_BOOK_CHARS, 'total' past
 *  MAX_BOOKS_CHARS. */
export async function addLine(color: 'white' | 'black', before: string, reply: string, answer: string, name: string, now = Date.now()): Promise<void> {
  const id = addedId(color);
  const c = new Chess(before);
  const sans = [reply, answer].map((u) => c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san);
  const game = `[Event "${name.replace(/["\\]/g, '')}"]\n[SetUp "1"]\n[FEN "${before}"]\n[Orientation "${color}"]\n\n${sans.join(' ')} *\n`;
  await db.transaction('rw', db.settings, async () => { // read and written in one step: another tab may add a line too
    const all = await loadBooks(), had = all.find((b) => b.id === id);
    const pgn = had ? `${had.pgn.trimEnd()}\n\n${game}` : game;
    if (pgn.length > MAX_BOOK_CHARS) throw new Error('size');
    if (all.reduce((n, x) => n + (x === had ? 0 : x.pgn.length), pgn.length) > MAX_BOOKS_CHARS) throw new Error('total');
    // a new save time: the parse cache (readBook) keys on it
    await db.settings.put({ key: `${BOOK}:${id}`, value: { name: had?.name ?? name, color, pgn, at: now, ...(had?.depth && { depth: had.depth }) } });
  });
}

// W20: move signs, as homework reads them (lib/share/homework.ts): NAGs $1–$6; a move of yours marked ?, ?! or ?? is a
// refuted try, never an answer
const GLYPHS = ['!', '?', '!!', '??', '!?', '?!'];
const REFUTED = new Set([2, 4, 6]);
const glyph = (n: PgnMove) => GLYPHS[(n.nags ?? []).find((x) => x >= 1 && x <= GLYPHS.length)! - 1] ?? '';
const TRY_PLIES = 8; // of the refutation shown
/** The variation from a refuted try on, as Try['line'] says. */
function tryLine(n: PgnMove): string {
  const out: string[] = [];
  for (let x: PgnMove | undefined = n; x && out.length < TRY_PLIES; x = x.kids[0]) {
    const [, side, , , , full] = x.fen.split(' ');
    out.push(`${side === 'w' ? `${full}. ` : out.length ? '' : `${full}... `}${x.san}${glyph(x)}`);
  }
  return out.join(' ');
}

const HEADERS = ['Event', 'ChapterName', 'Orientation', 'SetUp', 'FEN']; // the tags bookLines reads (and FEN's partner)

/** The PGN as stored and synced: per game the tags bookLines reads, the moves with every variation and their signs (!,
 *  ?, !!, ??, !?, ?!: W20), and the comments on your moves (a drill shows them). Other tags, other NAGs, clock and eval
 *  commands and the notes on the opponent's moves go: an annotated correspondence file is mostly those. Throws
 *  PgnMoveError as bookLines does. */
export function compactPgn(pgn: string, color: 'white' | 'black'): string {
  return splitPgns(pgn).map((text) => {
    const tree = parsePgnTree(text);
    const o = tree.headers.Orientation?.toLowerCase();
    const mine = (o === 'white' || o === 'black' ? o : color)[0];
    // every game keeps an [Event] tag: splitPgns starts a game at one
    const tags = HEADERS.flatMap((k) => (tree.headers[k] !== undefined || k === 'Event' ? [`[${k} "${(tree.headers[k] ?? '?').replace(/[\\"]/g, '\\$&')}"]`] : []));
    const noted = (n: PgnMove) => !!n.comment && n.fen.split(' ')[1] === mine;
    const say = (n: PgnMove, force: boolean) => {
      const [, side, , , , full] = n.fen.split(' ');
      return `${side === 'w' ? `${full}. ` : force ? `${full}... ` : ''}${n.san}${glyph(n)}${noted(n) ? ` {${n.comment}}` : ''}`;
    };
    const walk = (kids: PgnMove[], force: boolean): string[] => {
      if (!kids.length) return [];
      const [main, ...alts] = kids;
      const out = [say(main, force)];
      for (const a of alts) out.push(`(${[say(a, true), ...walk(a.kids, noted(a))].join(' ')})`);
      return [...out, ...walk(main.kids, alts.length > 0 || noted(main))];
    };
    return `${tags.join('\n')}\n\n${[...walk(tree.kids, true), '*'].join(' ')}\n`;
  }).join('\n');
}

/** The PGN's moves alone, without parsing: no tags, comments, NAGs, glyphs, move numbers or results. compactPgn always
 *  writes at least this much (it may drop a "12..." after a comment, never a move), so past MAX_BOOK_CHARS the file is
 *  refused before the (slow) parse without refusing one that would fit. */
export const movesText = (pgn: string) =>
  pgn.replace(/^\s*\[.*\]\s*$/gm, '').replace(/\{[^}]*\}|;[^\n]*|\$\d+|[!?]+/g, '')
    .replace(/\d+\.(?:\.\.)?|1-0|0-1|1\/2-1\/2|\*/g, ' ').replace(/\s+/g, ' ').trim();

/** What saveBook stores: compactPgn's text, or the PGN as given if that is shorter (compactPgn writes every move
 *  number and check sign, so a dense file without notes can grow). */
export function bookSize(pgn: string, color: 'white' | 'black'): string {
  const compact = compactPgn(pgn, color);
  return compact.length < pgn.length ? compact : pgn;
}

/** Saves an imported repertoire, as bookSize gives it. Throws 'raw' past MAX_RAW_CHARS as given, BookTooBig ('size')
 *  past MAX_BOOK_CHARS (its moves alone, checked before parsing, or as stored), 'total' past MAX_BOOKS_CHARS with the
 *  ones saved, PgnMoveError at a move it can't play, or 'empty' with none of your moves. */
export async function saveBook(given: Pick<Book, 'name' | 'color' | 'pgn'>, now = Date.now()): Promise<string> {
  const id = now.toString(36);
  const { pgn, read } = checkBook(given, await loadBooks(), id);
  await db.settings.put({ key: `${BOOK}:${id}`, value: { name: given.name, color: given.color, pgn, at: now } });
  await remember({ id, color: given.color, pgn }, read); // the next load reads it from here
  return id;
}

/** saveBook's checks and parse, the books in `others` counting towards MAX_BOOKS_CHARS. */
function checkBook(given: Pick<Book, 'color' | 'pgn'>, others: Book[], id: string) {
  if (given.pgn.length > MAX_RAW_CHARS) throw new Error('raw');
  const floor = movesText(given.pgn).length;
  if (floor > MAX_BOOK_CHARS) throw new BookTooBig(floor);
  const pgn = bookSize(given.pgn, given.color);
  if (pgn.length > MAX_BOOK_CHARS) throw new BookTooBig(pgn.length);
  if (others.reduce((n, x) => n + x.pgn.length, pgn.length) > MAX_BOOKS_CHARS) throw new Error('total');
  const read = bookLines({ id, color: given.color, pgn });
  if (!read.lines.length) throw new Error('empty');
  return { pgn, read };
}

/** W22 "Replace with a new version": the book's PGN replaced (checked as saveBook checks it, without its old copy
 *  towards the total), its id, name, colour, depth and place kept. The cards of moves the new file still accepts in the
 *  same position stay; those of the old file's other moves go, unless another file gives that position. Returns how
 *  many went. Throws as saveBook, or 'gone' if the book was deleted meanwhile. */
export async function replaceBook(id: string, given: string): Promise<number> {
  const all = await loadBooks();
  const old = all.find((b) => b.id === id);
  if (!old) throw new Error('gone');
  const others = all.filter((b) => b !== old);
  const { pgn, read } = checkBook({ color: old.color, pgn: given }, others, id);
  const accepts = new Map(read.lines.map((l) => [l.id, [l.answer, ...(l.alts ?? [])]]));
  const elsewhere = new Set((await Promise.all(others.map(readBook))).flatMap((r) => r?.lines.map((l) => l.id) ?? []));
  for (const l of await gameLines()) elsewhere.add(l.id); // a line from your games keeps its card, as deleteBook keeps them
  const drop = ((await readBook(old))?.lines ?? []).filter((l) => !elsewhere.has(l.id) && !accepts.get(l.id)?.includes(l.answer)).map((l) => `${KEY}:${l.id}`);
  const gone = await db.transaction('rw', db.settings, async () => {
    const had = (await db.settings.bulkGet(drop)).filter(Boolean).length;
    const row = (await db.settings.get(`${BOOK}:${id}`))?.value; // as it is now: the parse above takes a while
    if (!isBook(row)) throw new Error('gone');
    await db.settings.put({ key: `${BOOK}:${id}`, value: { ...row, pgn } });
    await db.settings.bulkDelete(drop);
    return had;
  });
  await remember({ id, color: old.color, pgn }, read);
  return gone;
}

/** W21: "Drill to move N" for a book (undefined: to the end of the file). */
export async function setBookDepth(id: string, depth: number | undefined): Promise<void> {
  await db.settings.where('key').equals(`${BOOK}:${id}`).modify((row) => {
    if (!isBook(row.value)) return;
    const { depth: _d, ...rest } = row.value; void _d;
    row.value = DEPTHS.includes(depth ?? 0) ? { ...rest, depth } : rest;
  });
}

// W23: parsed books, by id and a version of what bookLines reads (the parser's version, the colour and the PGN), in
// memory and in a settings row per book (`repbook-parsed:<id>`, which lib/sync.ts never uploads), so a fresh tab costs
// no parse either. Maps are stored as entry lists, so a backup's JSON copy of the row reads back too. A failed parse is
// kept in memory (undefined), so it isn't retried on each load.
const PARSED = 'repbook-parsed';
const PARSER = 3; // bump when bookLines' output changes: rows cached by an older version are parsed again
type Read = ReturnType<typeof bookLines>;
type Cached = { v: string; lines: RepLine[]; branches: number; chapters: Chapter[]; moves: [string, [string, string][]][] };
/** cyrb53: a 53-bit hash of the PGN, so an edited or replaced book is parsed again. */
function hash(s: string): string {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}
const versionOf = (b: Pick<Book, 'color' | 'pgn'>) => `${PARSER}:${b.color}:${b.pgn.length}:${hash(b.pgn)}`;
const parsed = new Map<string, Promise<Read | undefined>>();
async function remember(b: Pick<Book, 'id' | 'color' | 'pgn'>, read: Read) {
  const v = versionOf(b);
  parsed.set(`${b.id}:${v}`, Promise.resolve(read));
  const value: Cached = { v, lines: read.lines, branches: read.branches, chapters: read.chapters, moves: [...read.moves].map(([k, m]) => [k, [...m]]) };
  await db.settings.put({ key: `${PARSED}:${b.id}`, value }).catch(() => { /* a cache: the next load parses */ });
}
function readBook(b: Book): Promise<Read | undefined> {
  const v = versionOf(b), k = `${b.id}:${v}`;
  const had = parsed.get(k);
  if (had) return had;
  const p = (async () => {
    const c = (await db.settings.get(`${PARSED}:${b.id}`))?.value as Cached | undefined;
    if (c?.v === v && Array.isArray(c.moves)) return { lines: c.lines, branches: c.branches, chapters: c.chapters, moves: new Map(c.moves.map(([key, m]) => [key, new Map(m)])) };
    let read: Read;
    try { read = bookLines(b); } catch { return undefined; /* checked on import; a synced row from a newer reader may not parse here */ }
    await remember(b, read);
    return read;
  })();
  parsed.set(k, p);
  p.catch(() => parsed.delete(k)); // a failed read is tried again
  return p;
}

/** One game of an imported repertoire (a Lichess study's chapter; the additions book's games are one chapter): the ids
 *  of your moves' lines in it, and each line it gives from its start to its end, as UCI moves ("Play through a line"). */
export type Chapter = { key: string; name?: string; color: 'white' | 'black'; ids: string[]; paths: { from: string; moves: string[] }[] };
/** Every move a file gives, by colour and position (`white:<posKey>`): UCI to SAN. */
export type FileMoves = Map<string, Map<string, string>>;

// its cards stay: an inferred line may use them
export const deleteBook = (id: string) => db.settings.bulkDelete([`${BOOK}:${id}`, `${PARSED}:${id}`]);

const plyOf = (fen: string) => (moveNo(fen) - 1) * 2 + (fen.split(' ')[1] === 'b' ? 1 : 0);

/**
 * Each of your moves in the repertoire's PGN as a line to drill, as deep as the PGN goes, shallowest first (W21: by
 * ply, then in the PGN's order, so new cards come a move at a time across the whole file). A game's colour is its
 * [Orientation] tag (Lichess studies write it) or else the repertoire's. A position met again (a transposition, or a
 * second game) keeps its first move, and its other moves are accepted too. W20: a move of yours marked ?, ?! or ?? is a
 * refuted try (`tries` of its position), never accepted; your moves after it in its variation are no lines, and the
 * variation is no line of a chapter's, though the opponent's moves in it stay in `moves`. `branches` counts the lines
 * the PGN gives: its leaves, refuted variations left out.
 */
export function bookLines(b: Pick<Book, 'id' | 'color' | 'pgn'>): { lines: RepLine[]; branches: number; chapters: Chapter[]; moves: FileMoves } {
  const byId = new Map<string, RepLine>();
  const chapters: Chapter[] = [];
  const moves: FileMoves = new Map();
  const tries = new Map<string, Record<string, Try>>();
  let branches = 0;
  for (const text of splitPgns(b.pgn)) {
    const tree = parsePgnTree(text);
    const o = tree.headers.Orientation?.toLowerCase();
    const color = o === 'white' || o === 'black' ? o : b.color;
    const from = posKey(tree.fen) === posKey(new Chess().fen()) ? undefined : tree.fen;
    const event = tree.headers.Event && tree.headers.Event !== '?' ? tree.headers.Event : undefined;
    // the positions you prepared from your games are one chapter, not one per position
    const ch: Chapter = (b.id.startsWith(ADDED) && chapters[0]) || { key: `${b.id}:${chapters.length}`, name: tree.headers.ChapterName || event, color, ids: [], paths: [] };
    if (ch !== chapters[0]) chapters.push(ch);
    const walk = (kids: PgnMove[], path: string[], ucis: string[], prev?: PgnMove, dead = false) => {
      for (const n of kids) {
        const here = `${color}:${posKey(n.fen)}`;
        const mine = n.fen.split(' ')[1] === color[0];
        const tried = mine && !!n.nags?.some((x) => REFUTED.has(x));
        const off = dead || tried;
        if (!(mine && off)) (moves.get(here) ?? moves.set(here, new Map()).get(here)!).set(n.uci, n.san);
        if (tried && !dead) (tries.get(here) ?? tries.set(here, {}).get(here)!)[n.uci] ??= { line: tryLine(n), ...(n.comment && { comment: n.comment }) };
        if (mine && !off) {
          const id = here;
          if (!ch.ids.includes(id)) ch.ids.push(id);
          const had = byId.get(id);
          if (had) {
            if (had.answer !== n.uci && !had.alts?.includes(n.uci)) had.alts = [...(had.alts ?? []), n.uci];
            if (had.answer !== n.uci && n.comment) (had.notes ??= {})[n.uci] ??= n.comment;
          }
          else byId.set(id, {
            id, color, fen: n.fen, path, uci: n.uci, san: n.san, count: 0, reached: 0, drop: 0, weak: false, prefers: false, answer: n.uci, book: b.id,
            ...(n.comment && { comment: n.comment }), ...(prev && { before: prev.fen, reply: prev.uci }), ...(from && { from }),
          });
        }
        if (!n.kids.length && !off) { branches++; ch.paths.push({ from: tree.fen, moves: [...ucis, n.uci] }); }
        walk(n.kids, [...path, n.san], [...ucis, n.uci], mine ? undefined : n, off);
      }
    };
    walk(tree.kids, [], []);
  }
  for (const [id, t] of tries) {
    const l = byId.get(id);
    if (!l) continue;
    l.tries = t;
    // a move the file also gives unmarked elsewhere stays refuted
    const ok = [l.answer, ...(l.alts ?? [])].filter((u) => !t[u]);
    if (!ok.length) { byId.delete(id); continue; }
    if (ok[0] !== l.answer) { l.answer = l.uci = ok[0]; l.san = sanOf(l.fen, ok[0]); delete l.comment; if (l.notes?.[ok[0]]) l.comment = l.notes[ok[0]]; }
    if (l.alts) { l.alts = ok.slice(1); if (!l.alts.length) delete l.alts; }
  }
  return { lines: [...byId.values()].sort((a, b) => plyOf(a.fen) - plyOf(b.fen)), branches, chapters, moves };
}

function addMoves(files: FileMoves, moves: FileMoves | undefined) {
  for (const [k, m] of moves ?? []) { const all = files.get(k) ?? files.set(k, new Map()).get(k)!; for (const [u, s] of m) all.set(u, s); }
}

/** Every imported file's moves, without reading your games (as loadRepertoire's `files`): for checking one game, or
 *  the newest ones, against your files. */
export async function loadFiles(): Promise<FileMoves> {
  const files: FileMoves = new Map();
  for (const read of await Promise.all((await loadBooks()).map(readBook))) addMoves(files, read?.moves);
  return files;
}

/** The analysed games a repertoire is built from (not those held back for your own review), with their openings' moves. */
async function gamesWithMoves() {
  const [all, held] = await Promise.all([db.games.where('analysis').equals('done').toArray(), heldBack()]);
  const games = all.filter((g) => !held.has(g.id));
  const moves = await movesOf(games.map((g) => g.id), REP_PLIES);
  return { games, moves };
}
const gameLines = async () => { const { games, moves } = await gamesWithMoves(); return buildRepertoire(games, moves); };

export async function loadRepertoire(now = Date.now()) {
  // games held back for your own review don't count: a line from one would show the engine's verdict on it
  const { games, moves } = await gamesWithMoves();
  // an imported repertoire's move is the answer wherever it covers a position: the inferred line there (and its hole) gives way
  const [stored, saved, paused, perDay, learn, sheets] = await Promise.all([loadBooks(), loadCards(), newPaused(now), getNewPerDay(), learnToday(now), eventSheets(now)]);
  const taken = new Set<string>(); // positions with a card from a book
  const seen = new Set<string>(); // positions any book gives
  const booked: RepLine[] = [];
  const fileLines: RepLine[] = []; // every imported line, past a book's depth too: line mode plays them
  const files: FileMoves = new Map(); // every imported file's moves, for checking your games against them
  const given = new Map<string, RepLine[]>(); // per position, the lines above: a move of any of your files is an answer there
  const accept = (l: RepLine, from: RepLine) => {
    const more = [from.answer, ...(from.alts ?? [])].filter((u) => u !== l.answer && !l.alts?.includes(u));
    if (more.length) l.alts = [...(l.alts ?? []), ...more];
  };
  const reads = await Promise.all(stored.map(readBook));
  const books = stored.map((b, i) => {
    const read = reads[i];
    const depth = typeof b.depth === 'number' ? b.depth : undefined;
    for (const l of read?.lines ?? []) {
      const had = given.get(l.id) ?? [];
      for (const h of had) accept(h, l);
      if (taken.has(l.id)) continue;
      const x: RepLine = { ...l, bookName: b.name };
      if (had[0]) accept(x, had[0]);
      given.set(l.id, [...had, x]);
      if (!seen.has(l.id)) { seen.add(l.id); fileLines.push(x); }
      if (!depth || moveNo(l.fen) <= depth) { taken.add(l.id); booked.push(x); } // W21: deeper moves are no cards; a later book may still give one
    }
    addMoves(files, read?.moves);
    return { id: b.id, name: b.name, color: b.color, depth, moves: read?.lines.length ?? 0, branches: read?.branches ?? 0, chapters: read?.chapters ?? [] };
  });
  const reach = sheets.map(sheetReach);
  // U15: the positions the next opponent reaches come first (a stable sort: the order stays otherwise); the files' lines
  // shallowest first across all of them, so the day's new ones come from each file, not from the first until it is done
  const lines = [...booked.sort((a, b) => plyOf(a.fen) - plyOf(b.fen)), ...buildRepertoire(games, moves).filter((l) => !seen.has(l.id))]
    .map((l) => (reach.some((r) => r.has(l.id)) ? { ...l, prep: true } : l)).sort((a, b) => Number(!!b.prep) - Number(!!a.prep));
  const cards = currentCards(lines, saved);
  await checkClock(Object.values(cards), now);
  return { lines, cards, due: dueLines(lines, cards, now, paused ? 0 : perDay, learn), games, moves, books, files, fileLines, perDay };
}

/** The lines as a repertoire reads: per colour, grouped by the opponent's first choice (White: 1. e4 c5, 1. e4 e5...;
 *  Black: against 1. e4, against 1. d4...), the most played group first, each group's lines in move order. */
export type LineGroup = { color: 'white' | 'black'; head: string[]; from?: string; lines: RepLine[]; count: number };
export function lineGroups(lines: RepLine[]): LineGroup[] {
  const groups = new Map<string, LineGroup>();
  for (const l of lines) {
    const head = [...l.path, l.san].slice(0, l.color === 'white' ? 2 : 1);
    const k = `${l.color}|${l.from ?? ''}|${head.join(' ')}`;
    const g = groups.get(k) ?? groups.set(k, { color: l.color, head, from: l.from, lines: [], count: 0 }).get(k)!;
    g.lines.push(l);
    g.count += l.count;
  }
  const order = (a: RepLine, b: RepLine) => {
    const x = [...a.path, a.san], y = [...b.path, b.san];
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return x.length - y.length;
  };
  return [...groups.values()].map((g) => ({ ...g, lines: g.lines.sort(order) }))
    .sort((a, b) => Number(a.color === 'black') - Number(b.color === 'black') || b.count - a.count);
}
