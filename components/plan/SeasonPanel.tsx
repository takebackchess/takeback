'use client';

import { useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { countedOpportunities } from '@/lib/stats';
import { trainHref } from '@/lib/puzzles/targets';
import { gamesIn, loadSeasons, outcome, proposeSeason, SEASON_CAP_WEEKS, SEASON_GAMES, SEASON_LEAK_GAMES, SEASON_NEED, seasonCandidates, seasonCount, seasonFinish, seasonResults, startSeason, stopSeason, type DoneSeason, type Season, type SeasonResult } from '@/lib/plan/season';
import { MIN_GAMES, PACE_WEEKS, RECENT_GAMES, trainingStarts } from '@/lib/skills';
import { loadStarts } from '@/lib/plan/starts';
import { db } from '@/lib/db';
import type { Rate } from '@/lib/profile';
import type { Tag } from '@/lib/analysis/tags';
import type { OpportunityRow } from '@/lib/types';
import { Button, SectionHead } from '@/components/ui';
import { PROGRAMME_HEAD } from '@/components/plan/Programme';
import { useLocale, useT } from '@/components/i18n/I18nProvider';

type State = { opps: OpportunityRow[]; current: Season | null; history: DoneSeason[]; now: number; trained: Tag[] };

async function fetchState(): Promise<State> {
  const now = Date.now();
  const [opps, attempts, planned] = await Promise.all([countedOpportunities(), db.puzzleAttempts.toArray(), loadStarts()]);
  // the patterns trained on purpose, as the ledger lists them: the season's control leaves them out (the import time only moves starts)
  const trained = Object.keys(trainingStarts(attempts, 0, planned)) as Tag[];
  return { opps, now, trained, ...(await loadSeasons(opps, now, trained)) };
}
const pct = (r: Rate) => (r.available ? `${Math.round((r.missed / r.available) * 100)}%` : '—');

/** `older`: a season closed before results were counted per game: its figures and badge as they were stored.
 *  `ended`: a finished season's, which read as ended, never as still counting. */
function Results({ rows, older, ended }: { rows: SeasonResult[]; older?: boolean; ended?: boolean }) {
  const t = useT();
  const shown = (r: Rate) => (older || r.available >= MIN_GAMES ? pct(r) : '—');
  // the ledger's test (lib/plan/season.ts seasonResults); a season closed before it kept its old badge
  const says = (r: SeasonResult) => {
    const o = outcome(r);
    if (o === 'nobase') return older ? '' : t('profile.ledger.v.nobase');
    if (o === 'short') return older ? '' : t(ended ? 'plan.season.endedNone' : 'plan.season.few', { n: r.after.available, need: SEASON_NEED });
    return ended ? t('plan.season.ended', { verdict: t(`plan.season.${o}`) }) : t(`plan.season.${o}`);
  };
  return (
    <ul className="divide-y divide-rule-soft border-y-[1.5px] border-ink">
      {rows.map((r) => (
        <li key={r.tag} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
          <span className="font-medium">
            {t(`tag.${r.tag}`)}</span>
          <span className="tabular-nums">
            {t('plan.season.change', { from: shown(r.before), to: shown(r.after) })}
            <span className="ms-3 text-sm text-ink-soft">
              {says(r)}
              {older && <> ({t('plan.season.older')})</>}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function SeasonPanel() {
  const t = useT();
  const locale = useLocale();
  const day = (ms: number) => new Date(ms).toLocaleDateString(locale === 'en' ? 'en-GB' : locale, { day: 'numeric', month: 'long' });
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetchState().then((v) => { if (alive) setS(v); }, () => {});
    return () => { alive = false; };
  }, []);
  const act = (f: () => Promise<unknown>) => async () => { setBusy(true); try { await f(); setS(await fetchState()); } finally { setBusy(false); } };

  if (!s) return null;
  const { now } = s;
  const proposal = s.current ? null : proposeSeason(s.opps, now);
  const live = s.current && seasonResults(s.current, s.opps, s.trained);
  const finish = s.current && live ? seasonFinish(s.current, live.results, s.opps, now) : undefined;
  // V15: there are leaks to train, but your pace brings none to SEASON_NEED games before the cap
  const slow = !s.current && !proposal && seasonCandidates(s.opps, now).length > 0;

  return (
    <section aria-labelledby="season-h" className="mt-10">
      <div className={PROGRAMME_HEAD}>
        <SectionHead id="season-h">{t('plan.season.title')}</SectionHead>
        {s.current && live && <p data-testid="season-games" className="tabular-nums">{t('plan.season.count', { n: seasonCount(live.results), need: SEASON_NEED })}</p>}
      </div>
      <div className="space-y-3 py-4">
        {s.current && live ? (
          <>
            <p className="text-ink-soft">{t('plan.season.running', { need: SEASON_NEED, end: day(s.current.end), games: live.games })}</p>
            {/* none of its patterns can be judged: it closes, unjudged, once enough games load; no finish line meanwhile */}
            {live.results.some((r) => r.before.available >= MIN_GAMES) && (
              <p data-testid="season-finish" className="text-ink-soft">{finish === undefined ? t('plan.season.noFinish', { weeks: PACE_WEEKS })
                : 'cap' in finish ? t('plan.season.capped', { end: day(s.current.end), need: SEASON_NEED })
                : 'mine' in finish ? t('plan.season.mine', { count: finish.mine })
                : t('plan.season.finish', { date: day(finish.at) })}</p>
            )}
            <Results rows={live.results} />
            <p className="flex flex-wrap gap-x-4 gap-y-2">
              {s.current.tags.map((tag) => trainHref(tag) && (
                <Link key={tag} className="inline-flex min-h-11 items-center link" href={trainHref(tag)!}>
                  {t('plan.season.train', { tag: t(`tag.${tag}`) })}
                </Link>
              ))}
            </p>
            <Button disabled={busy} onClick={act(stopSeason)}>{t('plan.season.stop')}</Button>
          </>
        ) : proposal ? (
          <>
            <p className="max-w-[40rem]">{t('plan.season.offer', { count: proposal.tags.length, need: SEASON_NEED, tags: proposal.tags.map((x) => t(`tag.${x}`)).join(', ') })}</p>
            <Button disabled={busy} onClick={act(() => startSeason(proposal))}>{t('plan.season.start')}</Button>
            <details>
              <summary className="min-h-11 cursor-pointer content-center text-sm text-ink-soft hover:text-ink">{t('plan.season.howTitle')}</summary>
              <p className="max-w-[40rem] pb-2 text-sm text-ink-soft">{t('plan.season.how', { last: RECENT_GAMES, games: MIN_GAMES, months: Math.round(SEASON_CAP_WEEKS / 4.35) })}</p>
            </details>
          </>
        ) : slow ? (
          <p data-testid="season-slow" className="max-w-[40rem] text-ink-soft">{t('plan.season.slow', { weeks: SEASON_CAP_WEEKS, need: SEASON_NEED })}</p>
        ) : (
          // what it waits for: games first, then a pattern that comes up in enough of them
          <p className="text-ink-soft">{gamesIn(s.opps) < SEASON_GAMES
            ? t('plan.season.needGames', { count: gamesIn(s.opps), need: SEASON_GAMES })
            : t('plan.season.notYet', { games: SEASON_LEAK_GAMES, base: MIN_GAMES })}</p>
        )}
      </div>
      {s.history.length > 0 && (
        <div className="border-t border-rule pt-4">
          <h3 className="font-semibold">{t('plan.season.history')}</h3>
          <ol className="mt-2 divide-y divide-rule-soft">
            {s.history.map((h) => (
              <li key={h.start} data-testid="season-done" className="py-3">
                <p className="text-sm text-ink-soft tabular-nums">{t('plan.season.dates', { from: day(h.start), to: day(h.end), games: h.games })}</p>
                {h.unjudged ? <p className="py-2 text-ink-soft">{t('plan.season.unjudged')}</p> : <Results rows={h.results} older={'baseline' in h} ended />}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
