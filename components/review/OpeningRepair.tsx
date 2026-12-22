'use client';

import { useEffect, useState } from 'react';
import { ButtonLink } from '@/components/ui';
import { T } from '@/components/i18n/T';
import { useT } from '@/components/i18n/I18nProvider';
import RepairButton from '@/components/openings/RepairButton';
import { sanTag } from '@/components/chess/San';
import { loadFiles, numberedPath } from '@/lib/openings/repertoire';
import { fenMove, leftFile, type LeftFile } from '@/lib/openings/leftFile';
import { findRepair, loadRepairs, practiseHref, type Repair } from '@/lib/openings/repair';
import type { GameRow, MistakeRow, MoveRow } from '@/lib/types';

const M = { m: sanTag };
const JUMP = 'min-h-11 text-start link';

/** The review's opening block: where this game left your imported files (V13), and the repair of its opening
 *  (lib/openings/repair.ts): the move that was right there, and one button that puts it in your file and opens its drill.
 *  Both wait while the review still asks for that move (`held`). */
export default function OpeningRepair({ game, moves, mistakes, held, onSelect }: { held: (ply: number) => boolean; game: GameRow; moves: MoveRow[]; mistakes: Map<number, MistakeRow>; onSelect: (ply: number) => void }) {
  const t = useT();
  const [found, setFound] = useState<{ left?: LeftFile; r?: Repair; saved?: boolean }>({});
  useEffect(() => {
    let alive = true;
    Promise.all([loadFiles(), loadRepairs()]).then(([files, saved]) => {
      if (!alive) return;
      const left = leftFile(game, moves, files);
      const r = findRepair(game, moves, mistakes.values(), left, files);
      setFound({ left, r, saved: !!r && saved.some((s) => s.id === r.id) && !!files.get(r.id)?.has(r.answer) }); // a deleted line is offered again
    }, () => {});
    return () => { alive = false; };
  }, [game, moves, mistakes]);
  const { left, r, saved } = found;
  if (!left && !r) return null;
  // the repair's own move, when the file's exit above does not already name it
  const own = r?.ply !== undefined && r.ply !== left?.ply ? r.ply : undefined;
  const answered = own !== undefined && own === left?.yours?.ply && !mistakes.get(own)?.tags.includes('opening_error');
  const asked = r?.ply !== undefined && held(r.ply);
  if (asked && !left && own === undefined) return null;
  return (
    <div data-testid="opening-repair" className="space-y-1">
      {left && (
        <p data-testid="file-exit">
          <button type="button" className={JUMP} onClick={() => onSelect(left.ply)}>
            <T k={left.who === 'you' ? 'review.leftFile' : 'review.theyLeftFile'} vars={{ move: fenMove(left.before, left.san) }} components={M} />
          </button>
        </p>
      )}
      {r && (!asked || own !== undefined) && (
        <>
          <p>
            {own !== undefined && (
              <button type="button" className={`${JUMP} me-1`} onClick={() => onSelect(own)}>
                <T k={answered ? 'review.repair.answered' : 'review.repair.error'} vars={{ move: fenMove(r.fen, r.played!) }} components={M} />
              </button>
            )}
            {asked ? null : r.file ? <T k="review.repair.file" vars={{ moves: r.file.map((s) => fenMove(r.fen, s)).join(', ') }} components={M} />
              : r.san === r.played ? t('review.repair.same')
                : <T k="review.repair.engine" vars={{ line: r.line ? numberedPath(r.line, r.fen) : fenMove(r.fen, r.san) }} components={M} />}
          </p>
          {!asked && <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {saved ? (
              <>
                <ButtonLink href={practiseHref(r.id)}>{t('review.repair.practise')}</ButtonLink>
                <p className="text-sm text-ink-soft">{t('review.repair.saved')}</p>
              </>
            ) : <RepairButton r={r} />}
          </div>}
        </>
      )}
    </div>
  );
}
