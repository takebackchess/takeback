'use client';

import { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import DrillResult, { useDrillLine } from '@/components/puzzle/DrillResult';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { db } from '@/lib/db';
import type { Critical } from '@/lib/puzzles/critical';
import { tryMove, winCost } from '@/lib/puzzles/line';
import type { MoveRow } from '@/lib/types';

type Board = Omit<Parameters<typeof PuzzleBoard>[0], 'id' | 'start' | 'result' | 'resultView'>;

// A critical moment on the puzzle board, ending on the shared drill result: the engine line to step, what the
// second-best move costs, the game move and its cost. Used by /puzzles/critical and the Due today queue.
export default function CriticalBoard({ c, ...board }: Board & { c: Critical; onNext: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const [row, setRow] = useState<MoveRow>(); // its engine line and the game move, read while the position is solved
  useEffect(() => {
    let alive = true;
    db.moves.get([c.gameId, c.ply]).then((r) => alive && setRow(r), () => {});
    return () => { alive = false; };
  }, [c.gameId, c.ply]);
  const line = useDrillLine(c.fen, row?.bestLine);
  const best = tryMove(new Chess(c.fen), c.bestUci)?.san ?? c.bestUci;
  const result = (solved: boolean) => (
    <DrillResult testid="critical-result" verdict={t(solved ? 'puzzles.critical.solved' : 'puzzles.critical.failed', { san: best })} line={line}
      orientation={c.fen.split(' ')[1] === 'b' ? 'black' : 'white'} played={row?.san} playedScore={row?.score} cost={row && winCost(row)} best={row?.uci === c.bestUci}
      gameHref={`/games/${encodeURIComponent(c.gameId)}?ply=${c.ply}`} nextLabel={t('puzzles.board.next')} onNext={board.onNext}>
      <p data-testid="critical-gap">{t('puzzles.critical.gap', { gap: fmt.percent(c.gap / 100) })}</p>
    </DrillResult>
  );
  return <PuzzleBoard id={c.id} start={{ fen: c.fen, solution: [c.bestUci] }} {...board} result={result}
    resultView={line.moved ? line.view ?? { fen: c.fen } : undefined} />;
}
