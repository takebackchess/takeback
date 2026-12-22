'use client';

import { useState, type ReactNode } from 'react';
import { sortRows, type Dir } from '@/lib/sort';
import { useT } from '@/components/i18n/I18nProvider';
import { Button, Field } from '@/components/ui';
import { COL_HEAD, Sheet } from '@/components/ui/Sheet';

export type Col<R> = {
  key: string; label: string; cell: (r: R) => ReactNode;
  value?: (r: R) => number | string | undefined /* what it sorts by; without one the column has no button */;
  first?: Dir /* the first click's direction: figures largest first, words from A, unless the worst end is the other */;
  words?: boolean /* text, set from the start edge; else a figure */;
  main?: boolean /* the figure the table is about: bold, and it keeps its column on a phone */;
  keep?: boolean /* keeps its column on a phone without being the main figure (the row's link) */;
};

// 22/26 condensed, as every figure in a row (Sheet.tsx ROW_FIGURE); at body size the condensed cut reads as small print
const FIGURE = 'font-num text-[1.375rem] leading-[1.625rem]';

/**
 * A profile table: `cols[0]` names the row, the rest are its figures. `rows` come in the order most worth training
 * first, which `order` puts in words; a column head sorts by its column (again: the other way), and one button goes
 * back. On a phone only the main figure keeps its column: the others fold into a line under the name, and a select
 * sorts by any of them. `top`: only that many rows show until the button (`more`) or a sort opens the rest. `under` adds to a row's name cell, `next` its one next step (the row most worth training).
 */
export default function SortTable<R>({ caption, cols, rows, rowKey, order, top, more, under, next, testid }: {
  caption: string; cols: Col<R>[]; rows: R[]; rowKey: (r: R) => string; order: string; top?: number; more?: string;
  under?: (r: R) => ReactNode; next?: (r: R) => ReactNode; testid?: string;
}) {
  const t = useT();
  const [sort, setSort] = useState<{ key: string; dir: Dir } | null>(null);
  const [open, setOpen] = useState(false);
  const [name, ...figures] = cols;
  const by = sort && cols.find((c) => c.key === sort.key);
  const cut = !by && top && rows.length > top ? top : undefined;
  const shown = by?.value ? sortRows(rows, by.value, sort!.dir) : cut && !open ? rows.slice(0, cut) : rows;
  const first = (c: Col<R>): Dir => c.first ?? (c.words || c === name ? 'asc' : 'desc');
  const flip = () => setSort((s) => s && { ...s, dir: s.dir === 'asc' ? 'desc' : 'asc' });
  const pick = (key: string) => {
    if (sort?.key === key) return flip();
    const c = cols.find((x) => x.key === key);
    setSort(c ? { key, dir: first(c) } : null);
  };
  const sortable = cols.filter((c) => c.value);
  const folded = figures.filter((c) => !c.main && !c.keep);
  const start = (c: Col<R>) => c === name || c.words;
  return (
    <div className="space-y-2">
      <p role="status" className="flex min-h-11 flex-wrap items-center gap-x-5 text-sm text-ink-soft max-sm:hidden">
        {by ? <>{t('profile.sort.by', { col: by.label })}
          <button type="button" className="inline-flex min-h-11 cursor-pointer items-center link" onClick={() => setSort(null)}>{t('profile.sort.worth')}</button></> : order}
      </p>
      <div className="sm:hidden">
        <p className="mb-3 text-sm text-ink-soft">{order}</p>
        <div className="flex items-end gap-2">
          <div className="min-w-0 grow"><Field label={t('profile.sort.label')}>
            <select value={sort?.key ?? ''} onChange={(e) => pick(e.target.value)}>
              <option value="">{t('profile.sort.worth')}</option>
              {sortable.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </Field></div>
          <button type="button" disabled={!sort} onClick={flip} aria-label={t('profile.sort.flip')}
            className="size-11 shrink-0 cursor-pointer rounded-sm border border-ink-soft bg-surface text-title disabled:cursor-not-allowed disabled:text-ink-soft/50">
            <span aria-hidden="true">{sort?.dir === 'asc' ? '↑' : '↓'}</span>
          </button>
        </div>
      </div>
      {/* focusable and named, so keyboard users can scroll it when the columns overflow (axe scrollable-region-focusable) */}
      <div role="region" aria-label={caption} tabIndex={0} className="relative overflow-x-auto">
        <Sheet className="text-start" data-testid={testid}>
          <caption className="sr-only">{caption}</caption>
          <thead><tr>
            {cols.map((c) => {
              const on = sort?.key === c.key;
              return (
                <th key={c.key} scope="col" aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                  className={`${COL_HEAD} py-0! align-bottom ${start(c) ? 'text-start' : 'text-end'} ${c.words ? 'ps-6!' : ''} ${folded.includes(c) ? 'max-sm:hidden' : ''}`}>
                  {c.value ? (
                    <button type="button" onClick={() => pick(c.key)}
                      className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 hover:text-ink hover:underline hover:underline-offset-4 ${start(c) ? 'text-start' : 'text-end'} ${on ? 'font-bold text-ink' : ''}`}>
                      {c.label}<span aria-hidden="true" className="w-2.5 text-center">{on ? (sort.dir === 'asc' ? '↑' : '↓') : '↕'}</span>
                    </button>
                  ) : <span className="sr-only">{c.label}</span>}
                </th>
              );
            })}
          </tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={rowKey(r)} className="align-top [&>td]:px-2 [&>td]:py-3 [&>td:last-child]:pe-0">
                <th scope="row" className="py-3 pe-3 text-start font-bold sm:min-w-[12rem]">
                  {name.cell(r)}
                  {under && <div className="mt-0.5 max-w-[40rem] text-sm font-normal text-ink-soft">{under(r)}</div>}
                  {folded.length > 0 && <div className="mt-0.5 text-sm font-normal text-ink-soft sm:hidden">
                    {folded.map((c, i) => <span key={c.key}>{i > 0 && ' · '}{!c.words && `${c.label}: `}{c.cell(r)}</span>)}
                  </div>}
                  {next && r === rows[0] && <div className="font-normal">{next(r)}</div>}
                </th>
                {figures.map((c) => (
                  <td key={c.key} className={`whitespace-nowrap ${folded.includes(c) ? 'max-sm:hidden' : ''} ${
                    c.words ? 'ps-6! text-start' : `text-end ${c.value ? FIGURE : ''}`} ${c.main ? 'font-bold' : ''}`}>{c.cell(r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </Sheet>
      </div>
      {cut && <Button className="mt-2" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t('profile.sort.fewer', { n: cut }) : more}</Button>}
    </div>
  );
}

/** The one next step of the row most worth training: "Next step: train forks". */
export function NextStep({ children }: { children: ReactNode }) {
  const t = useT();
  return <span className="inline-flex min-h-11 flex-wrap items-center gap-x-2 text-sm"><span className="text-ink-soft">{t('profile.next')}</span>{children}</span>;
}
