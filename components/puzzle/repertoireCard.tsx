import type { ComponentProps } from 'react';
import { figurines } from '@/components/chess/San';
import type { useT } from '@/components/i18n/I18nProvider';
import type PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import { numberedPath, type RepLine, type Try } from '@/lib/openings/repertoire';
import { alsoGood } from '@/lib/puzzles/refute';

type T = ReturnType<typeof useT>;

/** W20: PuzzleBoard's `tree` for a repertoire drill: a move the file marks as refuted (`find`) says so, with the
 *  file's refutation and note, and counts as wrong. */
export const triesTree = (t: T, find: (uci: string, played: string[]) => Try | undefined) => ({
  branch: (uci: string, played: string[]) => {
    const x = find(uci, played);
    return x && { refuted: [], say: `${t('puzzles.rep.refutedTry', { line: x.line })}${x.comment ? ` ${x.comment}` : ''}` };
  },
  note: () => null,
});

/** One repertoire line as PuzzleBoard asks it, the same on the repertoire's own page, Due and Today. */
export function repertoireCard(l: RepLine, t: T) {
  const once = l.count === 1; // a long game's only visit: "usually" and "times" would be untrue
  const drop = Math.round(l.drop);
  return {
    kind: l.book ? 'file' : l.weak ? 'fix' : 'own',
    id: l.id,
    // an imported line plays the opponent's move first
    start: { fen: l.fen, solution: [l.answer], ...(l.reply && { before: l.before, opening: l.reply }) },
    ask: (
      <div data-testid="rep-ask">
        <p className="tabular-nums">
          <span className="text-ink-soft">{t(l.color === 'white' ? 'puzzles.rep.asWhite' : 'puzzles.rep.asBlack')} </span>
          <span className="font-medium">{figurines(l.path.length ? numberedPath(l.path, l.from) : t('puzzles.rep.start'))}</span>
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          {figurines(l.bookName !== undefined ? t('puzzles.rep.askBook', { name: l.bookName })
            : l.weak ? t(once ? 'puzzles.rep.askFixOnce' : 'puzzles.rep.askFix', { san: l.san, drop })
              : once ? t('puzzles.rep.askOnce') : t('puzzles.rep.askYours', { count: l.count }))}
        </p>
      </div>
    ),
    // the file's other moves here count; where a better move than yours is asked for, any that good is one
    ...(l.alts ? { alternative: async (uci: string) => l.alts!.includes(uci) }
      : l.weak && { alternative: async (uci: string, fen: string, best: string) => uci !== l.uci && alsoGood(fen, uci, best), alsoText: (best: string) => t('puzzles.board.alsoGood', { best }) }),
    ...(l.tries && { tree: triesTree(t, (uci) => l.tries![uci]) }),
  } satisfies Partial<ComponentProps<typeof PuzzleBoard>>;
}
