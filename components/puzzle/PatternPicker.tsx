'use client';

import { useEffect, useId, useState } from 'react';
import { Button, ButtonLink, SectionHead } from '@/components/ui';
import NextBoard, { shownOf, type Shown } from '@/components/puzzle/NextBoard';
import { RADIO } from '@/components/settings/Entry';
import { useT } from '@/components/i18n/I18nProvider';
import { loadIndex } from '@/lib/puzzles/data';
import { peekPuzzle } from '@/lib/puzzles/next';
import { BASIC, groupThemes, themeAbout, themeLabel } from '@/lib/puzzles/themes';

/** "Practise one pattern": each pattern with a line on what it is, the chosen one on a board, and one Start that names it.
 *  The basic ones first, every theme one step in. */
export default function PatternPicker() {
  const t = useT();
  const name = useId(); // hidden (Activity) routes share the document
  const [keys, setKeys] = useState<string[]>(BASIC); // the basics are always there: they show at once, the rest when asked
  const [failed, setFailed] = useState(false);
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState(BASIC[0]);
  const [board, setBoard] = useState<{ theme: string; at: Shown }>();
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    loadIndex().then((index) => alive && setKeys(Object.keys(index)), () => alive && setFailed(true));
    return () => { alive = false; };
  }, [tick]);

  const groups = groupThemes(keys);
  const list = groups.flatMap(([, g]) => g);
  const theme = list.includes(picked) ? picked : list[0];
  useEffect(() => {
    // the diagram stands beside the list from lg up only; on a phone its puzzle file isn't fetched
    if (failed || !matchMedia('(min-width: 64rem)').matches) return;
    let alive = true;
    peekPuzzle('theme', [theme], theme).then((p) => alive && p && setBoard({ theme, at: shownOf(p) }), () => {});
    return () => { alive = false; };
  }, [theme, failed]);

  const href = `/puzzles/theme?theme=${encodeURIComponent(theme)}`;
  const label = themeLabel(theme, t);
  const option = (k: string) => {
    const about = themeAbout(k, t);
    return (
      <label key={k} className="flex min-h-11 cursor-pointer items-baseline gap-3 px-2 py-1.5 hover:bg-surface-2 has-checked:bg-surface-2">
        <input type="radio" name={name} value={k} checked={k === theme} onChange={() => setPicked(k)} className={`${RADIO} translate-y-1`} />
        <span className="min-w-0"><span className="font-bold">{themeLabel(k, t)}</span>{about && <span className="block text-sm text-ink-soft">{about}</span>}</span>
      </label>
    );
  };

  return (
    <section aria-labelledby="theme" className="c-boxed">
      <SectionHead id="theme" className="scroll-mt-16">{t('puzzles.pattern.title')}</SectionHead>
      <p className="mt-1 max-w-[40rem] text-ink-soft">{t('puzzles.pattern.lead')}</p>
      <div className="mt-4 grid gap-x-10 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div>
          <div role="radiogroup" aria-labelledby="theme" className="border-y-[1.5px] border-ink">
            {(all ? groups : groups.slice(0, 1)).map(([g, ks]) => (
              <div key={g} className="border-ink not-first:border-t-[1.5px]">
                {all && <p className="group-head pb-1 pt-3">{t(`puzzles.patterns.${g}`)}</p>}
                <div className={`grid gap-x-8 sm:grid-cols-2 ${ks.some((k) => themeAbout(k, t)) ? '' : 'max-sm:grid-cols-2 xl:grid-cols-3'}`}>{ks.map(option)}</div>
              </div>
            ))}
          </div>
          {failed ? (
            <p role="alert" className="mt-2 flex flex-wrap items-center gap-x-5">{t('puzzles.loadFailed')}
              <Button variant="quiet" onClick={() => { setFailed(false); setTick((n) => n + 1); }}>{t('puzzles.tryAgain')}</Button></p>
          ) : !all && <Button variant="quiet" className="mt-1" onClick={() => setAll(true)}>{t('puzzles.pattern.all', { n: list.length })}</Button>}
        </div>
        {/* the long list on a phone scrolls under its button */}
        <div className="bg-paper max-lg:sticky max-lg:bottom-0 max-lg:py-2 lg:sticky lg:top-20 lg:self-start">
          <NextBoard at={board?.theme === theme ? board.at : undefined} href={href} className="mb-3 max-lg:hidden" />
          <ButtonLink href={href} className="w-full sm:max-lg:w-auto">{t('puzzles.pattern.start', { theme: label })}</ButtonLink>
        </div>
      </div>
    </section>
  );
}
