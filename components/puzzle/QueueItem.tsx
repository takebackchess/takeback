'use client';

import { displayName } from '@/lib/names';
import { useEffect, useState, type ReactNode } from 'react';
import PuzzleBoard, { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import MistakeNote from '@/components/puzzle/MistakeNote';
import CriticalBoard from '@/components/puzzle/CriticalBoard';
import type { DueItem } from '@/lib/plan/due';
import { repertoireCard } from '@/components/puzzle/repertoireCard';
import { toSessionStart } from '@/lib/puzzles/session';
import { weighOwn } from '@/lib/puzzles/refute';
import { mistakeStart } from '@/lib/puzzles/mistakeLine';
import SoloBar from './SoloBar';
import type { MistakeRow } from '@/lib/types';
import { ButtonLink } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';

// One item of the review queue (lib/plan/due.ts), as the Due today page and the home session play it.
export type Result = Parameters<Parameters<typeof PuzzleBoard>[0]['onDone']>[0];

export default function QueueItem({ item, onDone, onJudged, onNext, onHandOff, onStop, lead, under, retryText, nextText, onShown }: { item: DueItem; onDone: (r: Result) => void; onJudged: (id: string, j: { bestListed: boolean; missedKinds: string[] }) => void; onNext: () => void; onHandOff: () => void; lead?: ReactNode; under?: ReactNode; retryText?: string; nextText?: string;
  /** called once, when the answer is shown or the tries have run out (never for one solved without it) */
  onShown?: () => void;
  onStop?: () => void }) {
  const t = useT();
  const fmt = useFormat();
  // D12, the home session: its sentence stands beside the board and its strip under it, the options folded away
  const board = { themes: [], onStop, onDone, onJudged, onNext, nextText, onShown: onShown && (() => onShown()), ...(lead !== undefined && { lead, under, plain: true, retryText }) };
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
        <PuzzleBoard id={p.id} start={toSessionStart(p)} game={p.game} comesBack {...board} themes={p.themes} />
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

// A mistake card as on its own page: the engine's line and the move before it are read from the stored game first.
export function MistakeCard({ m, board }: { m: MistakeRow; board: Omit<Parameters<typeof PuzzleBoard>[0], 'id' | 'start'> }) {
  const [start, setStart] = useState<Awaited<ReturnType<typeof mistakeStart>>>();
  useEffect(() => {
    let alive = true;
    void mistakeStart(m).then((s) => alive && setStart(s));
    return () => { alive = false; };
  }, [m]);
  if (!start) return <><SoloBar onStop={board.onStop} ownToggle /><div className={BOARD_COLS}><div aria-hidden="true" className="board-diagram w-full max-w-[var(--board-max,480px)] xl:max-w-[var(--board-max,600px)]"><div className="board-frame board-swatch aspect-square" /></div></div></>;
  return <PuzzleBoard id={m.id} start={start} alternative={weighOwn(m)} review={<MistakeNote m={m} solution={start.solution} />} {...board} />;
}
