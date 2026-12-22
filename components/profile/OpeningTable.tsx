'use client';

import Link from '@/components/LocaleLink';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { byPointsLost, LEAD_GAMES, type OpeningRow } from '@/lib/openings';
import { useOpeningNames } from '@/components/openings/names';
import { guideFor } from '@/lib/openings/guides';
import SortTable, { NextStep, type Col } from './SortTable';

/** Your openings by colour: how often, how they score, and whether you leave them in trouble. Those that cost the
 *  most points come first. */
export default function OpeningTable({ rows }: { rows: OpeningRow[] }) {
  const t = useT();
  const fmt = useFormat();
  const sorted = byPointsLost(rows);
  const named = useOpeningNames();
  const name = (r: OpeningRow) => named(r.name, rows.map((x) => x.name));
  const guide = (r: OpeningRow) => { const id = guideFor(r.name)?.id;
    return id && <Link className="inline-flex min-h-11 items-center link" aria-label={`${t('openings.profile.guide')}: ${name(r)}`} href={`/openings/${id}`}>{t('openings.profile.guide')}</Link>; };
  const one = (n: number) => fmt.number(n, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const review = (r: OpeningRow, label: string) => r.first && <Link className="inline-flex min-h-11 items-center link" href={`/games/${encodeURIComponent(r.first.gameId)}?ply=${r.first.ply}`}>{label}</Link>;
  const cols: Col<OpeningRow>[] = [
    { key: 'name', label: t('profile.open.name'), value: name, cell: (r) => <>{name(r)}
      {r.needsWork && <span className="ms-2 text-sm font-normal text-ink-soft">{t('profile.open.needsWork')}</span>}</> },
    { key: 'color', label: t('profile.open.color'), words: true, value: (r) => t(`games.color.${r.color}`), cell: (r) => t(`games.color.${r.color}`) },
    { key: 'games', label: t('profile.open.games'), value: (r) => r.games, cell: (r) => fmt.number(r.games) },
    { key: 'score', label: t('profile.open.score'), main: true, first: 'asc', value: (r) => r.score, cell: (r) => fmt.percent(r.score, { maximumFractionDigits: 0 }) },
    { key: 'slips', label: t('profile.open.slips'), value: (r) => r.slips, cell: (r) => one(r.slips) },
    { key: 'after', label: t('profile.open.after'), first: 'asc', value: (r) => r.after, cell: (r) => (r.after === undefined ? '—' : fmt.percent(r.after / 100, { maximumFractionDigits: 0 })) },
    { key: 'review', label: `${t('openings.profile.guide')}, ${t('profile.open.review')}`, keep: true, cell: (r) => (
      <span className="-my-2 flex justify-end gap-x-5 max-sm:flex-col max-sm:items-end">{guide(r)}{review(r, t('profile.open.review'))}</span>) },
  ];
  return (
    <>
      <p className="max-w-[40rem]">{t('profile.open.lead')}</p>
      <p className="max-w-[40rem] text-sm text-ink-soft">{t('profile.open.note')}</p>
      <SortTable testid="openings" caption={t('profile.openings')} cols={cols} rows={sorted} rowKey={(r) => `${r.color} ${r.name}`} order={t('profile.open.order', { n: LEAD_GAMES })}
        // no slip in its first 12 moves: the points go later, so the next step is not the opening (a held game's slip is not named: no step)
        next={sorted[0]?.first ? (r) => <NextStep>{review(r, t('profile.open.next'))}</NextStep>
          : sorted[0]?.slips === 0 && sorted[0].score < 1 ? () => <NextStep><Link href="/profile" className="link">{t('profile.open.later')}</Link></NextStep> : undefined} />
    </>
  );
}
