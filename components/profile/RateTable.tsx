'use client';

import type { ReactNode } from 'react';
import { confidence, type Rate } from '@/lib/profile';
import { wilson } from '@/lib/skills';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import SortTable, { NextStep, type Col } from './SortTable';

// `games`: the games the rate's chances come from; the confidence column describes those, as one game can hold many
// chances. `next`: where the row is trained, named on the first row.
export type RateRow = { key: string; label: string; desc?: string; rate: Rate; games: number; ms?: number /* average time a move */;
  next?: { href: string; label: ReactNode } };

/** A rate shows, and is ranked, only from this many chances (ruling 8): games with a chance for patterns, moves for phases. */
export const JUDGED = 10;

/** Miss rates, a row each, in the order most worth training first (`order` says how that is judged). `range`: the
 *  rates are per game, so each gets its 80% range; per move they'd look surer than they are. */
export default function RateTable({ caption, first, countHead, rows, timeHead, range, order, top, more }: {
  caption: string; first: string; countHead: string; rows: RateRow[]; timeHead?: string; range?: boolean; order: string; top?: number; more?: string;
}) {
  const t = useT();
  const fmt = useFormat();
  const share = (r: RateRow) => (r.rate.available < JUDGED ? undefined : r.rate.missed / r.rate.available);
  const cols: Col<RateRow>[] = [
    { key: 'name', label: first, cell: (r) => r.label, value: (r) => r.label },
    { key: 'missed', label: countHead, cell: (r) => <bdi>{fmt.number(r.rate.missed)} / {fmt.number(r.rate.available)}</bdi>, value: (r) => r.rate.missed },
    { key: 'rate', label: t('profile.rate'), main: true, value: share, cell: (r) => (share(r) === undefined ? '—' : <>{fmt.percent(share(r)!, { maximumFractionDigits: 0 })}
      {range && <span className="block font-sans text-sm font-normal text-ink-soft"><bdi>{fmt.percentRange(...wilson(r.rate))}</bdi></span>}</>) },
    { key: 'confidence', label: t('profile.confidence'), words: true, first: 'desc', value: (r) => r.games,
      // the level reads lowercase inside sentences elsewhere; in its own column it starts with a capital
      cell: (r) => <span className="inline-block first-letter:uppercase">{t(`profile.conf.${confidence(r.games)}`)}</span> },
    ...(timeHead ? [{ key: 'time', label: timeHead, value: (r: RateRow) => r.ms,
      cell: (r: RateRow) => (r.ms === undefined ? '—' : t('profile.seconds', { n: fmt.number(r.ms / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })) }] : []),
  ];
  return <SortTable caption={caption} cols={cols} rows={rows} rowKey={(r) => r.key} order={order} top={top} more={more}
    under={rows.some((r) => r.desc) ? (r) => r.desc : undefined}
    next={rows[0]?.next && share(rows[0]) ? (r) => r.next && <NextStep><Link href={r.next.href} className="link">{r.next.label}</Link></NextStep> : undefined} />;
}
