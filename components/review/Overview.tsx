import { Fragment, useMemo } from 'react';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { ColourMark } from '@/components/games/GameRow';
import { kindOf, KINDS, type Bad, type Kind } from '@/lib/analysis/mark';
import { displayName } from '@/lib/names';
import type { GameRow, MoveRow } from '@/lib/types';
import { GLYPH } from './classes';
import MoveSign from './MoveSign';

const SIDES = ['white', 'black'] as const;
const isBad = (k: Kind): k is Bad => k in GLYPH;
const sign = (k: Kind) => (isBad(k) ? GLYPH[k] : k);

/** How many moves of each kind each player made. A press on a number puts the first such move on the board, the next press the one
 *  after it. A kind nobody has is left out, but brilliant and great moves always have their row: people look for them. */
export default function Overview({ game, moves, ply, onSelect }: { game: GameRow; moves: MoveRow[]; ply: number; onSelect: (ply: number, kind: Kind, plies: number[]) => void }) {
  const t = useT(), fmt = useFormat();
  const plies = useMemo(() => {
    const out = new Map<string, number[]>();
    moves.forEach((m, i) => {
      const k = kindOf(m, moves[i - 1]);
      if (!k) return;
      const key = k + (m.fen.split(' ')[1] === 'w' ? 'white' : 'black');
      out.set(key, [...(out.get(key) ?? []), m.ply]);
    });
    return out;
  }, [moves]);
  if (!plies.size) return null;
  const name = (k: Kind) => t(isBad(k) ? `cls.${k}` : `grade.${k}`);
  return (
    <table data-testid="overview" className="box w-full table-fixed border-separate border-spacing-0 bg-surface p-3">
      <caption className="sr-only">{t('review.kinds.title')}</caption>
      <thead>
        <tr className="text-sm text-ink-soft">
          <td />
          {SIDES.map((s) => (
            <th key={s} scope="col" className="w-[26%] px-1 pb-1 align-bottom font-normal">
              <span className="flex flex-col items-center gap-1"><ColourMark color={s} /><span className="max-w-full [overflow-wrap:anywhere]">{displayName(game[s], t).split('_').map((p, i) => (i ? <Fragment key={i}>_<wbr />{p}</Fragment> : p))}</span></span>
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {KINDS.filter((k) => k === 'brilliant' || k === 'great' || SIDES.some((s) => plies.has(k + s))).map((k) => (
          <tr key={k} data-kind={k}>
            <th scope="row" className="border-t border-rule text-start font-semibold">
              <span className="flex items-center gap-2"><MoveSign sign={sign(k)} className="size-6 shrink-0" />{name(k)}</span>
            </th>
            {SIDES.map((s) => {
              const at = plies.get(k + s) ?? [], n = fmt.number(at.length), here = at.indexOf(ply);
              return (
                <td key={s} className="border-t border-rule px-1 text-center tabular-nums">
                  {at.length ? (
                    <button type="button" onClick={() => onSelect(at[(here + 1) % at.length], k, at)}
                      aria-label={t('review.kinds.go', { n, kind: name(k), player: displayName(game[s], t) })}
                      className={`min-h-7 w-full font-bold underline underline-offset-4 pointer-coarse:min-h-11 ${here < 0 ? 'hover:bg-surface-2' : 'bg-now text-on-now'}`}>{n}</button>
                  ) : <span className="text-ink-soft">{n}</span>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
