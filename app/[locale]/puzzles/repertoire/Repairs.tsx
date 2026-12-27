'use client';

import { useEffect, useState } from 'react';
import { Chess } from 'chess.js';
import { Button, ButtonLink, SectionHead } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import type { loadRepertoire } from '@/lib/openings/repertoire';
import { fenMove } from '@/lib/openings/leftFile';
import { laterCheck, laterMoves, repairPlayOut, type Saved } from '@/lib/openings/repair';
import { San } from '@/components/chess/San';
import type { MoveRow } from '@/lib/types';

type Data = Awaited<ReturnType<typeof loadRepertoire>>;
const SHOWN = 10; // shortcut: the newest repairs only; page them if players keep more

const sanOf = (fen: string, uci: string) => { try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return uci; } };

/** Opening repair's last steps (lib/openings/repair.ts): each repaired line with the step still open (its drill, then one
 *  play-out) and the count from your later games. The count is all it says: no verdict. */
export default function Repairs({ repairs, data, onPractise }: { repairs: Saved[]; data: Data; onPractise: (id: string) => void }) {
  const t = useT();
  const fmt = useFormat();
  const [moves, setMoves] = useState<MoveRow[]>();
  const { games, files, cards } = data;
  useEffect(() => {
    let alive = true;
    laterMoves(repairs, games).then((m) => alive && setMoves(m), () => alive && setMoves([]));
    return () => { alive = false; };
  }, [repairs, games]);
  const live = repairs.filter((r) => files.get(r.id)?.has(r.answer)); // a line deleted from your files is no repair any more
  if (!live.length) return null;
  return (
    <section aria-labelledby="fix-h" className="mt-6 space-y-3">
      <SectionHead id="fix-h">{t('puzzles.rep.fix.title')}</SectionHead>
      <p className="note max-w-[40rem] text-sm text-ink-soft">{t('puzzles.rep.fix.lead')}</p>
        <ul role="list" className="border-y-[1.5px] border-ink divide-y divide-rule-soft">
          {live.slice(0, SHOWN).map((r) => {
            const move = fenMove(r.fen, sanOf(r.fen, r.answer));
            const c = moves && laterCheck(r, games, moves, files.get(r.id)?.keys());
            const playOut = !r.playedOut && repairPlayOut(r);
            return (
              <li key={r.id} data-testid="rep-fix" className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-6">
                <div className="min-w-0 space-y-1">
                  <p className="break-words">
                    <span className="text-ink-soft">{t(r.id.startsWith('white') ? 'puzzles.rep.asWhite' : 'puzzles.rep.asBlack')} </span>
                    <San className="font-medium tabular-nums">{move}</San>
                    {r.gameId && <>{' '}<ButtonLink variant="quiet" href={`/games/${encodeURIComponent(r.gameId)}?ply=${r.ply ?? 0}`}>{t('puzzles.openGame')}</ButtonLink></>}
                  </p>
                  {/* holds its line while the later games load */}
                  <p data-testid="rep-fix-check" className="min-h-5 text-sm tabular-nums">
                    {c && (c.reached ? t('puzzles.rep.fix.count', { reached: c.reached, played: c.played }) : t('puzzles.rep.fix.none', { date: fmt.day(r.at) }))}
                  </p>
                </div>
                {!cards[r.id] ? <Button onClick={() => onPractise(r.id)}>{t('review.practise')}<span className="sr-only"> {move}</span></Button>
                  : playOut && <ButtonLink href={playOut}>{t('puzzles.gaps.playIt')}<span className="sr-only"> {move}</span></ButtonLink>}
              </li>
            );
          })}
        </ul>
    </section>
  );
}
