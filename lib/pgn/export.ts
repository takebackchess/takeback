import { Chess } from 'chess.js';
import { parsePgn } from '@/lib/pgn/parse';
import { LABEL } from '@/lib/analysis/labels';
import { plain } from '@/lib/i18n/format';
import type { GameRow, MoveRow } from '@/lib/types';

const NAG: Partial<Record<string, string>> = { inaccuracy: '$6', mistake: '$2', blunder: '$4', missedWin: '$2' };

const esc = (v: string) => v.replace(/[\\"]/g, '\\$&');

function bestSan(m: MoveRow): string | undefined {
  if (m.bestLine?.[0]) return m.bestLine[0];
  if (!m.bestUci) return undefined;
  try {
    return new Chess(m.fen).move({ from: m.bestUci.slice(0, 2), to: m.bestUci.slice(2, 4), promotion: m.bestUci[4] }).san;
  } catch {
    return undefined;
  }
}

function clk(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function comment(m: MoveRow, bad: boolean, note?: string): string {
  const parts: string[] = [];
  // your own note first; a } would end the PGN comment early
  // `[%` would read as an eval or clock command in other tools
  if (note) parts.push(note.replace(/\s+/g, ' ').replace(/}/g, ')').replace(/\[%/g, '[ %'));
  if (bad) {
    const drop = m.winBefore !== undefined && m.winAfter !== undefined ? ` (-${Math.round(m.winBefore - m.winAfter)}% win)` : '';
    const best = bestSan(m);
    parts.push(`${LABEL[m.cls!]}${drop}.${best ? ` Best was ${best}.` : ''}`);
  }
  if (m.score?.mate !== undefined) parts.push(`[%eval #${m.score.mate}]`);
  // cp ±10000 is the checkmate sentinel: no eval
  else if (m.score?.cp !== undefined && Math.abs(m.score.cp) < 10000) parts.push(`[%eval ${(m.score.cp / 100).toFixed(2)}]`);
  if (m.clockMs !== undefined) parts.push(`[%clk ${clk(m.clockMs)}]`);
  return parts.length ? `{ ${parts.join(' ')} }` : '';
}

function wrap(tokens: string[]): string {
  const lines: string[] = [];
  let cur = '';
  for (const t of tokens) {
    if (cur && cur.length + 1 + t.length > 80) { lines.push(cur); cur = t; } else cur = cur ? `${cur} ${t}` : t;
  }
  return [...lines, cur].join('\n');
}

/** notes: your self-review notes by ply, written as the first part of each move's comment. */
export function annotatedPgn(game: GameRow, moves: MoveRow[], notes: Record<number, string> = {}): string {
  const { headers } = parsePgn(game.pgn);
  headers.Annotator = 'Takeback'; // overwrites e.g. lichess.org, keeping its position
  const result = headers.Result ?? game.result;
  headers.Result = result;
  const head = Object.entries(headers).map(([k, v]) => `[${k} "${esc(v)}"]`).join('\n');

  const tokens: string[] = [];
  let needNum = false; // a black move after a comment/variation repeats its number
  for (const m of moves) {
    const white = m.fen.split(' ')[1] === 'w';
    const n = m.fen.split(' ')[5];
    if (white) tokens.push(`${n}.`); else if (needNum) tokens.push(`${n}...`);
    tokens.push(m.san);
    const bad = !!m.cls && !!NAG[m.cls];
    if (bad) tokens.push(NAG[m.cls!]!);
    const c = comment(m, bad, notes[m.ply]);
    if (c) tokens.push(...c.split(' ')); // word by word, so a long note wraps like the moves
    const line = bad ? m.bestLine : undefined;
    if (line?.length) {
      const v: string[] = [`${n}${white ? '.' : '...'}`];
      line.forEach((s, i) => {
        if (i > 0 && (white ? i % 2 === 0 : i % 2 === 1)) v.push(`${Number(n) + (white ? i / 2 : (i + 1) / 2)}.`);
        v.push(s);
      });
      tokens.push('(', ...v, ')');
    }
    needNum = !!c || !!line?.length;
  }
  tokens.push(result);
  return plain(`${head}\n\n${wrap(tokens)}\n`); // a note typed in Hebrew may carry direction marks
}

export const annotatedPgns = (list: { game: GameRow; moves: MoveRow[]; notes?: Record<number, string> }[]): string =>
  list.map(({ game, moves, notes }) => annotatedPgn(game, moves, notes)).join('\n');

export function pgnFileName(id: string): string {
  return `takeback-${id.replace(/^[^:]*:/, '').replace(/[^A-Za-z0-9_-]/g, '_')}.pgn`;
}

export function downloadPgn(text: string, name: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/x-chess-pgn' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000); // sync revoke can cancel the download in Firefox/Safari
}
