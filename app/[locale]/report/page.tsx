'use client';

import Extras from '@/components/profile/Extras';
import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { LAST_GAMES, loadReport, MODES, SPANS, type Report, type Span, type Week } from '@/lib/report';
import { MIN_GAMES } from '@/lib/skills';
import { Button, Segmented, SectionHead } from '@/components/ui';
import { getStatSpeeds, type Speed } from '@/lib/settings';
import { COL_HEAD, GroupRow, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import type { MsgKey } from '@/lib/i18n/t';
import { plain } from '@/lib/i18n/format';
import { reportPng } from '@/components/report/reportImage';
import { MAIN, ProfileHeader, ProfileStrip, useFilter, useSpeedsLine } from '@/components/profile/ProfileFrame';
import { figurines } from '@/components/chess/San';
import AccuracyNote from '@/components/AccuracyNote';

type Monthly<K extends string> = K extends `${infer B}.month` ? B : never; // the keys with a month-view variant

const DASH = '—';
const SPAN_KEY = 'blindspot:reportSpan'; // this viewer's Week / Month choice
const storedSpan = (): Span => {
  let v: string | null = null;
  try { v = localStorage.getItem(SPAN_KEY); } catch {} // private mode: the week, as before
  return SPANS.find((s) => s === v) ?? 'week';
};

function Loading() {
  return <main className={MAIN}>{useT()('home.loading')}</main>;
}

// useSearchParams is runtime data: outside Suspense it blocks the prerender (cacheComponents)
export default function ReportPage() {
  return <Suspense fallback={<Loading />}><ReportView /></Suspense>;
}

function ReportView() {
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  // the address (?range=month) keeps a pick through a reload; before one, the stored choice
  const asked = useSearchParams().get('range');
  const inUrl = SPANS.find((s) => s === asked);
  const t = useT();
  const fmt = useFormat();
  // the report counts the speeds Settings counts, as the profile does; the profile's own speed filter can't narrow its
  // puzzle figures (a puzzle has no game speed), so the report doesn't offer it and says so while one is picked
  const [speeds, setSpeeds] = useState<Speed[]>();
  useEffect(() => { void getStatSpeeds().then(setSpeeds); }, []);
  const speedsLine = useSpeedsLine(speeds);
  const filtered = useFilter() !== 'all';

  useEffect(() => {
    let alive = true;
    loadReport(Date.now(), inUrl ?? storedSpan())
      .then((d) => alive && setR(d))
      .catch((e) => alive && setError(t('report.loadError', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t, inUrl]);
  // the layout's title names the week; the tab follows the view
  useEffect(() => {
    if (r) document.title = `${t(r.span === 'month' ? 'report.title.month' : 'report.title')} — Takeback`;
  }, [r, t]);
  const pick = (s: Span) => {
    window.history.replaceState(null, '', `?range=${s}`);
    try { localStorage.setItem(SPAN_KEY, s); } catch {} // private mode: kept in the address
  };

  if (error) return <main className={MAIN} role="alert">{error}</main>;
  if (!r) return <Loading />;

  // One place for every figure, so the page, the image and the text never disagree. A dash is "no data", never a zero.
  const k = (key: Monthly<MsgKey>): MsgKey => (r.span === 'month' ? `${key}.month` : key as MsgKey); // the month view's wording
  const acc = (w: Week) => (w.accuracy === undefined ? DASH : fmt.percent(w.accuracy / 100, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const solve = (w: Week) => (w.tries ? fmt.percent(w.solved / w.tries) : DASH);
  const rating = r.provisional ? t('rating.provisional', { what: String(r.rating) }) : String(r.rating); // in text: "2205 (provisional)"
  const ratingLabel = r.provisional ? t('rating.provisional', { what: t('report.rating') }) : t('report.rating'); // on the page and the image
  const change = r.ratingChange === undefined ? DASH : r.ratingChange > 0 ? `+${r.ratingChange}` : r.ratingChange < 0 ? `−${-r.ratingChange}` : '0';
  const fixed = t('report.fixedValue', { fixed: r.fixed, total: r.judged });
  const range = { from: fmt.day(r.week.start), to: fmt.day(r.week.end - 1) };
  const pct = (x: { missed: number; available: number }) => Math.round((x.missed / x.available) * 100);
  const patterns = r.patterns.map((p) => ({
    ...p, name: t(`tag.${p.tag}`), move: t('report.pattern.move', { before: pct(p.before), after: pct(p.after) }),
    how: p.by === 'games' ? ` (${t('report.pattern.byGames', { last: LAST_GAMES })})` : '', // compared over its last games, not the periods
  }));
  // none named: either none came up often enough to compare, or none of those changed clearly
  const none: MsgKey = r.compared ? 'report.patterns.noClear' : r.toCompare ? 'report.patterns.noneMine' : 'report.patterns.none';
  const modes = MODES.filter((m) => r.week.attempts[m] || r.prev.attempts[m]);
  const rows: [string, string | number, string | number, boolean?][] = [
    [t('report.games'), r.week.games, r.prev.games],
    // the mean over those analysed games, so it sits under them, not under the games played
    [t('report.accuracy'), acc(r.week), acc(r.prev)],
    // by the game's own date too, where that tells a different story (old games imported this week)
    ...(r.week.played !== r.week.games || r.prev.played !== r.prev.games ? [[t('report.played'), r.week.played, r.prev.played] as [string, number, number]] : []),
    [t('report.puzzles'), r.week.tries, r.prev.tries],
    ...modes.map((m) => [t(`report.mode.${m}`), r.week.attempts[m], r.prev.attempts[m], true] as [string, number, number, boolean]),
    // speed runs and Repeat a set keep no attempt rows: their puzzles count in the total all the same
    ...(['runs', 'cycle'] as const).filter((k) => r.week[k] || r.prev[k]).map((k) => [t(`report.${k}`), r.week[k], r.prev[k], true] as [string, number, number, boolean]),
    [t('report.solveRate'), solve(r.week), solve(r.prev)],
    ...(r.week.endgames || r.prev.endgames ? [[t('report.endgames'), r.week.endgames, r.prev.endgames] as [string, number, number]] : []),
  ];

  const download = async () => {
    // the page's sheet as drawn: its main rows (the per-mode rows stay on the page), the lines beside it, the patterns
    const png = await reportPng({
      title: t(k('report.title')),
      range: t('report.range', range),
      cols: [t(k('report.week')), t(k('report.prev'))],
      rows: rows.filter((x) => !x[3]).map(([label, week, prev]) => [label, String(week), String(prev)]),
      lines: [[t(k('report.ratingChange')), change], [ratingLabel, String(r.rating)], [t('report.fixed'), fixed]],
      patternsTitle: t('report.patterns'),
      patterns: patterns.map((p) => [p.name, p.move]), // the by-games note stays on the page
      none: t(none, { count: r.toCompare ?? 0 }),
    });
    const url = URL.createObjectURL(png);
    const a = document.createElement('a');
    a.href = url;
    const d = new Date(r.week.end - 1); // the week's last local day, not its UTC date
    a.download = `takeback-report-${r.span}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(t('report.saved'));
  };

  const copy = () => {
    const lines = [
      t(k('report.text.head'), range),
      t(k('report.text.games'), { n: r.week.games, p: r.prev.games, acc: acc(r.week), pacc: acc(r.prev) }),
      t(k('report.text.puzzles'), { n: r.week.tries, rate: solve(r.week), p: r.prev.tries, prate: solve(r.prev), rating, change }),
      patterns.length
        ? t('report.text.patterns', { list: patterns.map((p) => `${p.name} ${p.move}${p.how}`).join('; ') })
        : t(r.compared ? 'report.text.noClear' : 'report.text.noPatterns'),
      t('report.text.fixedOnly', { fixed: r.fixed, total: r.judged }),
    ];
    navigator.clipboard.writeText(plain(lines.join('\n'))) // no direction marks, as Intl puts before a signed number in Hebrew
      .then(() => setStatus(t('report.copied')))
      .catch((e) => setStatus(t('report.copyFailed', { error: (e as Error).message })));
  };

  const lines: [string, ReactNode, string?][] = [
    [t(k('report.ratingChange')), figurines(change), 'report-rating-change'],
    [ratingLabel, r.rating],
    [t('report.fixed'), fixed],
  ];

  return (
    <main className={MAIN}>
      {/* a profile tab: headed as the profile's pages are, the Week / Month control where theirs keep the speed filter */}
      <ProfileHeader fact={t(k('report.title'))}
        lead={<>{t(k('report.lead'), range)}{speedsLine && <span className="block">{speedsLine}</span>}
          {filtered && <span className="block">{t('report.noSpeedFilter')}</span>}</>}
        actions={<div className="relative flex flex-wrap gap-x-5 gap-y-3">
          <Button variant="primary" onClick={() => void download().catch((e) => setStatus((e as Error).message))}>{t('report.download')}</Button>
          <Button onClick={copy}>{t('report.copy')}</Button>
          <p aria-live="polite" data-testid="report-status" className="w-0 min-w-full text-sm text-ink-soft empty:max-lg:hidden lg:absolute lg:inset-x-0 lg:top-full lg:mt-2 lg:text-end">{status}</p>
        </div>} />
      <ProfileStrip current="week">
        <Segmented label={t('report.span')} value={r.span} onChange={pick} className="max-sm:mb-3 max-sm:[&>button]:px-2"
          options={SPANS.map((s) => ({ value: s, label: t(`report.span.${s}`) }))} />
      </ProfileStrip>
      <AccuracyNote />

      <div className="grid items-start grid-cols-[minmax(0,1fr)] gap-(--gutter) lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="overflow-x-auto"><Sheet>
          <caption className="sr-only">{t(k('report.title'))}</caption>
          <thead>
            <tr>
              <td className={COL_HEAD} />
              <th scope="col" className={`${COL_HEAD} text-end`}>{t(k('report.week'))}</th>
              <th scope="col" className={`${COL_HEAD} text-end`}>{t(k('report.prev'))}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, week, prev, sub]) => (
              <tr key={label} className="h-11">
                <th scope="row" className={`py-1.5 pe-2 text-start [overflow-wrap:anywhere] hyphens-auto ${sub ? 'ps-6 text-sm font-normal text-ink-soft' : 'font-medium'}`}>{label}</th>
                <td className={`px-2 py-1.5 text-end ${ROW_FIGURE}`}>{week}</td>
                <td className="py-1.5 ps-2 text-end font-num text-[1.375rem] leading-[1.625rem] text-ink-soft">{prev}</td>
              </tr>
            ))}
          </tbody>
        </Sheet></div>
        {/* the figures that have no earlier period */}
        <div>
        <Sheet>
          <caption className="sr-only">{t('report.group')}</caption>
          <tbody>
            <GroupRow span={2}>{t('report.group')}</GroupRow>
            {lines.map(([label, value, id]) => (
              <tr key={label} className="h-11">
                <th scope="row" className="py-1.5 pe-2 text-start [overflow-wrap:anywhere] hyphens-auto font-medium">{label}</th>
                <td data-testid={id} className={`whitespace-nowrap py-1.5 ps-2 text-end ${ROW_FIGURE}`}>{value}</td>
              </tr>
            ))}
          </tbody>
        </Sheet>
        <p className="mt-2 note text-sm text-ink-soft">{t('report.fixedNote')}</p>
        </div>
      </div>

      <section aria-labelledby="patterns-h" className="mt-16">
        <SectionHead id="patterns-h">{t('report.patterns')}</SectionHead>
        <p className="mt-2 text-ink-soft">{t(k('report.patterns.lead'), { n: MIN_GAMES })}</p>
        {patterns.length === 0 ? (
          <p className="mt-4">{t(none, { count: r.toCompare ?? 0 })}</p>
        ) : (
          <ul className="mt-4 border-y-[1.5px] border-ink">
            {patterns.map((p) => (
              <li key={p.tag} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-rule-soft py-3 first:border-t-0">
                <span className="font-medium">{p.name}</span>
                <span className="tabular-nums">
                  <span className="font-num text-lg font-bold">{p.move}</span>{' '}
                  <span className="text-ink-soft">{t(p.delta < 0 ? 'report.pattern.better' : 'report.pattern.worse')}, {t('report.pattern.counts', {
                    count: p.before.available, bm: p.before.missed, ba: p.before.available, am: p.after.missed, aa: p.after.available,
                  })}{p.how}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Extras />
    </main>
  );
}
