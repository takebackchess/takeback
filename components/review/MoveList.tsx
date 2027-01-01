import { Fragment, useEffect, useMemo, useRef, type ReactNode } from 'react';
import type { MoveRow } from '@/lib/types';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { formatScore } from '@/lib/analysis/score';
import { GLYPH } from './classes';
import MoveSign from './MoveSign';

// the shown move: tinted, with a soft accent ring (D11), drawn inside so the list's edge never clips it
const HERE = `bg-[color-mix(in_srgb,var(--accent)_12%,var(--surface))] font-bold text-ink ring-1 ring-inset ring-[color-mix(in_srgb,var(--accent)_35%,transparent)]`;
import type { Note } from '@/lib/analysis/notes';
import { badOf, markOf } from '@/lib/analysis/mark';
import { localSan } from '@/lib/play/notation';
import { fenPly } from '@/lib/puzzles/line';
import { variationTree, type VarLine, type VarNode } from '@/lib/review/variations';
import { San } from '@/components/chess/San';

export type Vars = { lines: VarLine[]; active: { id: string; at: number } | null; onSelect: (from: number, id: string, at: number) => void };

// "12." before a White move; "12..." before a Black move that starts a sequence.
const num = (ply: number, start: boolean) => (ply % 2 ? `${(ply + 1) / 2}. ` : start ? `${ply / 2}... ` : '');

// evals: each move's engine score after it (the strong level).
// noted[i]: the plan notes on moves[i], marked with a dot.
// vars: your saved lines, shown as a tree under the game move they branch from.
// marked: self-review, which hides every engine mark and shows only the moves you marked as mistakes.
export default function MoveList({ moves, ply, onSelect, evals = false, noted = [], vars, marked }: { moves: MoveRow[]; ply: number; onSelect: (ply: number) => void; evals?: boolean; noted?: Note[][]; vars?: Vars; marked?: ReadonlySet<number> }) {
  const t = useT(), locale = useLocale();
  const list = useRef<HTMLOListElement>(null);
  const active = vars?.active;
  // Keep the current move in view inside the list (a deep link to ?ply=55 would otherwise show moves 1-11), without scrolling the page.
  useEffect(() => {
    const ol = list.current, el = ol?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!ol || !el) return;
    if (el.offsetTop < ol.scrollTop || el.offsetTop + el.offsetHeight > ol.scrollTop + ol.clientHeight) ol.scrollTop = el.offsetTop - ol.clientHeight / 2;
  }, [ply, active?.id, active?.at]);

  // a game from a set-up position is numbered, and its sides stand, as its board says
  const off = moves.length ? fenPly(moves[0].fen) - moves[0].ply : 0;

  const lines = vars?.lines;
  const trees = useMemo(() => {
    const out = new Map<number, VarNode[]>();
    for (const l of lines ?? []) if (!out.has(l.from)) out.set(l.from, variationTree(lines!, l.from));
    return out;
  }, [lines]);

  // A sequence of moves: the first choice continues, the others follow it in brackets (the usual notation).
  const seq = (from: number, nodes: VarNode[], start: boolean): ReactNode[] => {
    const [main, ...alts] = nodes;
    if (!main) return [];
    const here = !!active && main.ids.includes(active.id) && active.at === main.depth;
    const out: ReactNode[] = [
      <button key={main.uci + main.depth} type="button" data-testid="var-move" aria-current={here ? 'true' : undefined}
        onClick={() => vars!.onSelect(from, active && main.ids.includes(active.id) ? active.id : main.ids[0], main.depth)}
        className={`rounded-md px-1 py-0.5 hover:bg-surface-2 ${here ? HERE : ''}`}>
        {num(main.ply + off, start)}<San>{main.san}</San>
      </button>,
    ];
    for (const a of alts) out.push(<span key={'(' + a.uci + a.depth} className="text-ink-soft">(</span>, ...seq(from, [a], true), <span key={')' + a.uci + a.depth} className="text-ink-soft">)</span>);
    return out.concat(seq(from, main.children, alts.length > 0));
  };
  const tree = (from: number) => {
    const nodes = trees.get(from);
    if (!nodes) return null;
    const after = from ? `${num(from + off, true)}${moves[from - 1].san}` : t('review.start');
    return (
      <li key={'v' + from} className="col-span-2 my-1 snap-start ms-2 border-s border-rule ps-2 text-sm text-ink-soft" data-testid="variations">
        <p role="group" aria-label={t('review.line.title', { move: localSan(after, locale) })} className="flex flex-wrap items-baseline gap-x-0.5">
          {seq(from, nodes, true)}
        </p>
      </li>
    );
  };

  // Rows of one fixed height (44px on a phone, a tap target), the list exactly 10 (phone 8) of them tall plus its frame,
  // and every row a snap point: the list always starts and ends on a row boundary, no row cut in half.
  const praised = useMemo(() => new Map(moves.flatMap((m, i) => {
    const k = markOf(m, moves[i - 1]);
    return k === 'brilliant' || k === 'great' ? [[m.ply, k] as const] : [];
  })), [moves]);
  // shortcut: a saved line between moves is taller than a row, so below one the last row can still be cut; fine while lines are rare.
  return (
    <ol ref={list} className="c-moves relative grid content-start max-h-[calc(22.5rem+2*var(--line))] snap-y snap-mandatory grid-cols-2 gap-x-1 overflow-y-auto tabular-nums max-sm:max-h-[calc(22rem+2*var(--line))]" aria-label={t('review.moves')}>
      {tree(0)}
      {moves.map((m) => (
        <Fragment key={m.ply}>
          {/* explicit columns, so a variation between a White and a Black move doesn't shift the Black move */}
          <li className={`snap-start ${(m.ply + off) % 2 ? 'col-start-1' : 'col-start-2'}`}>
            <button type="button" data-testid="move" aria-current={m.ply === ply && !active ? 'true' : undefined} onClick={() => onSelect(m.ply)}
              className={`flex h-9 w-full flex-wrap content-start overflow-hidden rounded-md px-1.5 text-start leading-9 hover:bg-surface-2 max-sm:h-11 max-sm:leading-[2.75rem] ${m.ply === ply ? HERE : ''}`}>
              {/* in a row too narrow for all, the engine's number drops out of sight: never the move or its sign */}
              <span className="max-w-full truncate">
                <span className="text-ink-soft">{num(m.ply + off, m === moves[0])}</span>
                {marked ? <><San>{m.san}</San>{marked.has(m.ply) && <><span className="font-bold text-accent" aria-hidden="true"> ?</span><span className="sr-only">, {t('self.markedShort')}</span></>}</>
                : <><San>{m.san}</San>
                {noted[m.ply - 1]?.length > 0 && <><span aria-hidden="true" className="ms-1 inline-block size-1.5 rounded-full bg-accent align-middle" /><span className="sr-only">, {t('review.hasNote')}</span></>}
                {praised.has(m.ply) && <><MoveSign sign={praised.get(m.ply)!} className="ms-0.5 inline-block size-5 align-[-0.25em]" /><span className="sr-only">, {t(`grade.${praised.get(m.ply)!}`)}</span></>}
                {badOf(m) && (
                  <>
                    <MoveSign sign={GLYPH[badOf(m)!]} className="ms-0.5 inline-block size-5 align-[-0.25em]" />
                    <span className="sr-only">, {t(`cls.${badOf(m)!}`)}</span>
                  </>
                )}
                </>}
              </span>
              {!marked && evals && m.score && <span data-testid="move-eval" className="ms-auto ps-1 text-sm leading-[inherit] text-ink-soft">{formatScore(m.score)}</span>}
            </button>
          </li>
          {tree(m.ply)}
        </Fragment>
      ))}
    </ol>
  );
}
