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

/** A file's games. A new one starts at any tag line after moves, or at a second [Event]: many programs leave Event out, or put it later. */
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
  return games.map((g) => g.join('\n').trim()).filter(Boolean);
}
