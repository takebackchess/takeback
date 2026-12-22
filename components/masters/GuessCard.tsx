'use client';

import { useEffect, useState } from 'react';
import { ButtonLink, SectionHead } from '@/components/ui';
import { ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import { useT } from '@/components/i18n/I18nProvider';
import { bestGuess, loadClassics, type Classic } from '@/lib/masters/guess';
import type { MasterGuessRow } from '@/lib/types';

/** Link to /masters/guess with your best score on each classic you have played. */
export default function GuessCard() {
  const t = useT();
  const [rows, setRows] = useState<{ game: Classic; best: MasterGuessRow }[]>();

  useEffect(() => {
    let alive = true;
    loadClassics()
      .then((games) => Promise.all(games.map(async (game) => ({ game, best: await bestGuess(game.id) }))))
      .then((all) => alive && setRows(all.filter((r): r is { game: Classic; best: MasterGuessRow } => !!r.best)), () => alive && setRows([]));
    return () => { alive = false; };
  }, []);

  return (
    <section aria-labelledby="guess-h" className="min-w-0 space-y-4">
      <div className="space-y-1">
        <SectionHead id="guess-h">{t('masters.guess.title')}</SectionHead>
        <p className="text-ink-soft">{t('masters.guess.card')}</p>
      </div>
      {rows && rows.length > 0 && (
        <Sheet className="text-start tabular-nums">
          <caption className="note pb-1 text-start text-sm text-ink-soft">{t('masters.guess.bestScores')}</caption>
          <tbody>
            {rows.map(({ game, best }) => (
              <tr key={game.id} className={ROW_CELLS}>
                <th scope="row" className="ps-0 pe-3 text-start font-normal">{game.white.split(' ').at(-1)}–{game.black.split(' ').at(-1)}, {game.year}</th>
                <td className={`${ROW_FIGURE} text-end`}>{best.score} / {best.max}</td>
              </tr>
            ))}
          </tbody>
        </Sheet>
      )}
      <ButtonLink href="/masters/guess">{t('masters.guess.choose')}</ButtonLink>
    </section>
  );
}
