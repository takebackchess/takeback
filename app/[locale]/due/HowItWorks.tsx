'use client';

import { rich } from '@/lib/i18n/t';
import { useFormat, useLocale, useT } from '@/components/i18n/I18nProvider';
import { gaps, inUnit, type Gap } from '@/lib/plan/schedule';
import { NEW_PER_DAY } from '@/lib/srs';

const RIGHT = gaps([true, true, true, true, true]);
const AFTER_MISS = gaps([true, true, true, false, true, true, true]).slice(3);
const RECALL = 0.9; // what the scheduler aims for (its default); lib/plan/schedule.test.ts holds the drawing to it
const LOW = 0.86; // the drawing's floor
const y = (r: number) => ((1 - r) / (1 - LOW)) * 100;
const LINKS = { spacing: 'https://doi.org/10.1037/0033-2909.132.3.354', testing: 'https://doi.org/10.1111/j.1467-9280.2006.01693.x', fsrs: 'https://github.com/open-spaced-repetition/free-spaced-repetition-scheduler' };
const out = (href: string) => function Out(s: string) { return <a className="link" href={href} target="_blank" rel="noreferrer">{s}</a>; };

/** Spaced repetition explained, one step in: the growing waits drawn from the scheduler, the rules in a row each, and
 *  what is and isn't known about it. */
export default function HowItWorks() {
  const t = useT(), fmt = useFormat(), locale = useLocale();
  const wait = (g: Gap) => { const [n, unit] = inUnit(g.days); return fmt.number(n, { style: 'unit', unit, unitDisplay: 'long' }); };
  const list = (g: Gap[]) => new Intl.ListFormat(locale, { type: 'unit', style: 'long' }).format(g.map((x) => wait(x)));
  const rule = (name: string, text: string) => (
    <div key={name} className="grid gap-x-8 border-t border-rule py-3 first:border-t-0 sm:max-lg:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="font-bold">{name}</dt>
      <dd>{text}</dd>
    </div>
  );
  return (
    <details data-testid="due-how" className="mt-1">
      <summary className="min-h-11 w-fit cursor-pointer content-center font-medium underline underline-offset-4">{t('due.how')}</summary>
      <figure className="mt-3">
        <div role="img" aria-label={t('due.how.chartLabel', { list: list(RIGHT) })} className="grid max-[20rem]:overflow-x-auto max-[20rem]:pt-1" style={{ gridTemplateColumns: RIGHT.map((g) => `minmax(max(3.2rem, min(4.15rem, 20%)), ${Math.sqrt(g.days).toFixed(2)}fr)`).join(' ') }}>
          {RIGHT.map((g, i) => (
            <div key={i}>
              <div className="relative h-28 border-b-2 border-ink">
                <span className="absolute inset-x-0 border-t border-dashed border-rule-strong" style={{ top: `${y(RECALL)}%` }} />
                <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
                  <path d={`M0 ${i ? y(RIGHT[i - 1].recall.at(-1)!).toFixed(1) : 0}L${g.recall.map((r, k) => `${((k / (g.recall.length - 1)) * 100).toFixed(1)} ${y(r).toFixed(1)}`).join('L')}`} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
                </svg>
                <span className="absolute -start-1 -top-1 size-2.5 rounded-full bg-accent" />
              </div>
              <p className="pt-1.5 text-center text-xs font-semibold lining-nums">{wait(g)}</p>
            </div>
          ))}
        </div>
        <figcaption className="mt-3 text-sm text-ink-soft">{t('due.how.chart', { recall: fmt.percent(RECALL) })}</figcaption>
      </figure>
      <dl className="mt-5 border-y-[1.5px] border-ink">
        {rule(t('due.how.made'), t('due.how.made.text', { n: NEW_PER_DAY }))}
        {rule(t('due.how.right'), t('due.how.right.text', { list: list(RIGHT) }))}
        {rule(t('due.how.wrong'), t('due.how.wrong.text', { list: list(AFTER_MISS) }))}
        {rule(t('due.how.puzzles'), t('due.how.puzzles.text'))}
      </dl>
      <h3 className="mt-5 font-bold">{t('due.why')}</h3>
      <p className="mt-1">{rich(t('due.why.text'), { spacing: out(LINKS.spacing), testing: out(LINKS.testing) })}</p>
      <p className="mt-3">{rich(t('due.why.chess'), { fsrs: out(LINKS.fsrs) })}</p>
    </details>
  );
}
