'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { figurines } from '@/components/chess/San';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import { guideFor, numbered, type GuideId, type Position } from '@/lib/openings/guides';
import { openingName } from '@/lib/openings';
import { db } from '@/lib/db';

/** The board on the left over both rows, its head and its text on the right. On a phone: head, board, text. */
export function Split({ label, head, board, children }: { label: string; head: ReactNode; board: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={label} className={`${BOARD_COLS} side:grid-rows-[auto_1fr] [--board-above:7rem]`}>
      <div className="min-w-0 side:col-start-2">{head}</div>
      <div className="side:col-start-1 side:row-span-2 side:row-start-1">{board}</div>
      <div className="min-w-0 space-y-4 side:col-start-2">{children}</div>
    </section>
  );
}

/** A line of moves as a row of buttons, the current one marked; `bad` is the ply (from 1) of a mistake, in red. */
export function LineMoves({ line, at, go, from = 0, bad, label }: { line: string[]; at: number; go: (n: number) => void; from?: number; bad?: number; label: string }) {
  return (
    <ol aria-label={label} dir="ltr" className="flex flex-wrap gap-x-1 tabular-nums">
      {line.map((san, i) => (
        <li key={i}>
          <button type="button" aria-current={i + 1 === at ? 'step' : undefined} disabled={i + 1 < from} onClick={() => go(i + 1)}
            className={`min-h-8 px-1 max-sm:min-h-11 disabled:text-ink-soft ${i + 1 === at ? 'bg-now text-on-now' : 'enabled:hover:bg-surface-2'} ${i + 1 === bad ? `font-bold ${i + 1 === at ? '' : 'text-danger'}` : ''}`}>
            {figurines(i % 2 && i ? san : numbered(line, i))}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** A position shown for a moment (a move that is taken back again), then nothing. */
export function useFlash(ms = 700): [Position | null, (p: Position) => void] {
  const [shown, setShown] = useState<Position | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const flash = useCallback((p: Position) => {
    clearTimeout(timer.current);
    setShown(p);
    timer.current = setTimeout(() => setShown(null), ms);
  }, [ms]);
  return [shown, flash];
}

export type OwnGames = Partial<Record<GuideId, { name: string; count: number }[]>>;
let reading: Promise<OwnGames> | null = null; // one read for all the rows that ask at once
async function readOwnGames(): Promise<OwnGames> {
  const names = new Map<string, number>();
  await db.games.each((g) => { const n = openingName(g.pgn, []); names.set(n, (names.get(n) ?? 0) + 1); });
  const by: OwnGames = {};
  for (const [name, count] of [...names].sort((a, b) => b[1] - a[1])) {
    const g = guideFor(name);
    if (g) (by[g.id] ??= []).push({ name, count });
  }
  return by;
}
/** The player's games by guide, under the names Games files them by (its ?opening= filter), most played first. */
export function useOwnGames(): OwnGames {
  const [own, setOwn] = useState<OwnGames>({});
  useEffect(() => {
    let live = true;
    (reading ??= readOwnGames().finally(() => { reading = null; })).then((by) => live && setOwn(by), () => {}); // no games to read: the guides stand without them
    return () => { live = false; };
  }, []);
  return own;
}
