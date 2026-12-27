'use client';

import { useMemo } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { PanelArt } from '@/components/comic/Panel';
import { Twice } from '@/components/ui/Pen';
import { SectionHead } from '@/components/ui/SectionHead';
import { mainTag, parseInitialMs, timeControlOf } from '@/lib/analysis/tags';
import { incrementMs, spentMs } from '@/lib/clock';
import { mistakeStrip } from '@/lib/comic/story';
import { RUSHED_MS, clock } from '@/lib/session';
import { isMine } from '@/lib/review/self';
import { fenPly, moveNo } from '@/lib/puzzles/line';
import type { GameRow, MistakeRow, MoveRow } from '@/lib/types';

const TOP = 3;
type Props = { game: GameRow; moves: MoveRow[]; mistakes: Map<number, MistakeRow>; ply: number };

/** The game's costliest moves of yours: at most three, in game order. */
export const topMoments = (mistakes: Map<number, MistakeRow>) =>
  [...mistakes.values()].sort((a, b) => b.winDrop - a.winDrop).slice(0, TOP).sort((a, b) => a.ply - b.ply);

// The moments with the time each got, and your time on every move.
function useMoments({ game, moves, mistakes }: Pick<Props, 'game' | 'moves' | 'mistakes'>) {
  return useMemo(() => {
    const initialMs = parseInitialMs(timeControlOf(game)), incMs = incrementMs(timeControlOf(game));
    const spent = (i: number) => (i < 0 ? undefined : spentMs(moves, i, initialMs, incMs, timeControlOf(game)));
    return {
      top: topMoments(mistakes).map((m) => {
        const i = moves.findIndex((x) => x.ply === m.ply);
        return { m, san: moves[i]?.san, ms: spent(i) };
      }),
      trace: moves.flatMap((x, i) => (isMine(game, x) ? [{ ply: x.ply, ms: spent(i) }] : [])),
    };
  }, [game, moves, mistakes]);
}

/** Where to start in a game, beside the board: the moments as a row of panels, each the move that was played, in red. A press
 *  puts the position before the move on the board; that panel has the yellow frame. What was better is not said here: the
 *  note under the row keeps it until it is asked for (GameReview). */
export default function Moments({ onSelect, ...p }: Props & { onSelect: (ply: number) => void }) {
  const t = useT();
  const { top } = useMoments(p);
  // no bubble: at this width its words could not be read. The piece stands low, under the caption; a wide panel shows more of the board,
  // and turns to its middle: beside a rook's file half of it would be empty.
  const art = useMemo(() => top.map(({ m }) => {
    const p = mistakeStrip({ fen: m.fen, uci: m.playedUci, line: [] })[0], file = p.on.charCodeAt(0) - 97, x = p.me === 'w' ? file : 7 - file;
    return { ...p, tone: 'red' as const, say: undefined, dy: -0.3, ...(top.length > 1 ? { span: 3.9 } : { span: 7, dx: Math.min(5, Math.max(2, x)) - x }) };
  }), [top]);
  if (!top.length) return null;
  return (
    <section aria-labelledby="moments-h" data-testid="review-moments" className="space-y-3">
      {/* beside the board (lg) it sits right under the page header, whose rule is its rule */}
      <SectionHead id="moments-h" className="lg:border-t-0 lg:pt-0">{t('review.moments.title')}</SectionHead>
      <p>{t('review.moments.lead')}</p>
      <ol className="c-moments" data-n={top.length}>
        {top.map(({ m, san, ms }, i) => {
          const on = m.ply === p.ply || m.ply === p.ply + 1, tag = mainTag(m.tags);
          return (
            <li key={m.ply}>
              <button type="button" aria-current={on ? 'true' : undefined} onClick={() => onSelect(m.ply - 1)}>
                <div className={`c-panel ${on ? 'c-on' : ''}`}><PanelArt p={art[i]} cap={`${moveNo(m.fen)} ${san ?? ''}`} /></div>
                <span className="block text-sm font-semibold">{tag ? t(`tag.${tag}`) : t('review.moments.cost', { drop: Math.round(m.winDrop) })}</span>
                {ms !== undefined && ms < RUSHED_MS && <span className="block text-sm"><Twice>{t('review.moments.after', { time: clock(ms) })}</Twice></span>}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Under the board: your thinking time on each move, the moments marked and the move on the board outlined. */
export function MomentsTrace(p: Props) {
  const t = useT();
  const { top, trace } = useMoments(p);
  if (!top.length || !trace.some((x) => x.ms !== undefined)) return null;
  const max = Math.min(120_000, Math.max(1000, ...trace.map((x) => x.ms ?? 0)));
  return (
    <figure data-testid="review-trace" className="mt-4 border-t-[1.5px] border-ink pt-3">
      <div aria-hidden="true" className="flex h-[4.5rem] items-end gap-px sm:gap-[3px]">
        {trace.map((x) => (
          <span key={x.ply} style={{ height: `${Math.max(4, Math.round((Math.min(x.ms ?? 0, max) / max) * 100))}%` }}
            className={`flex-1 ${top.some((y) => y.m.ply === x.ply) ? 'bg-danger' : x.ply === p.ply ? 'bg-now' : 'bg-rule-strong'} ${x.ply === p.ply ? 'outline-[1.5px] outline-offset-2 outline-ink' : ''}`} />
        ))}
      </div>
      <div aria-hidden="true" className="mt-2 flex justify-between text-sm text-ink-soft">
        <span>{t('review.moments.move', { n: Math.ceil(fenPly(p.moves[0].fen) / 2) })}</span>
        <span>{t('review.moments.move', { n: Math.ceil(fenPly(p.moves[p.moves.length - 1].fen) / 2) })}</span>
      </div>
      <figcaption className="mt-1.5 text-sm text-ink-soft">{t('review.moments.strip')}</figcaption>
    </figure>
  );
}
