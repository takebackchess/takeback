'use client';

import { useEffect, useRef, useState } from 'react';
import Link from '@/components/LocaleLink';
import { Button, ButtonLink, buttonClass, PageHeader, SectionHead } from '@/components/ui';
import { T } from '@/components/i18n/T';
import { useFormat, useLocale, useT } from '@/components/i18n/I18nProvider';
import { localeHref } from '@/lib/i18n/config';
import { loadRepertoire, numberedPath } from '@/lib/openings/repertoire';
import {
  MAX_LOOKUPS, Offline, RATING_BUCKETS, filterFor, playOutHref, prepEnds, prepTargets, walkGaps,
  type Answers, type Color, type Prep, type PrepEnd, type Speed, type Walk,
} from '@/lib/openings/gaps';
import { explorer, RateLimited, TokenMissing, TokenRejected, type Filter } from '@/lib/masters/explorer';
import { getRating } from '@/lib/puzzles/rating';
import { OPENING_MOVES } from '@/lib/puzzles/playout';
import { gapRepair } from '@/lib/openings/repair';
import RepairButton from '@/components/openings/RepairButton';
import { figurines, San } from '@/components/chess/San';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
const ROW = 'grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-6';
const SHOWN = 30; // shortcut: the biggest gaps and the most played ends only; page them if players ask for the rest

type Data = { prep: Prep; filter: Filter; ends: PrepEnd[]; lines: number };

/** "2... d6": the reply with its move number, `ply` moves into the game. */
const numberedAt = (ply: number, san: string) => (ply % 2 ? `${(ply + 1) / 2}... ${san}` : `${ply / 2 + 1}. ${san}`);

export default function GapsPage() {
  const t = useT();
  const f = useFormat();
  const locale = useLocale();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [walk, setWalk] = useState<Walk | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  async function check(d: Data) {
    setBusy(true);
    const w = await walkGaps(d.prep, { cached: (fen) => explorer.cached(fen, d.filter), fetch: (fen) => explorer.lookup(fen, d.filter) }, MAX_LOOKUPS, () => alive.current && navigator.onLine); // leaving the page stops the walk: no unseen requests on your token
    if (!alive.current) return;
    setWalk(w);
    setBusy(false);
  }

  useEffect(() => {
    alive.current = true;
    Promise.all([loadRepertoire(), getRating()]).then(([{ lines, games, moves, files }, puzzle]) => {
      if (!alive.current) return;
      const d = { prep: prepTargets(games, moves, lines, files), filter: filterFor(games, puzzle), ends: prepEnds(lines), lines: lines.length };
      setData(d);
      if (d.prep.targets.length) void check(d);
    }, (e) => alive.current && setError((e as Error).message));
    return () => { alive.current = false; };
  }, []);

  if (error) return <main className={MAIN} role="alert">{t('puzzles.loadFailedDetail', { error })}</main>;
  if (!data) return <main className={MAIN}>{t('puzzles.loading')}</main>;

  const as = (c: Color) => t(c === 'white' ? 'puzzles.rep.asWhite' : 'puzzles.rep.asBlack');
  const line = (path: string[], from?: string) => (path.length ? numberedPath(path, from) : t('puzzles.rep.start'));
  const lo = Math.min(...data.filter.ratings);
  const hi = RATING_BUCKETS[RATING_BUCKETS.indexOf(Math.max(...data.filter.ratings)) + 1];
  const band = hi ? t('puzzles.gaps.band', { from: lo, to: hi }) : t('puzzles.gaps.bandUp', { from: lo });
  const speeds = data.filter.speeds.map((s) => t(`puzzles.gaps.speed.${s as Speed}`)).join(', ');
  const signIn = `/api/auth/lichess?back=${encodeURIComponent(localeHref(locale, '/puzzles/repertoire/gaps'))}`; // an API route: a full load
  const settings = { link: (s: string) => <Link className="link" href="/settings#token-h">{s}</Link> };

  const e = walk?.error;
  const stopped = e === undefined ? null
    : e instanceof Offline ? <p>{t('puzzles.gaps.offline')}</p>
      : e instanceof TokenMissing ? <p><T k="puzzles.gaps.missing" components={settings} /></p>
        : e instanceof TokenRejected ? <p>{t('masters.rejected')} <Link className="link" href="/settings#token-h">{t('puzzles.gaps.settings')}</Link></p>
          : e instanceof RateLimited ? <p>{t('masters.rate')}</p>
            : <p>{t('puzzles.gaps.error')}</p>;

  const answerText = (a: Answers | undefined) => {
    if (!a) return t('puzzles.gaps.noAnswers');
    if (!a.most || !a.best) return t('puzzles.gaps.noTheory');
    if (a.most.san === a.best.san) return t('puzzles.gaps.mostBest', { san: a.most.san, score: f.percent(a.most.score) });
    return `${t('puzzles.gaps.most', { san: a.most.san, score: f.percent(a.most.score) })} ${t('puzzles.gaps.best', { san: a.best.san, score: f.percent(a.best.score) })}`;
  };

  return (
    <main className={`${MAIN} overflow-x-clip`}>
      <PageHeader
        title={t('puzzles.gaps.title')}
        lead={t('puzzles.gaps.lead')}
        actions={<ButtonLink href="/puzzles/repertoire">{t('puzzles.rep.title')}</ButtonLink>}
      />
      {data.lines === 0 ? (
        <div className="space-y-4">
          <p className="max-w-[40rem] text-title">{t('puzzles.rep.empty')}</p>
          <ButtonLink href="/import" variant="primary">{t('home.hero.import')}</ButtonLink>
        </div>
      ) : (
        <>
          <section aria-labelledby="gaps-h" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <SectionHead id="gaps-h">{t('puzzles.gaps.listTitle')}</SectionHead>
              <p className="text-sm">{band}, {speeds}</p>
            </div>
            <div role="status" data-testid="gaps-status" className="space-y-2 text-sm">
              {busy && <p>{t('puzzles.gaps.checking')}</p>}
              {walk && <p className="tabular-nums">{t('puzzles.gaps.checked', { checked: walk.checked, of: walk.of })}</p>}
              {stopped}
              {/* without a token another check can't ask anything: signing in is the way on */}
              {e instanceof TokenMissing ? <a href={signIn} className={buttonClass('primary')}>{t('account.signIn')}</a>
                : walk?.more && !busy && !(e instanceof TokenRejected) && <Button onClick={() => void check(data)}>{t('puzzles.gaps.more')}</Button>}
            </div>
            {data.prep.targets.length === 0 && ( // a repertoire file, and no game on its lines (240)
              <div className="space-y-4">
                <p>{t('puzzles.gaps.noGames')}</p>
                <ButtonLink href="/import">{t('home.hero.import')}</ButtonLink>
              </div>
            )}
            {walk && walk.gaps.length === 0 && !walk.error && <p>{t('puzzles.gaps.none')}</p>}
            {walk && walk.gaps.length > 0 && (
              <ol aria-labelledby="gaps-h" className="divide-y divide-rule-soft border-y-[1.5px] border-ink">
                {walk.gaps.slice(0, SHOWN).map((g) => {
                  const reply = numberedAt(g.path.length, g.san);
                  const fix = g.answers?.most && gapRepair(g.color, g.fen, g.san, g.answers.most.san); // the most played answer, as a line of yours
                  return (
                    <li key={`${g.color}:${g.after}`} data-testid="gap" className={ROW}>
                      <div className="min-w-0 space-y-1">
                        <h3 className="break-words tabular-nums">
                          <span className="text-ink-soft">{as(g.color)} </span>
                          <San>{line(g.path)}</San> <span className="font-semibold"><span className="inline-block rtl:-scale-x-100">→</span> <San>{reply}</San></span>
                        </h3>
                        <p className="text-sm tabular-nums">
                          {t(g.color === 'white' ? 'puzzles.gaps.oftenWhite' : 'puzzles.gaps.oftenBlack', { n: f.number(g.inN) })}
                          <span className="text-ink-soft">, {t('puzzles.gaps.share', { share: f.percent(g.share) })}</span>
                        </p>
                        <p className="text-sm text-ink-soft">{figurines(answerText(g.answers))}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {fix && <RepairButton r={fix} />}
                        <ButtonLink href={playOutHref(g.after, g.color)}>
                          {t('puzzles.gaps.playIt')}<span className="sr-only"> {reply}</span>
                        </ButtonLink>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>

          <section aria-labelledby="ends-h" className="mt-10 space-y-3">
            <SectionHead id="ends-h">{t('puzzles.gaps.endsTitle')}</SectionHead>
            <p className="note text-sm text-ink-soft">{t('puzzles.gaps.endsLead', { moves: OPENING_MOVES })}</p>
            <ul aria-labelledby="ends-h" className="divide-y divide-rule-soft border-y-[1.5px] border-ink">
              {data.ends.slice(0, SHOWN).map((x) => (
                <li key={`${x.color}:${x.fen}`} data-testid="prep-end" className={ROW}>
                  <p className="min-w-0 break-words tabular-nums">
                    <span className="text-ink-soft">{as(x.color)} </span><San>{line(x.path, x.from)}</San>
                    {!x.book && <span className="text-sm text-ink-soft"> {t('puzzles.gaps.endGames', { n: x.count })}</span>}
                  </p>
                  <ButtonLink href={playOutHref(x.fen, x.color)}>
                    {t('puzzles.gaps.playOn')}<span className="sr-only"> {line(x.path, x.from)}</span>
                  </ButtonLink>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </main>
  );
}
