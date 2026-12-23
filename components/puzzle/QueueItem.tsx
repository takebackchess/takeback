'use client';

import { displayName } from '@/lib/names';
import { useEffect, useState, type ReactNode } from 'react';
import PuzzleBoard, { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import MistakeNote from '@/components/puzzle/MistakeNote';
import CriticalBoard from '@/components/puzzle/CriticalBoard';
import type { DueItem } from '@/lib/plan/due';
import { repertoireCard } from '@/components/puzzle/repertoireCard';
import { toSessionStart } from '@/lib/puzzles/session';
import { alsoGood } from '@/lib/puzzles/refute';
import { mistakeLine } from '@/lib/puzzles/mistakeLine';
import { db } from '@/lib/db';
import { LiveBoard } from '@/lib/solo';
import type { MistakeRow } from '@/lib/types';
import { ButtonLink } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';

// One item of the review queue (lib/plan/due.ts), as the Due today page and the home session play it.
export type Result = Parameters<Parameters<typeof PuzzleBoard>[0]['onDone']>[0];

export default function QueueItem({ item, onDone, onJudged, onNext, onHandOff, lead, under, retryText }: { item: DueItem; onDone: (r: Result) => void; onJudged: (id: string, j: { bestListed: boolean; missedKinds: string[] }) => void; onNext: () => void; onHandOff: () => void; lead?: ReactNode; under?: ReactNode; retryText?: string }) {
  const t = useT();
  const fmt = useFormat();
  // D12, the home session: its sentence stands beside the board and its strip under it, the options folded away
  const board = { themes: [], onDone, onJudged, onNext, ...(lead !== undefined && { lead, under, plain: true, retryText }) };
  if (item.kind === 'cards') return <MistakeCard m={item.mistake} board={board} />;
  if (item.kind === 'lines') {
    const l = item.line;
    return (
      <PuzzleBoard {...repertoireCard(l, t)} {...board}
        review={l.comment && <p className="max-w-[40rem] break-words"><span className="font-medium">{t('puzzles.rep.note')}</span> {l.comment}</p>} />
    );
  }
  if (item.kind === 'critical') {
    const c = item.critical;
    return (
      <>
        {!lead && (
          <p className="text-ink-soft">
            {t(c.found ? 'puzzles.critical.found' : 'puzzles.critical.missed')}
          </p>
        )}
        <CriticalBoard c={c} {...board} />
      </>
    );
  }
  if (item.kind === 'missed') {
    const p = item.missed.puzzle;
    return (
      <>
        {!lead && <p className="text-ink-soft">{t(item.missed.fresh ? 'home.session.fresh' : 'home.session.missed')}</p>}
        <PuzzleBoard id={p.id} start={toSessionStart(p)} game={p.game} {...board} themes={p.themes} />
      </>
    );
  }
  // the hand-offs: their pages link back here once the result is in (`from=due`)
  const g = item.kind === 'playouts' ? item.playout.game : undefined;
  const [title, what, href] = item.kind === 'playouts'
    ? [g ? t('puzzles.playout.source', { opponent: displayName(g.userColor === 'white' ? g.black : g.white, t), date: fmt.day(g.date) }) : t('puzzles.fromGame'), '',
      `/puzzles/playout?id=${encodeURIComponent(item.id)}&from=due`]
    : item.kind === 'drills' ? [t(`puzzles.${item.drill}`), t('due.drill', { count: item.n }), `/puzzles/${item.drill}?from=due`]
    : [t(`puzzles.endgames.type.${item.position.type}`), t(`puzzles.endgames.task.${item.position.fen.split(' ')[1] as 'w' | 'b'}.${item.position.goal}`),
      `/puzzles/endgames?id=${encodeURIComponent(item.id)}&from=due`];
  return (
    // a ruled sheet, as every list is: no box, no tile
    <div className="max-w-[48rem] space-y-3 border-y-[1.5px] border-ink py-4">
      <p className="text-title font-semibold"><bdi>{title}</bdi></p>
      {what && <p>{what}</p>}
      <p className="note text-sm text-ink-soft">{t(item.kind === 'drills' ? 'due.handoffDrill' : 'due.handoff')}</p>
      <ButtonLink variant="primary" href={href} onClick={onHandOff}>{t('plan.start')}</ButtonLink>
    </div>
  );
}

// A mistake card as on its own page: the engine's line is read from the stored move first.
export function MistakeCard({ m, board }: { m: MistakeRow; board: Omit<Parameters<typeof PuzzleBoard>[0], 'id' | 'start'> }) {
  const [solution, setSolution] = useState<string[]>();
  useEffect(() => {
    let alive = true;
    const set = (line?: string[]) => alive && setSolution(mistakeLine(m.fen, m.bestUci!, line));
    db.moves.get([m.gameId, m.ply]).then((row) => set(row?.bestLine), () => set()); // no stored line: the best move alone
    return () => { alive = false; };
  }, [m]);
  if (!solution) return <div className={BOARD_COLS}><LiveBoard /><div aria-hidden="true" className="board-diagram w-full max-w-[var(--board-max,480px)] xl:max-w-[var(--board-max,600px)]"><div className="board-frame board-swatch aspect-square" /></div></div>;
  return <PuzzleBoard id={m.id} start={{ fen: m.fen, solution }} alternative={(uci, fen, best) => alsoGood(fen, uci, best)} review={<MistakeNote m={m} solution={solution} />} {...board} />;
}
