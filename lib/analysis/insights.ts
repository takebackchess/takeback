import { TAGGED, detectTags, parseInitialMs, timeControlOf } from '@/lib/analysis/tags';
import type { MoveClass } from '@/lib/analysis/classify';
import { endgameType, phaseOf } from '@/lib/analysis/motifs';
import { incrementMs, spentMs } from '@/lib/clock';
import type { Analysis } from '@/lib/engine/uci';
import type { GameRow, MistakeRow, MoveRow, OpportunityRow } from '@/lib/types';

// lines[i] is the engine result for the position before moves[i] (P(i)); undefined for terminal positions.
export function gameInsights(
  game: GameRow,
  moves: MoveRow[],
  lines: (Analysis | undefined)[],
  errors: ReadonlySet<MoveClass> = TAGGED, // the classes tagged as errors (tags.ts taggedFor)
): { mistakes: MistakeRow[]; opportunities: OpportunityRow[] } {
  const user = game.userColor === 'white' ? 'w' : 'b';
  const initialMs = parseInitialMs(timeControlOf(game));
  const incMs = incrementMs(timeControlOf(game));
  const mistakes: MistakeRow[] = [];
  const opportunities: OpportunityRow[] = [];

  moves.forEach((m, i) => {
    if (m.fen.split(' ')[1] !== user) return;
    const cls = m.cls!;
    const winBefore = m.winBefore!;
    const winAfter = m.winAfter!;
    const clockBeforeMs = i >= 2 ? moves[i - 2].clockMs : initialMs; // the mover's previous clock
    const { available, missed } = detectTags({
      fen: m.fen, played: m.uci, best: lines[i]?.bestUci ?? undefined, bestPv: lines[i]?.pv ?? [],
      replyPv: lines[i + 1]?.pv ?? [], scoreBefore: lines[i]?.score, scoreAfter: m.score,
      winBefore, winAfter, cls, clockBeforeMs, initialMs, incrementMs: incMs, errors,
    });
    const phase = phaseOf(m.fen);
    const bad = errors.has(cls);
    opportunities.push({
      gameId: game.id, ply: m.ply, date: game.date, ...(game.undated && { undated: true as const }), phase,
      endgame: phase === 'endgame' ? endgameType(m.fen) : undefined,
      spentMs: spentMs(moves, i, initialMs, incMs, timeControlOf(game)),
      bad, available, missed, cls,
    });
    if (bad)
      mistakes.push({
        id: `${game.id}:${m.ply}`, gameId: game.id, ply: m.ply, fen: m.fen, playedUci: m.uci,
        bestUci: m.bestUci, tags: missed, winDrop: winBefore - winAfter, phase, cls,
      });
  });
  return { mistakes, opportunities };
}
