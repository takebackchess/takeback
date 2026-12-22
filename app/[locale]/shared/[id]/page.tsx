'use client';

import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { notFound, useParams } from 'next/navigation';
import { PageHeader, SectionHead } from '@/components/ui';
import { COL_HEAD, GroupRow, ROW_CELLS, ROW_FIGURE, Sheet, sheetTitle } from '@/components/ui/Sheet';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { readLink } from '@/lib/share/client';
import { cleanSnapshot, LINK_ID, type Snapshot } from '@/lib/share/snapshot';
import type { Tag } from '@/lib/analysis/tags';
import { wilson } from '@/lib/rates';
import { verbOf } from '@/lib/spots';
import { useTagName, useVerdict } from '@/components/profile/TrainingLedger';
import { isolated, ltr } from '@/lib/i18n/t';
import { MIN_CHANCES } from '@/lib/skills';
import { dueDay } from '@/lib/share/homework';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const MARKS = { f: '✓', l: '+', s: '○', x: '×', '-': '·' } as const; // per homework position: lib/share/snapshot.ts HomeworkResult
// a ruled list, as the report's figures: an ink rule above and below, a soft one between
const LIST = 'border-y-[1.5px] border-ink';
const ITEM = 'border-t border-rule-soft py-2.5 first:border-t-0';
const ROWH = 'py-1.5 pe-2 text-start font-medium';

type Row = { key: string; head: ReactNode; cells: ReactNode[] };

/** A ruled sheet, its first column the row heading. A phone, where its columns would be cut off, gets each row as a
 *  group of label/value rows instead (the other is display:none, so a screen reader meets one table). */
function Table({ title, heads, rows }: { title: string; heads: string[]; rows: Row[] }) {
  return (
    <section className="space-y-4">
      <SectionHead>{title}</SectionHead>
      <Sheet className="text-start max-md:hidden">
        <caption className="sr-only">{title}</caption>
        <thead><tr>{heads.map((h, i) => <th key={i} scope="col" className={`${COL_HEAD} ${i ? 'text-end' : 'text-start'}`}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} className={`${ROW_CELLS} [&>td]:text-end [&>td]:tabular-nums`}>
              <th scope="row" className={ROWH}>{r.head}</th>
              {r.cells.map((c, i) => <td key={i}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </Sheet>
      <Sheet className="text-start md:hidden">
        <caption className="sr-only">{title}</caption>
        {rows.map((r) => (
          <tbody key={r.key}>
            <GroupRow span={2}>{r.head}</GroupRow>
            {r.cells.map((c, i) => (
              <tr key={i} className={`${ROW_CELLS} [&>td]:text-end [&>td]:tabular-nums`}>
                <th scope="row" className="whitespace-nowrap py-1.5 pe-3 text-start font-normal text-ink-soft">{heads[i + 1]}</th>
                <td>{c}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </Sheet>
    </section>
  );
}

/** A coach's read-only view of a player's profile snapshot. Everything is text: nothing in it is markup. */
function SharedProfile() {
  const t = useT();
  const says = useVerdict();
  const name = useTagName();
  const fmt = useFormat();
  const id = String(useParams<{ id: string }>().id);
  if (!LINK_ID.test(id)) notFound(); // not an address a link could have: no "expired" for a typo
  const [s, setS] = useState<{ at: number; data: Snapshot } | 'expired' | 'error' | null>(null);

  useEffect(() => {
    let alive = true;
    readLink<unknown>(id).then((r) => {
      if (!alive) return;
      if ('error' in r) return setS(r.error === 'expired' ? 'expired' : 'error');
      const data = r.kind === 'profile' ? cleanSnapshot(r.data) : null;
      setS(data ? { at: r.at, data } : 'expired');
    });
    return () => { alive = false; };
  }, [id]);

  if (!s) return <main className={MAIN}>{t('home.loading')}</main>;
  if (s === 'expired' || s === 'error') return (
    <main className={MAIN}>
      <PageHeader title={t(s === 'expired' ? 'shared.expired' : 'shared.error')} lead={t(s === 'expired' ? 'shared.expiredLead' : 'shared.errorLead')} />
    </main>
  );

  const { data: d, at } = s;
  const counted = d.rates.filter((r) => r.available >= MIN_CHANCES); // as the profile: a rate from fewer games says little
  // what the figures measure; links made before these were kept have none
  const scope = [d.level && t('shared.scope.level', { level: t(`settings.level.${d.level}`) }),
    d.speeds && t('shared.scope.speeds', { speeds: d.speeds.map((x) => t(`import.speed.${x}`)).join(', ') }),
    d.dates && t('shared.scope.dates', { from: fmt.day(d.dates.from), to: fmt.day(d.dates.to) })].filter(Boolean).join(' · ');
  const pct = (missed: number, available: number) => (available ? fmt.percent(missed / available) : '—');
  // per game, with the 80% range, as on the profile
  const rate = (tag: Tag, missed: number, available: number) => (available
    ? isolated(t('profile.leaks.rate', { verb: t(`profile.verb.${verbOf(tag)}`), missed, count: available, pct: pct(missed, available), range: ltr(fmt.percentRange(...wilson({ missed, available }))) })) : '—');
  const title = d.name ? t('shared.titleFor') + d.name : t('shared.title');
  const stats: [string, ReactNode][] = [[t('profile.stat.games'), fmt.number(d.stats.games)], [t('profile.stat.moves'), fmt.number(d.stats.moves)],
    [t('profile.stat.top'), d.leaks[0] ? t(`tag.${d.leaks[0]}`) : t('profile.stat.none')],
    // as on the profile: the share of errors no pattern explains; a link made before it carries only the count
    d.stats.errors === undefined ? [t('profile.stat.other'), fmt.number(d.stats.other)]
      : [t('profile.stat.noPattern'), d.stats.errors ? fmt.percent(d.stats.other / d.stats.errors) : t('profile.stat.none')]];
  return (
    <main className={MAIN}>
      <PageHeader title={<span className={`block ${sheetTitle(title.length > 32)}`}>{d.name ? <>{t('shared.titleFor')} <bdi>{d.name}</bdi></> : title}</span>}
        lead={<>{t('shared.dated', { date: fmt.day(at) })}{scope && <span className="mt-1 block" data-testid="shared-scope">{scope}</span>}</>} />
      <div className="space-y-16">
        <ul className={`max-w-[48rem] ${LIST}`}>
          {stats.map(([label, value]) => (
            <li key={label} className={`flex items-baseline justify-between gap-4 ${ITEM}`}>
              <span>{label}</span><span className={`${ROW_FIGURE} text-end`}>{value}</span>
            </li>
          ))}
        </ul>
        <section className="space-y-4">
          <SectionHead>{t('shared.leaks')}</SectionHead>
          {d.leaks.length === 0 ? <p className="text-ink-soft">{t('profile.stat.none')}</p> : (
            <ol className={LIST}>
              {d.leaks.map((tag, i) => {
                const r = d.rates.find((x) => x.tag === tag), per = d.perTen?.[i];
                return <li key={tag} className={`flex items-baseline gap-3 ${ITEM}`}>
                  {/* the rank: its number in the row */}
                  <span aria-hidden="true" className={`${ROW_FIGURE} w-6 shrink-0`}>{i + 1}</span>
                  <span className="min-w-0"><span className="font-medium">{t(`tag.${tag}`)}</span>{' '}
                  <span className="text-ink-soft tabular-nums">{r ? rate(tag, r.missed, r.available) : ''}</span>
                  {/* what the leaks are ranked by, as on the profile */}
                  {per !== undefined && <span data-testid="shared-leak-per" className="text-ink-soft tabular-nums"> · {isolated(t('profile.leaks.per', { n: fmt.number(per, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) }))}</span>}</span></li>;
              })}
            </ol>
          )}
        </section>
        {d.rates.length > 0 && (
          <div className="space-y-3">
            {counted.length > 0 && (
              <Table title={t('shared.rates')} heads={[t('profile.pattern'), t('shared.missed'), t('profile.games'), t('shared.rate')]}
                rows={counted.map((r) => ({ key: r.tag, head: name(r.tag), cells: [fmt.number(r.missed), fmt.number(r.available),
                  // with the 80% range, as on the profile
                  <>{pct(r.missed, r.available)} <span className="text-ink-soft">(<bdi dir="ltr">{fmt.percentRange(...wilson(r))}</bdi>)</span></>] }))} />
            )}
            {counted.length < d.rates.length && <p className="max-w-prose text-sm text-ink-soft" data-testid="shared-few">{t('shared.fewGames', { count: d.rates.length - counted.length, min: MIN_CHANCES })}</p>}
          </div>
        )}
        {d.ledger.length > 0 && (
          <Table title={t('shared.ledger')} heads={[t('profile.pattern'), t('profile.ledger.before'), t('profile.ledger.since'), t('profile.ledger.rating'), t('profile.ledger.verdict')]}
            rows={d.ledger.map((r) => ({ key: r.tag, head: name(r.tag), cells: [rate(r.tag, r.before.missed, r.before.available), rate(r.tag, r.since.missed, r.since.available),
              r.rating === undefined ? '—' : <bdi key="r">{r.rating}</bdi>,
              // frozen: a link never updates, so nothing early or unconfirmed reads as progress on it (lib/mastery.ts verdict)
              <span key="v" className={r.judgement === 'fixed' || r.judgement === 'rating' ? 'font-semibold' : ''}>{says(r, true)}</span>] }))} />
        )}
        {d.thinking.length > 0 && (
          <Table title={t('shared.thinking')} heads={[t('profile.think.drill'), t('profile.think.attempts'), t('profile.think.recent'), t('profile.think.before'), t('profile.think.change')]}
            rows={d.thinking.map((r) => ({ key: r.drill, head: t(`puzzles.${r.drill}.title`), cells: [fmt.number(r.total),
              r.recent.n ? fmt.percent(r.recent.pct / 100) : '—', r.before.n ? fmt.percent(r.before.pct / 100) : '—', r.change ? t(`profile.think.${r.change}`) : ''] }))} />
        )}
        {d.homework.length > 0 && (
          <section className="space-y-4">
            <SectionHead>{t('shared.homework')}</SectionHead>
            <ul className={LIST}>
              {d.homework.map((h, i) => {
                const tried = h.marks && h.total - (h.marks.split('-').length - 1);
                return (
                  <li key={h.id ?? i} className={ITEM} data-testid="shared-homework">
                    <bdi className="font-medium">{h.title}</bdi>{h.due && <span className="text-ink-soft"> · {t('puzzles.homeworkDue', { date: fmt.day(dueDay(h.due)) })}</span>}{' '}
                    {/* a link made before marks were kept carries the counts alone */}
                    <span className="text-ink-soft tabular-nums">{h.marks === undefined ? t('shared.homeworkLine', { firstTry: h.firstTry, total: h.total, solved: h.solved })
                      : tried ? t('shared.hw.tried', { tried, total: h.total, firstTry: h.firstTry }) : t('shared.hw.notStarted')}</span>
                    {h.marks && tried ? (
                      <ol className="mt-1 flex flex-wrap gap-x-1.5 font-mono text-sm" aria-label={t('shared.hw.marks')}>
                        {[...h.marks].map((m, k) => {
                          const label = t(`shared.hw.mark.${m === '-' ? 'n' : m as 'f' | 'l' | 's' | 'x'}`);
                          return <li key={k} title={`${k + 1}: ${label}`}><span aria-hidden="true">{MARKS[m as keyof typeof MARKS]}</span><span className="sr-only">{`${k + 1}: ${label}`}</span></li>;
                        })}
                      </ol>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {d.homework.some((h) => h.marks && h.marks.split('-').length - 1 < h.total) && (
              <p className="text-sm text-ink-soft">{(['f', 'l', 's', 'x', '-'] as const).map((m) => `${MARKS[m]} ${t(`shared.hw.mark.${m === '-' ? 'n' : m}`)}`).join(' · ')}</p>
            )}
          </section>
        )}
        <p className="max-w-prose note text-sm text-ink-soft">{t('shared.readOnly')}</p>
      </div>
    </main>
  );
}

// useParams is runtime data: outside Suspense it blocks the prerender (cacheComponents)
export default function Page() {
  return <Suspense fallback={<main className={MAIN}>{useT()('home.loading')}</main>}><SharedProfile /></Suspense>;
}
