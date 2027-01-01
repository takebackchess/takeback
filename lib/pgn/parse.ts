import { Chess } from 'chess.js';
import { plainMoves } from '@/lib/pgn/signs';
import type { Score } from '@/lib/types';

export type ParsedPly = { ply: number; fen: string; san: string; uci: string; clockMs?: number; score?: Score };

function parseComment(c: string): { clockMs?: number; score?: Score } {
  const out: { clockMs?: number; score?: Score } = {};
  const clk = /\[%clk (?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\]/.exec(c);
  if (clk) out.clockMs = Math.round((+(clk[1] ?? 0) * 3600 + +clk[2] * 60 + +clk[3]) * 1000);
  const ev = /\[%eval (?:#(-?\d+)|(-?\d+(?:\.\d+)?))\]/.exec(c);
  if (ev) out.score = ev[1] !== undefined ? { mate: +ev[1] } : { cp: Math.round(+ev[2] * 100) };
  return out;
}

// What legitimate files contain and chess.js refuses: a quote escaped in a tag (\"), signs beside the moves (plainMoves), and
// two comments after one move, side by side (Lichess's annotated export) or around a variation. Only the main line is read
// here, so variations go.
function tidy(pgn: string): string {
  let depth = 0;
  return pgn.replace(/^(\s*\[\w+\s+")(.*)("\]\s*)$/gm, (_, a: string, v: string, z: string) => a + v.replace(/\\(.)/g, (_e, c: string) => (c === '"' ? "'" : c)) + z)
    .replace(/^\s*\[\w+\s+".*"\]\s*$|\{[^}]*\}|;[^\n]*|(?:[^{};()[]+|\((?:[QRBN]|e\.?\s?p\.?)\))+|[()]|\[/gm, (tok) => {
      if (tok === '(') { depth++; return ''; }
      if (tok === ')') { if (depth) depth--; return ''; }
      return depth ? ' ' : /^[{;]|^\s*\[/.test(tok) ? tok : plainMoves(tok);
    })
    .replace(/\}\s*\{/g, ' ');
}

export function parsePgn(pgn: string): { headers: Record<string, string>; plies: ParsedPly[] } {
  const chess = new Chess();
  try {
    chess.loadPgn(tidy(pgn));
  } catch {
    throw new Error('invalid pgn');
  }
  const moves = chess.history({ verbose: true });
  if (moves.length === 0) throw new Error('invalid pgn');
  const comments = new Map(chess.getComments().map((c) => [c.fen, c.comment]));
  const plies = moves.map((m, i) => ({
    ply: i + 1,
    fen: m.before,
    san: m.san,
    uci: m.from + m.to + (m.promotion ?? ''),
    ...parseComment(comments.get(m.after) ?? ''),
  }));
  return { headers: chess.getHeaders(), plies };
}

/** A PGN file's text. Older desktop chess programs save Latin-1, where a UTF-8 reading breaks every accented name. */
export async function readPgnFile(file: Blob): Promise<string> {
  const bytes = await file.arrayBuffer();
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

const RESULT = /^(?:1[-–]0|0[-–]1|1\/2[-–]1\/2|½[-–]½|\*)$/;
const NUMBER = /^\d+[.…](?!\d)/; // "12.", not the date 21.12.2026
const SAN = /^(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8]|O-O)/;

/** One stretch without new tags as its games (458): a new one starts at a second "1." or at moves after a result, never inside a comment or a variation. */
function splitMoves(text: string): string[] {
  const starts = [0];
  let depth = 0, moves = false, over = false;
  for (const m of text.matchAll(/^\s*\[\w+\s+".*"\]\s*$|^%.*|\{[^}]*\}|;.*|[()]|[^\s(){};]+|[{}]/gm)) {
    const tok = m[0];
    if (tok === '(') depth++;
    else if (tok === ')') { if (depth) depth--; }
    else if (depth || /^(?:\s*\[|[%{};])/.test(tok)) continue;
    else if (RESULT.test(tok)) over = true;
    else if (NUMBER.test(tok) || SAN.test(tok)) {
      // "1..." and "1. ..." go on with the same game
      if (over || (moves && /^1\.(?!\s*[.…])/.test(text.slice(m.index, m.index + 9)))) { starts.push(m.index); over = false; }
      moves = true;
    }
  }
  return starts.map((at, i) => text.slice(at, starts[i + 1]));
}

/** A file's games. A new one starts at any tag line after moves, or at a second [Event]: many programs leave Event out, or put it later.
 *  Games without any tags are told apart by their moves (splitMoves). */
export function splitPgns(text: string): string[] {
  const games: string[][] = [[]];
  let moves = false, event = false;
  for (const line of text.split(/\r?\n/)) {
    const tag = /^\[(\w+\s+"|Event\s)/.test(line), named = /^\[Event\s/.test(line);
    if (tag && (moves || (named && event))) { games.push([]); moves = event = false; }
    event ||= named;
    if (!tag && /^\s*[^\s;%]/.test(line)) moves = true;
    games.at(-1)!.push(line);
  }
  return games.flatMap((g) => splitMoves(g.join('\n'))).map((g) => g.trim()).filter(Boolean);
}
