'use client';

import Link from '@/components/LocaleLink';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import type { MsgKey } from '@/lib/i18n/t';
import { WEAK_MIN_GAMES, weakest, type StructureRow } from '@/lib/structures';
import SortTable, { NextStep, type Col } from './SortTable';

const THIN = 3;

/** Your score, accuracy and mistakes by the pawn structure of each game's middlegame, the lowest score first (those in
 *  enough games to call weak before the rest). */
export default function StructureTable({ rows }: { rows: StructureRow[] }) {
  const t = useT();
  const fmt = useFormat();
  const thinFirst = (r: StructureRow) => Number(r.games < WEAK_MIN_GAMES);
  const main = rows.filter((r) => r.games >= THIN).sort((a, b) => thinFirst(a) - thinFirst(b) || a.score - b.score), thin = rows.filter((r) => r.games < THIN);
  const name = (r: StructureRow) => t(`plan.${r.kind}.title` as MsgKey);
  const side = (r: StructureRow) => t(r.who === 'mine' || r.who === 'theirs' ? `profile.struct.who.${r.who}` : `games.color.${r.who === 'w' ? 'white' : 'black'}`);
  const weak = weakest(rows);
  const cols: Col<StructureRow>[] = [
    { key: 'name', label: t('profile.struct.name'), value: name, cell: name },
    { key: 'side', label: t('profile.struct.side'), words: true, value: side, cell: side },
    { key: 'games', label: t('profile.open.games'), value: (r) => r.games, cell: (r) => fmt.number(r.games) },
    { key: 'score', label: t('profile.open.score'), main: true, first: 'asc', value: (r) => r.score, cell: (r) => fmt.percent(r.score, { maximumFractionDigits: 0 }) },
    { key: 'accuracy', label: t('profile.struct.accuracy'), first: 'asc', value: (r) => r.accuracy, cell: (r) => (r.accuracy === undefined ? '—' : fmt.number(r.accuracy, { maximumFractionDigits: 1 })) },
    { key: 'mistakes', label: t('profile.struct.mistakes'), value: (r) => r.mistakes, cell: (r) => fmt.number(r.mistakes, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) },
    { key: 'show', label: t('profile.struct.show'), keep: true, cell: (r) => (
      <Link className="-my-2 inline-flex min-h-11 items-center link" href={`/games?structure=${encodeURIComponent(`${r.kind}.${r.who}`)}`}>{t('profile.struct.show')}</Link>) },
  ];
  const table = (list: StructureRow[], caption: string, testid: string) => (
    <SortTable testid={testid} caption={caption} cols={cols} rows={list} rowKey={(r) => `${r.kind}.${r.who}`} order={t('profile.struct.order', { n: WEAK_MIN_GAMES })}
      next={weak && list[0] === weak ? () => <NextStep><Link href="/puzzles/positional" className="link">{t('puzzles.positional.title')}</Link></NextStep> : undefined} />
  );
  return (
    <>
      <p className="max-w-[40rem]">{t('profile.struct.lead')}</p>
      <p className="max-w-[40rem] text-sm text-ink-soft">{t('profile.struct.note')}</p>
      {rows.length === 0 && <p className="max-w-prose">{t('profile.struct.empty')}</p>}
      {weak && (
        <p className="max-w-[40rem]" data-testid="structures-weak">
          <strong>{t('profile.struct.weak', { name: name(weak), side: side(weak), score: Math.round(weak.score * 100), n: weak.games })}</strong>{' '}
          {t(`plan.${weak.kind}.${weak.who}` as MsgKey)}
        </p>
      )}
      {main.length > 0 && table(main, t('profile.structures'), 'structures')}
      {/* structures seen in one or two games say little: they wait behind a toggle like the thin patterns */}
      {thin.length > 0 && (
        <details className="group" open={main.length === 0}>
          <summary className="min-h-11 cursor-pointer content-center text-ink-soft hover:text-ink">{t('profile.struct.thin', { n: thin.length })}</summary>
          {table(thin, t('profile.struct.thinCaption'), 'structures-thin')}
        </details>
      )}
    </>
  );
}
