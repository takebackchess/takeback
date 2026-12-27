'use client';

import { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import type { LineRow } from '@/lib/types';
import { saveResult, sayAgain } from '@/lib/saving';

export type LineMove = { san: string; uci: string; fen: string };
export type Line = { id: string; from: number; moves: LineMove[]; created: number };

/** Replays saved UCI moves from `fen`; stops at the first that is not legal there. */
export function replayLine(fen: string, ucis: string[]): LineMove[] {
  const c = new Chess(fen);
  const out: LineMove[] = [];
  for (const u of ucis) {
    try { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); out.push({ san: m.san, uci: u, fen: c.fen() }); } catch { break; }
  }
  return out;
}

const row = (gameId: string, l: Line): LineRow => ({ id: l.id, gameId, from: l.from, moves: l.moves.map((m) => m.uci), created: l.created });
// by branch point, then oldest first, so the first line made stays the main one in the tree
const order = (a: Line, b: Line) => a.from - b.from || a.created - b.created;

/**
 * Your own lines in one game, saved in this browser. Several can branch from the same or different game moves;
 * a different move in the middle of a line starts a new line that keeps the moves before it.
 */
export function useLines(gameId: string, fens: string[]) {
  const [lines, setLines] = useState<Line[]>([]);
  const [act, setAct] = useState<{ id: string; at: number } | null>(null);

  useEffect(() => {
    let alive = true;
    void db.lines.where('gameId').equals(gameId).toArray().then((rows) => {
      if (!alive) return;
      setLines(rows.flatMap((r) => {
        const moves = r.from < fens.length ? replayLine(fens[r.from], r.moves) : [];
        return moves.length ? [{ id: r.id, from: r.from, moves, created: r.created ?? 0 }] : [];
      }).sort(order));
    });
    return () => { alive = false; };
  }, [gameId, fens]);

  // Shown once saved (or the save failed, and <SaveFailed> says so): a reload right after a line appeared used to cut its write off and lose it.
  const save = (l: Line, at: number) => {
    void saveResult(db.lines.put(row(gameId, l))).catch(() => {}).finally(() => {
      setLines((ls) => (ls.some((x) => x.id === l.id) ? ls.map((x) => (x.id === l.id ? l : x)) : [...ls, l].sort(order)));
      setAct({ id: l.id, at });
    });
  };
  const line = act ? lines.find((l) => l.id === act.id) : undefined;

  /** A move played from the shown position: `from` is the game ply shown when no line is active. */
  const play = (from: number, m: LineMove) => {
    if (line && act) {
      if (line.moves[act.at]?.uci === m.uci) { setAct({ id: line.id, at: act.at + 1 }); return; }
      if (act.at === line.moves.length) {
        save({ ...line, moves: [...line.moves, m] }, act.at + 1);
        return;
      }
    }
    const start = line && act ? line.from : from;
    const prefix = line && act ? line.moves.slice(0, act.at) : [];
    // the same line already exists: open it
    const same = lines.find((l) => l.from === start && prefix.concat(m).every((x, i) => l.moves[i]?.uci === x.uci));
    if (same) { setAct({ id: same.id, at: prefix.length + 1 }); return; }
    const fresh: Line = { id: crypto.randomUUID(), from: start, moves: [...prefix, m], created: Date.now() };
    save(fresh, fresh.moves.length);
  };
  const select = (id: string, at: number) => setAct({ id, at });
  const leave = () => setAct(null);
  const remove = (id: string) => {
    if (act?.id === id) setAct(null);
    sayAgain();
    void saveResult(db.lines.delete(id)).catch(() => {}).finally(() => setLines((ls) => ls.filter((l) => l.id !== id)));
  };
  return { lines, line, at: act?.at ?? 0, play, select, leave, remove };
}
