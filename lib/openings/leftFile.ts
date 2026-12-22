import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { movesOf } from '@/lib/games';
import { cloudEval } from '@/lib/engine/cloud';
import type { Score } from '@/lib/analysis/classify';
import { posKey, type FileMoves } from './repertoire';
import type { GameRow, MoveRow } from '@/lib/types';

// U16: your games against your imported files. Where each game left the file, and whose move did it.
export const CHECK_GAMES = 30; // the newest analysed games
export const CHECK_PLIES = 80; // deeper than any prepared line goes

export type LeftFile = {
  gameId: string; date: number; color: 'white' | 'black'; opponent: string; ply: number; who: 'you' | 'them';
  san: string; uci: string; before: string /* the position before the move */; file: string[] /* the file's moves here, SAN */;
  yours?: MoveRow /* after their move: your move in the game, with its analysis */;
};

/** The first move of the game the file doesn't give, if the game was in the file until then. A game that ran past the
 *  end of the file, or never met it, left nothing. */
export function leftFile(g: GameRow, moves: MoveRow[], files: FileMoves): LeftFile | undefined {
  const ms = [...moves].sort((a, b) => a.ply - b.ply);
  if (ms[0]?.ply !== 1) return undefined;
  for (const [i, m] of ms.entries()) {
    const here = files.get(`${g.userColor}:${posKey(m.fen)}`);
    if (!here) return undefined;
    if (here.has(m.uci)) continue;
    const who = m.fen.split(' ')[1] === g.userColor[0] ? 'you' : 'them';
    const next = ms[i + 1]?.ply === m.ply + 1 ? ms[i + 1] : undefined;
    return {
      gameId: g.id, date: g.date, color: g.userColor, opponent: g.userColor === 'white' ? g.black : g.white, ply: m.ply, who,
      san: m.san, uci: m.uci, before: m.fen, file: [...here.values()], ...(who === 'them' && next && { yours: next }),
    };
  }
  return undefined;
}

/** The newest games' departures from your files, newest first. */
export async function loadLeft(games: GameRow[], files: FileMoves): Promise<LeftFile[]> {
  if (!files.size) return [];
  const recent = [...games].sort((a, b) => b.date - a.date).slice(0, CHECK_GAMES);
  if (!recent.length) return [];
  const rows = await movesOf(recent.map((g) => g.id), CHECK_PLIES);
  const by = new Map<string, MoveRow[]>();
  for (const m of rows) (by.get(m.gameId) ?? by.set(m.gameId, []).get(m.gameId)!).push(m);
  return recent.flatMap((g) => { const l = leftFile(g, by.get(g.id) ?? [], files); return l ? [l] : []; });
}

/** "11...Nd7": a move with its number, read from the position before it (`fen`), so a game from a set-up position
 *  is numbered as its FEN says. */
export function fenMove(fen: string, san: string): string {
  const [, side, , , , full] = fen.split(' ');
  return `${Math.max(1, Number(full) || 1)}${side === 'b' ? '...' : '.'}${san}`;
}

/** An answer "Prepare this position" offers: `played` the move of yours in the game, else (or also) one of the
 *  engine's top moves, with its evaluation (White's) and depth where known. */
export type Reply = { uci: string; san: string; played?: true; score?: Score; depth?: number };
export const TOP = 3;

/** The answers to offer after the opponent left your file: the move you played, then the engine's top moves. With
 *  `cloud` (the engine panel's setting) the Lichess cloud gives up to TOP of them; else, or when it has none, the
 *  stored analysis gives its one. No new search. */
export async function replyChoices(l: LeftFile, cloud: boolean): Promise<Reply[]> {
  const mine = l.yours;
  if (!mine) return [];
  const c = cloud ? await cloudEval(mine.fen, TOP) : null;
  const stored = c ? undefined : await db.evals.get(mine.fen);
  const engine: Omit<Reply, 'san'>[] = c ? c.lines.map((x) => ({ uci: x.pv[0], score: x.score, depth: c.depth }))
    : stored?.bestUci ? [{ uci: stored.bestUci, score: stored.score, depth: stored.depth }]
    : mine.bestUci ? [{ uci: mine.bestUci, ...(mine.depth !== undefined && { depth: mine.depth }) }] : [];
  const out: Reply[] = [];
  for (const r of [{ uci: mine.uci, played: true as const, score: mine.score, depth: mine.depth }, ...engine]) {
    const had = out.find((x) => x.uci === r.uci);
    if (had) { Object.assign(had, { score: r.score ?? had.score, depth: r.depth ?? had.depth }); continue; } // your move is the engine's too
    try {
      const san = new Chess(mine.fen).move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] }).san;
      out.push({ ...r, san });
    } catch { /* not legal here: a stale cache row */ }
  }
  return out;
}
