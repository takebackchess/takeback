import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { movesOf } from '@/lib/games';
import { addLine, loadFiles, posKey, type FileMoves } from './repertoire';
import { CHECK_PLIES, type LeftFile } from './leftFile';
import { playOutHref } from './gaps';
import { dayKey } from '@/lib/plan/day';
import { gameDay } from '@/lib/plan/tournament';
import type { GameRow, MistakeRow, MoveRow } from '@/lib/types';

// Opening repair: from a game's early mistake to a line in your file, its practice, one play-out, and a count of your
// later games that reached the position. The count is read from games; nothing here says "fixed".

type Color = 'white' | 'black';

/** A position of yours that needs a line, and the move to learn there (`answer`, UCI; `san`). `file`: the moves your
 *  file gives there (it already covers the position); else the answer is the stored analysis's, with its stored `line`
 *  (SAN, from the answer on). `before` and `reply`: the opponent's move that led here, which a new line starts with.
 *  `played`: your move in the game. */
export type Repair = {
  id: string /* the line's: `colour:position` */; color: Color; fen: string; answer: string; san: string;
  before?: string; reply?: string; gameId?: string; ply?: number; played?: string; file?: string[]; line?: string[];
};

const uciOf = (m: { from: string; to: string; promotion?: string }) => m.from + m.to + (m.promotion ?? '');
const play = (fen: string, uci: string) => { const c = new Chess(fen); const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return { san: m.san, after: c.fen() }; };

/** Where this game's opening needs repair: your move that left your file (`left`), else your first mistake in the opening
 *  (whatever its pattern: a lost pawn on move 6 comes before a plan gone wrong on move 8), else
 *  your answer to the opponent's move that left the file. The right move is your file's wherever a file gives the
 *  position, else the game's stored analysis; a move your file gives is never called wrong. */
export function findRepair(g: GameRow, moves: MoveRow[], mistakes: Iterable<MistakeRow>, left: LeftFile | undefined, files: FileMoves): Repair | undefined {
  const at = new Map(moves.map((m) => [m.ply, m]));
  const error = [...mistakes].filter((x) => x.phase === 'opening' || x.tags.includes('opening_error')).sort((a, b) => a.ply - b.ply)[0];
  for (const m of [left?.who === 'you' ? at.get(left.ply) : undefined, error && at.get(error.ply), left?.yours]) {
    if (!m || m.fen.split(' ')[1] !== g.userColor[0]) continue;
    const id = `${g.userColor}:${posKey(m.fen)}`;
    const here = files.get(id);
    if (here?.has(m.uci)) continue;
    // after the opponent left the file with nothing stored, your own answer is the line to keep
    const answer = here ? [...here.keys()][0] : m.bestUci ?? (m === left?.yours ? m.uci : undefined);
    const prev = at.get(m.ply - 1);
    // shortcut: a new line starts with the opponent's move, so White's first move gets none; let addLine take a line without one if a player asks
    if (!answer || (!here && !prev)) continue;
    let san;
    try { san = play(m.fen, answer).san; } catch { continue; /* a stale analysis row */ }
    return {
      id, color: g.userColor, fen: m.fen, answer, san, gameId: g.id, ply: m.ply, played: m.san, ...(prev && { before: prev.fen, reply: prev.uci }),
      ...(here ? { file: [...here.values()] } : answer === m.bestUci && m.bestLine?.length && { line: m.bestLine }),
    };
  }
  return undefined;
}

/** A repair from a list of gaps: the opponent's `reply` in `before`, then your `answer` (both SAN). */
export function gapRepair(color: Color, before: string, reply: string, answer: string): Repair | undefined {
  try {
    const c = new Chess(before);
    const r = c.move(reply), fen = c.fen(), a = c.move(answer);
    return { id: `${color}:${posKey(fen)}`, color, fen, answer: uciOf(a), san: a.san, before, reply: uciOf(r) };
  } catch { return undefined; }
}

// One settings row per repaired position (`repair:<line id>`), so backups carry it and sync merges it by key.
const KEY = 'repair';
export type Saved = { id: string; fen: string; answer: string; at: number; gameId?: string; ply?: number; playedOut?: number };
const isSaved = (v: unknown): v is Omit<Saved, 'id'> => { const x = v as Saved; return typeof x?.fen === 'string' && typeof x.answer === 'string' && typeof x.at === 'number'; };

/** The repaired positions, newest first. */
export async function loadRepairs(): Promise<Saved[]> {
  const rows = await db.settings.where('key').startsWith(`${KEY}:`).toArray();
  return rows.flatMap((r) => (isSaved(r.value) ? [{ ...r.value, id: r.key.slice(KEY.length + 1) }] : [])).sort((a, b) => b.at - a.at);
}

/** The one action of a repair: the line goes into your prepared positions (the book named `name`) unless a file already
 *  gives that move there, and the position is noted with the time, so later games can be counted. A position repaired
 *  before keeps its first time. Throws as addLine does. */
export async function repairLine(r: Repair, name: string, now = Date.now()): Promise<void> {
  if (r.before && r.reply && !(await loadFiles()).get(r.id)?.has(r.answer)) await addLine(r.color, r.before, r.reply, r.answer, name, now);
  const key = `${KEY}:${r.id}`;
  await db.transaction('rw', db.settings, async () => {
    if (isSaved((await db.settings.get(key))?.value)) return;
    await db.settings.put({ key, value: { fen: r.fen, answer: r.answer, at: now, ...(r.gameId && { gameId: r.gameId, ply: r.ply }) } });
  });
}

/** The repair's one play-out was played to its end. */
export async function markPlayedOut(id: string, now = Date.now()): Promise<void> {
  await db.settings.where('key').equals(`${KEY}:${id}`).modify((row) => {
    if (isSaved(row.value) && !row.value.playedOut) row.value = { ...row.value, playedOut: now };
  });
}

/** The repertoire's drill, opened on this line. */
export const practiseHref = (id: string) => `/puzzles/repertoire?${new URLSearchParams({ line: id })}`;
/** One play-out of the position the repaired move leads to; the play-out page marks the repair when it ends. Undefined
 *  for a row whose move can't be played (a synced row is the user's to edit). */
export function repairPlayOut(r: Pick<Saved, 'id' | 'fen' | 'answer'>): string | undefined {
  try { return `${playOutHref(play(r.fen, r.answer).after, r.id.startsWith('white') ? 'white' : 'black')}&${new URLSearchParams({ repair: r.id })}`; } catch { return undefined; }
}

/** Played after `at`. A PGN gives the day and no hour, so on that same day a game imported afterwards counts.
 *  shortcut: one played that morning and imported late counts too, until PGN times (UTCTime) are stored. */
function playedAfter(g: GameRow, at: number): boolean {
  if (g.source !== 'pgn' || g.undated) return g.date > at;
  const day = gameDay(g), that = dayKey(at);
  return day > that || (day === that && g.importedAt > at);
}

/** Your dated games played after the repair that reached its position, and in how many of them you played the repaired
 *  move there (`also`: the other moves your file gives). Most players reach one exact position rarely: 0 reached is the
 *  usual answer for a long time. */
export function laterCheck(r: Pick<Saved, 'id' | 'answer' | 'at'>, games: GameRow[], moves: MoveRow[], also: Iterable<string> = []): { reached: number; played: number } {
  const ok = new Set([r.answer, ...also]);
  const later = new Map(games.filter((g) => !g.undated && playedAfter(g, r.at)).map((g) => [g.id, g.userColor]));
  const seen = new Set<string>();
  let played = 0;
  for (const m of [...moves].sort((a, b) => a.ply - b.ply)) {
    const color = later.get(m.gameId);
    if (!color || seen.has(m.gameId) || `${color}:${posKey(m.fen)}` !== r.id) continue;
    seen.add(m.gameId); // a position repeated in one game counts once, by your first move there
    if (ok.has(m.uci)) played++;
  }
  return { reached: seen.size, played };
}

/** The opening moves of the games played after the oldest repair, as deep as a file is checked: laterCheck's moves. */
export async function laterMoves(repairs: Saved[], games: GameRow[]): Promise<MoveRow[]> {
  const from = Math.min(...repairs.map((r) => r.at));
  const later = games.filter((g) => playedAfter(g, from));
  return movesOf(later.map((g) => g.id), CHECK_PLIES);
}
