'use client';

import Link from '@/components/LocaleLink';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import type { ThinkingRow, Window } from '@/lib/thinking';
import SortTable, { type Col } from './SortTable';

const MARK = { up: '↑', down: '↓', same: '=' } as const;

/** The thinking drills over the last 30 days against the 30 before, the lowest score first. */
export default function ThinkingTable({ rows }: { rows: ThinkingRow[] }) {
  const t = useT();
  const fmt = useFormat();
  const pct = (w: Window) => (w.n ? fmt.percent(w.pct / 100) : '—'), val = (w: Window) => (w.n ? w.pct : undefined);
  const cols: Col<ThinkingRow>[] = [
    { key: 'drill', label: t('profile.think.drill'), value: (r) => t(`puzzles.${r.drill}.title`),
      cell: (r) => <Link href={`/puzzles/${r.drill}`} className="link">{t(`puzzles.${r.drill}.title`)}</Link> },
    { key: 'attempts', label: t('profile.think.attempts'), value: (r) => r.total, cell: (r) => fmt.number(r.total) },
    { key: 'recent', label: t('profile.think.recent'), main: true, first: 'asc', value: (r) => val(r.recent), cell: (r) => pct(r.recent) },
    { key: 'before', label: t('profile.think.before'), first: 'asc', value: (r) => val(r.before), cell: (r) => pct(r.before) },
    { key: 'change', label: t('profile.think.change'), first: 'asc', value: (r) => (r.change ? r.recent.pct - r.before.pct : undefined),
      cell: (r) => r.change && <><span aria-hidden="true">{MARK[r.change]}</span><span className="sr-only">{t(`profile.think.${r.change}`)}</span></> },
  ];
  const last = (r: ThinkingRow) => val(r.recent) ?? 101; // a drill not played lately has no score to rank by
  return (
    <div className="space-y-3">
      <p className="max-w-[40rem] text-ink-soft">{t('profile.think.lead')}</p>
      <SortTable testid="thinking" caption={t('profile.think.title')} cols={cols} rows={[...rows].sort((a, b) => last(a) - last(b))}
        rowKey={(r) => r.drill} order={t('profile.think.order')} under={(r) => t(`profile.think.measure.${r.drill}`)} />
    </div>
  );
}
