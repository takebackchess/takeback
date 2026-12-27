'use client';

import { useMemo } from 'react';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { REASONS, scoreSelf, type SelfReview } from '@/lib/review/self';
import { reasonSteer } from '@/lib/skillRecord';
import { taggedFor } from '@/lib/analysis/tags';
import { moveNo } from '@/lib/puzzles/line';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import type { GameRow, MistakeRow, MoveRow } from '@/lib/types';
import { San } from '@/components/chess/San';

// what each reason's practice is called: its drill's own title, or the lesson's link as on the plan
const STEER = { threat: 'puzzles.threat', judge: 'puzzles.judge', compare: 'puzzles.compare', deep: 'puzzles.deep', clock: 'puzzles.clock', lesson: 'learn.lesson.open' } as const;
const san = (moves: MoveRow[], ply: number) => `${moveNo(moves[ply - 1].fen)} ${moves[ply - 1].san}`;

/** Your self-review against the engine: what you found, what you missed, and moves you marked that were fine, by your
 *  level's error definition (W4: inaccuracies count at the strong level); and the game's critical moments. The reasons
 *  you gave for moves the engine calls mistakes too (`mistakes`, by ply) come with what to practise for each. */
export default function SelfResult({ game, moves, self, mistakes, onSelect }: { game: GameRow; moves: MoveRow[]; self: SelfReview; mistakes?: ReadonlyMap<number, MistakeRow>; onSelect: (ply: number) => void }) {
  const t = useT();
  const errors = taggedFor(usePrefs().level);
  const s = useMemo(() => scoreSelf(game, moves, self.marked, errors), [game, moves, self.marked, errors]);
  const total = s.found.length + s.missed.length;
  const said = REASONS.flatMap((r) => {
    const on = Object.entries(self.reasons ?? {}).flatMap(([ply, x]) => { const m = mistakes?.get(Number(ply)); return x === r && m ? [m] : []; });
    return on.length ? [{ r, steer: reasonSteer(r, on.flatMap((m) => m.tags)) }] : [];
  });
  const row = (label: string, plies: number[], id: string) => plies.length > 0 && (
    <div className="flex flex-wrap items-baseline gap-x-2" data-testid={id}>
      <span className="font-medium">{label}</span>
      {plies.map((p) => (
        <button key={p} type="button" onClick={() => onSelect(p)} className="min-h-11 link sm:min-h-0">
          <San>{san(moves, p)}</San>
        </button>
      ))}
    </div>
  );
  return (
    <section aria-labelledby="self-h" className="border-t-[1.5px] border-ink pt-1" data-testid="self-result">
      <details>
      <summary className="min-h-11 cursor-pointer py-2">
      <h2 id="self-h" className="inline font-semibold">{t('self.result.title')}</h2>{' '}
      <span className="tabular-nums" data-testid="self-summary">
        {total === 0 ? t('self.result.none') : t(errors.has('inaccuracy') ? 'self.result.foundAll' : 'self.result.found', { found: s.found.length, total })}
        {' '}{t('self.result.wrong', { n: s.wrong.length })}
      </span>
      </summary>
      {row(t('self.result.missed'), s.missed, 'self-missed')}
      {row(t('self.result.falseAlarms'), s.wrong, 'self-wrong')}
      {row(t('self.result.critical'), [...new Set((game.critical ?? []).map((c) => c.ply))].filter((p) => p >= 1 && p <= moves.length).sort((a, b) => a - b), 'self-critical')}
      {row(t('self.result.notes'), Object.keys(self.notes ?? {}).map(Number).filter((p) => p >= 1 && p <= moves.length).sort((a, b) => a - b), 'self-notes')}
      {said.map(({ r, steer }) => (
        <p key={r} className="flex flex-wrap items-baseline gap-x-2" data-testid="self-steer">
          <span><span className="font-medium">{t('self.reason.said')}</span> {t(`self.reason.${r}`)}</span>
          {steer.length > 0 && <span className="text-ink-soft">{t('self.reason.train')}</span>}
          {steer.map((x) => <Link key={x.href} href={x.href} className="inline-flex min-h-11 items-center link sm:min-h-0">{t(STEER[x.to])}</Link>)}
        </p>
      ))}
      </details>
    </section>
  );
}
