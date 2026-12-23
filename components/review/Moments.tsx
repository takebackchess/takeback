'use client';

import { useMemo } from 'react';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { San } from '@/components/chess/San';
import { Circled, Corrected, Twice } from '@/components/ui/Pen';
import { SectionHead } from '@/components/ui/SectionHead';
import { mainTag, parseInitialMs, timeControlOf } from '@/lib/analysis/tags';
import { incrementMs, spentMs } from '@/lib/clock';
import { toSan } from '@/lib/play/game';
import { trainHref } from '@/lib/puzzles/targets';
import { RUSHED_MS, clock } from '@/lib/session';
import { isMine } from '@/lib/review/self';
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
        return { m, san: moves[i]?.san, ms: spent(i), best: m.bestUci ? toSan(m.fen, m.bestUci) : null };
      }),
      trace: moves.flatMap((x, i) => (isMine(game, x) ? [{ ply: x.ply, ms: spent(i) }] : [])),
    };
  }, [game, moves, mistakes]);
}

/** D12: where to start in a game, beside the board. One sentence, then the moments as rows: a press puts the position
 *  before the move on the board, and a tagged one links to its practice. The better move waits behind "Show", which
 *  opens the moment and gives it in one press (`opened`: the plies already shown). D13: each row is a line of your
 *  scoresheet with the coach's red pen on it: the move ringed, a rushed time underlined twice, the move that was there.
 *  The row on the board is yellow. */
export default function Moments({ onSelect, onShow, opened, ...p }: Props & { onSelect: (ply: number) => void; onShow: (ply: number) => void; opened: ReadonlySet<number> }) {
  const t = useT();
  const { top } = useMoments(p);
  if (!top.length) return null;
  return (
    <section aria-labelledby="moments-h" data-testid="review-moments" className="space-y-3">
      {/* beside the board (lg) it sits right under the page header, whose rule is its rule */}
      <SectionHead id="moments-h" className="lg:border-t-0 lg:pt-0">{t('review.moments.title')}</SectionHead>
      <p>{t('review.moments.lead')}</p>
      <ol className="border-t-[1.5px] border-ink">
        {top.map(({ m, san, ms, best }) => {
          const on = m.ply === p.ply || m.ply === p.ply + 1, move = `${Math.ceil(m.ply / 2)}${m.ply % 2 ? '.' : '...'} ${san ?? ''}`, tag = mainTag(m.tags), href = tag && trainHref(tag);
          return (
            <li key={m.ply} className={`flex items-center gap-x-3 border-b border-rule last:border-b-0 ${on ? 'bg-now text-on-now' : ''}`}>
              <button type="button" aria-current={on ? 'true' : undefined} onClick={() => onSelect(m.ply - 1)}
                className={`flex min-h-11 min-w-0 flex-1 flex-col gap-y-1 px-4 py-2 text-start transition-colors duration-150 ${on ? '' : 'hover:bg-surface-2'}`}>
                <span className="flex flex-wrap items-center gap-x-7 gap-y-2 ps-2 text-title font-semibold tabular-nums">
                  <Circled><San>{move}</San></Circled>
                  {ms !== undefined && (ms < RUSHED_MS
                    ? <Twice><span className="sr-only">{t('review.moments.after', { time: '' })}</span>{clock(ms)}</Twice>
                    : <span className={`text-base font-normal ${on ? '' : 'text-ink-soft'}`}>{t('review.moments.after', { time: clock(ms) })}</span>)}
                  {best && best !== san && opened.has(m.ply) && <Corrected><span className="sr-only">{t('review.moments.best')} </span><San>{best}</San></Corrected>}
                </span>
                <span className={`text-sm ${on ? '' : 'text-ink-soft'}`}>{tag ? t(`tag.${tag}`) : t('review.moments.cost', { drop: Math.round(m.winDrop) })}</span>
              </button>
              {best && best !== san && !opened.has(m.ply) && (
                <button type="button" aria-label={`${t('review.moments.showBest')}: ${move}`} onClick={() => onShow(m.ply)} className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center link last:me-4">{t('review.moments.show')}</button>
              )}
              {href && (
                <Link href={href} className="me-4 inline-flex min-h-11 shrink-0 items-center link">
                  {t('review.practise')}<span className="sr-only">: {t(`tag.${tag!}`)}</span>
                </Link>
              )}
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
        <span>{t('review.moments.move', { n: 1 })}</span>
        <span>{t('review.moments.move', { n: Math.ceil(p.moves.length / 2) })}</span>
      </div>
      <figcaption className="mt-1.5 text-sm text-ink-soft">{t('review.moments.strip')}</figcaption>
    </figure>
  );
}
