'use client';

import { useId, useState, type ReactNode } from 'react';
import { T } from '@/components/i18n/T';
import type { Tag } from '@/lib/analysis/tags';
import { CONFIRM_GAMES, FAR_WEEKS, FIRM_GAMES, MIN_GAMES, MIN_SINCE, PACE_WEEKS, RECENT_GAMES, SETTLE_DAYS, wilson, type PlainTrend } from '@/lib/skills';
import type { LedgerRow } from '@/lib/mastery';
import type { Rate } from '@/lib/rates';
import type { OpportunityRow } from '@/lib/types';
import { looseDrill, trainHref } from '@/lib/puzzles/targets';
import { lately, verbOf, type SpotGame } from '@/lib/spots';
import { isolated, ltr } from '@/lib/i18n/t';
import Link from '@/components/LocaleLink';
import { ButtonLink } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { RangedRate, toMeasure, useTagName, useToGo, useVerdict } from './TrainingLedger';

/** A pattern's row: every game it came up in, oldest first; its count under the speed filter; its ledger row once
 *  trained on purpose, its misses per 10 games when it is a ranked leak, its puzzles' form. */
export type PatternRow = { tag: Tag; games: SpotGame[]; rate: Rate; ledger?: LedgerRow; per?: string; form?: Rate };
export type Plain = { list: SpotGame[]; games: Rate; errors: Rate; trend?: PlainTrend; at: OpportunityRow[] };

const RANK = 8; // a row shows one rank of a chess board: the newest games
const BOARD = 64; // opened, a whole board; older games are on /games
const LISTED = 50; // the newest positions listed with no pattern; the rest are a click further in the games

// a game is a square of the board, a miss a red one crossed out; `light`: which of the board's two colours it falls on
// (a red one too is lighter there, so two misses side by side stay two squares)
const square = (missed: boolean, light: boolean) =>
  missed ? `text-on-danger ${light ? 'bg-[color-mix(in_srgb,var(--danger)_86%,white)]' : 'bg-danger'}` : light ? 'bg-(--board-book-l) text-on-now' : 'bg-(--board-book-d) text-on-hall';

/** The coach's pen through a missed square. */
const Cross = ({ className }: { className: string }) => (
  <svg aria-hidden="true" viewBox="0 0 20 20" className={className} fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round">
    <path d="M4 5 C8 8 12 13 16 16 M16 4 C12 8 8 12 4 16" />
  </svg>
);

/** The newest games as one rank, the newest at the right: misses crossed out. */
function Rank({ games }: { games: SpotGame[] }) {
  const t = useT();
  const last = games.slice(-RANK);
  return (
    <span role="img" aria-label={t('profile.spots.last', { missed: last.filter((g) => g.missed).length, count: last.length })} className="inline-flex border border-ink">
      {last.map((g, i) => <span key={g.id} className={`flex size-7 items-center justify-center ${square(g.missed, i % 2 === 0)}`}>{g.missed && <Cross className="size-5" />}</span>)}
    </span>
  );
}

/** Every game as a board, eight to a rank, oldest first: its date on the square, a link to the move. */
export function Board({ games }: { games: SpotGame[] }) {
  const t = useT();
  const fmt = useFormat();
  const shown = games.slice(-BOARD);
  return (
    <div>
      <p className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-soft">
        {([[true, 'missed'], [false, 'handled']] as const).map(([m, k]) => (
          <span key={k} className="inline-flex items-center gap-1.5"><span className={`flex size-5 items-center justify-center border border-ink ${square(m, true)}`}>{m && <Cross className="size-3.5" />}</span>{t(`profile.cross.${k}`)}</span>
        ))}
        <span>{t('profile.spots.boardNote')}</span>
      </p>
      <ul className="grid w-full max-w-[28rem] grid-cols-8 border-[1.5px] border-ink">
        {shown.map((g, i) => {
          const date = g.undated ? '—' : fmt.dayMonth(g.date);
          return (
            <li key={g.id}>
              <Link href={`/games/${encodeURIComponent(g.id)}?ply=${g.ply}`} aria-label={`${g.undated ? t('profile.spots.undated') : fmt.day(g.date)}: ${t(g.missed ? 'profile.cross.missed' : 'profile.cross.handled')}`}
                className={`flex h-13 min-h-11 flex-col items-center justify-end pb-0.5 no-underline hover:underline focus-visible:relative focus-visible:z-10 ${square(g.missed, (i + Math.floor(i / 8)) % 2 === 0)}`}>
                {g.missed && <Cross className="size-6" />}
                <span aria-hidden="true" className="text-center text-[0.6875rem] leading-3 tracking-tight">{date}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {games.length > BOARD && <p className="mt-2 text-sm text-ink-soft">{t('profile.ledger.plain.newest', { n: BOARD })}</p>}
    </div>
  );
}

/** One situation: its name and what it is, how often it cost you, the newest games, then against now in words, where to
 *  train it; opened, every game on a board and the figures behind the words. */
function Spot({ name, desc, rate, counts, games, now, train, more, children, ...props }: {
  name: ReactNode; desc: string; rate: Rate; counts: string /* the words under the figure */; games: SpotGame[]; now?: ReactNode; train?: ReactNode; more?: ReactNode; children?: ReactNode; 'data-testid'?: string; 'data-trend'?: string; 'data-judgement'?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li {...props} className="border-t border-rule-soft py-5 first:border-t-0 lg:col-span-full lg:grid lg:grid-cols-subgrid lg:[&>*]:col-span-full">
      <div className="grid gap-x-10 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-subgrid">
        <div className="min-w-0 sm:max-lg:col-span-2">
          <h3 className="text-title font-bold">{name}</h3>
          <p className="max-w-[36rem] text-sm text-ink-soft">{desc}</p>
        </div>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2 lg:contents">
          {rate.available > 0 && <p className="lg:order-3">
            <span className="block whitespace-nowrap"><T k="profile.cross.of" vars={{ missed: rate.missed, count: rate.available }}
              components={{ b: (s) => <span className="font-num text-[2.25rem] leading-[2.25rem] font-bold">{s}</span> }} /></span>
            <span className="block text-sm text-ink-soft lg:w-0 lg:min-w-full">{counts}</span>
          </p>}
          <div className="lg:order-2 lg:pt-1">{games.length > 0 && <Rank games={games} />}</div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 sm:max-lg:col-span-2 lg:order-4 lg:col-span-3">
          {now && <p className="min-w-0 max-w-none basis-full lg:me-auto lg:max-w-[40rem] lg:basis-auto">{now}</p>}
          {games.length > 0 && <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="inline-flex min-h-11 cursor-pointer items-center link">
            {t(open ? 'profile.spots.hide' : 'profile.spots.every')}<span className="sr-only">: {name}</span>
          </button>}
          {train}
        </div>
      </div>
      <div id={id} hidden={!open} className="pt-4">
        {open && <div className="grid gap-x-10 gap-y-5 lg:grid-cols-[28rem_minmax(0,1fr)]">
          <Board games={games} />
          <ul className="space-y-1.5 text-sm text-ink-soft [&>li]:max-w-[36rem]">{more}</ul>
        </div>}
      </div>
      {children}
    </li>
  );
}

/** Then against now, in one sentence: a trained pattern has the ledger's verdict, the others their newest games */
export function useNow() {
  const t = useT();
  const now = ({ ledger: l, games, rate }: PatternRow) => {
    if (!rate.available) return <span className="text-ink-soft">{t('profile.spots.now.none')}</span>;
    if (l) return t(`profile.spots.trained.${l.judgement}`, { a: l.since.missed, n: l.since.available, b: l.before.missed, m: l.before.available, total: l.judgement === 'holding' ? CONFIRM_GAMES : MIN_GAMES });
    const c = lately(games);
    return c.v === 'few' ? <span className="text-ink-soft">{t('profile.spots.now.few')}</span>
      : t(`profile.spots.now.${c.v}`, { a: c.now.missed, n: c.now.available, b: c.before.missed, m: c.before.available });
  };
  return now;
}

/** Your blind spots: the situations worth training first, a ruled row each, in the order home and the plan rank them;
 *  then the others in training; the rest wait behind a fold. Errors no pattern explains close the sheet. */
export default function PatternSheet({ rows, training, rest, plain, overall, foot }: {
  rows: PatternRow[]; training: PatternRow[]; rest: PatternRow[]; plain: Plain; overall: number; foot?: ReactNode;
}) {
  const t = useT();
  const fmt = useFormat();
  const tagName = useTagName();
  const now = useNow();
  const says = useVerdict();
  const toGo = useToGo();
  // before training a rate shows once it is a baseline (MIN_GAMES games with a chance); since, from the first
  const before = (r: Rate) => (r.available >= MIN_GAMES ? <RangedRate r={r} /> : '—');
  const of = (r: Rate) => (r.available < MIN_GAMES ? t('profile.ledger.of', { n: r.available, total: MIN_GAMES }) : fmt.number(r.available));
  const rates = (b: Rate, s: Rate) => <li>{t('profile.ledger.before')} {before(b)} · {t('profile.ledger.since')} <RangedRate r={s} /> · {t('profile.ledger.chances')} <bdi data-testid="ledger-chances">{of(s)}</bdi></li>;

  // the figures behind the row, for whoever opened it: its rate with the range, the verdict's rates, the games to go,
  // the baseline it lacks, the theme's rating, the puzzles' form
  const more = ({ tag, rate: r, per, ledger: l, form }: PatternRow) => <>
    {r.available > 0 && <li><span className="inline-block first-letter:uppercase">{isolated(t('profile.leaks.rate', { verb: t(`profile.verb.${verbOf(tag)}`), missed: r.missed, count: r.available, pct: fmt.percent(r.missed / r.available), range: ltr(fmt.percentRange(...wilson(r))) }))}</span></li>}
    {per !== undefined && <li data-testid="leak-per">{isolated(t('profile.leaks.per', { n: per }))}</li>}
    <li>{t('profile.spots.range')}</li>
    {l && <>
      <li>{t('profile.ledger.verdict')}: <span data-testid="ledger-verdict">{says(l)}</span>. {t('profile.spots.began', { date: fmt.day(l.start) })}</li>
      {rates(l.before, l.since)}
      {toMeasure(l) && <li data-testid="ledger-togo">{toGo(MIN_GAMES - l.since.available, l.pace)}</li>}
      {/* W11: only the measurement half makes a baseline, so about twice the games it is short of */}
      {l.judgement === 'nobase' && <li data-testid="ledger-nobase">{t('profile.ledger.nobaseMore', { count: 2 * (MIN_GAMES - l.before.available), date: fmt.day(l.start) })}{' '}
        <Link href="/import" className="link">{t('profile.ledger.nobaseImport')}</Link></li>}
      {/* the theme's own rating, once enough puzzles carry it; below the overall it is a note, never the verdict */}
      {l.rating !== undefined && <li>{t('profile.ledger.rating')} <bdi>{l.rating}</bdi>{l.behind && <>, {t('profile.ledger.behind', { overall })}</>}</li>}
    </>}
    {form && <li>{t('profile.ledger.form', { solved: form.available - form.missed, of: form.available })}</li>}
  </>;
  const spot = (r: PatternRow, primary = false) => {
    const href = trainHref(r.tag), near = looseDrill(r.tag);
    return <Spot key={r.tag} name={tagName(r.tag)} desc={t(`tag.${r.tag}.text`)} rate={r.rate} counts={t(`profile.spots.games.${verbOf(r.tag)}`)} games={r.games} now={now(r)} more={more(r)} data-judgement={r.ledger?.judgement}
      train={href && <span className="inline-flex flex-wrap items-center gap-x-4 gap-y-1">{near && <span className="text-sm text-ink-soft">{t('profile.spots.closest', { drill: t(near) })}</span>}<ButtonLink href={href} variant={primary ? 'primary' : 'secondary'} aria-label={t('profile.ledger.start', { tag: t(`tag.${r.tag}`) })}>{t('profile.leaks.train')}</ButtonLink></span>} />;
  };

  const pt = plain.trend, trended = pt && plain.at.length > 0;
  const plainNow = !trended || pt.trend === 'nobase' || pt.trend === 'measuring'
    ? plain.errors.available > 0 && t('profile.cross.share', { pct: fmt.percent(plain.errors.missed / plain.errors.available) })
    : pt.trend === 'holding' ? t('profile.ledger.plain.holding', { count: CONFIRM_GAMES - pt.since.available })
      : pt.trend === 'same' ? t('profile.ledger.v.same') : t(`profile.ledger.plain.${pt.trend}`);
  // one set of columns for all rows, the last as wide as its longest "122 of 283"
  const LIST = 'border-y-[1.5px] border-ink lg:grid lg:grid-cols-[minmax(0,1fr)_14.25rem_minmax(8.5rem,auto)] lg:gap-x-10';
  return (
    <section aria-labelledby="cross-h" data-testid="leaks">
      <h2 id="cross-h" className="font-display text-section font-bold">{t('today.spots') /* one name with the overview's sheet */}</h2>
      <p className="mt-1 max-w-[40rem]">{t(rows.length ? 'profile.spots.lead' : 'profile.spots.none')}</p>
      {!rows.length && <ButtonLink variant="primary" href="/import" className="mt-4">{t('home.hero.import')}</ButtonLink>}
      {rows.length > 0 && <p className="mt-1 mb-4 max-w-[40rem] text-sm text-ink-soft">{t('profile.spots.key')}</p>}
      <div data-testid="ledger">
        {rows.length > 0 && <ol className={LIST}>{rows.map((r, i) => spot(r, i === 0))}</ol>}
        {training.length > 0 && <>
          <p className="mt-8 mb-2 font-bold">{t(rows.length ? 'profile.spots.training' : 'profile.spots.trainingOnly')}</p>
          <ol className={LIST}>{training.map((r) => spot(r))}</ol>
        </>}
        {rest.length > 0 && (
          <details className="mt-4" open={!rows.length && rest.length <= 3 /* a first game or two: short enough to read at once */}>
            <summary className="min-h-11 cursor-pointer content-center text-ink-soft hover:text-ink">{t(rows.length ? 'profile.spots.more' : 'profile.spots.soFar', { n: rest.length })}</summary>
            <ol className={`mt-2 ${LIST}`}>{rest.map((r) => spot(r))}</ol>
          </details>
        )}
        {/* not a pattern: a trend with no verdict of fixed, never a target or a season (lib/skills.ts plainTrend) */}
        {plain.games.available > 0 && (
          <ul className={`mt-6 ${LIST}`}>
            <Spot data-testid="ledger-plain" data-trend={pt?.trend} name={t('profile.judgement')} desc={t('profile.judgement.text')} rate={plain.games} counts={t('profile.spots.withOne')} games={plain.list} now={plainNow}
              train={<ButtonLink href="/puzzles/judge">{t('profile.ledger.plain.judge')}</ButtonLink>}
              more={<>
                {trended && rates(pt.before, pt.since)}
                <li>{t('profile.ledger.plain.note')}</li>
                <li><Link className="inline-flex min-h-11 items-center link" href="/puzzles/positional">{t('profile.ledger.plain.positional')}</Link></li>
              </>}>
              {plain.at.length > 0 && <details data-testid="no-pattern-list">
                <summary className="min-h-11 cursor-pointer content-center text-ink-soft hover:text-ink">{t('profile.ledger.plain.list', { count: plain.at.length })}</summary>
                <ol className="grid gap-x-6 sm:grid-cols-2 lg:grid-cols-4">
                  {plain.at.slice(0, LISTED).map((o) => (
                    <li key={`${o.gameId}:${o.ply}`}>
                      <Link className="inline-flex min-h-11 items-center link" href={`/games/${encodeURIComponent(o.gameId)}?ply=${o.ply}`}>
                        {t('profile.ledger.plain.at', { date: fmt.day(o.date), move: Math.ceil(o.ply / 2) })}
                      </Link>
                    </li>
                  ))}
                </ol>
                {plain.at.length > LISTED && <p className="py-2 text-sm text-ink-soft">{t('profile.ledger.plain.newest', { n: LISTED })}</p>}
              </details>}
            </Spot>
          </ul>
        )}
        {foot && <div className="mt-4">{foot}</div>}
      </div>
    </section>
  );
}

/** Under the rows: what training a pattern will show, before you trained one, and how the verdicts are judged, folded. */
export function PatternFoot({ trained, leak, measured, fixed }: {
  trained: boolean /* real work on a pattern, not only the plan's targeting */; leak: boolean; measured: number /* ledger rows */; fixed: number;
}) {
  const t = useT();
  return (
    <div className="space-y-1 text-sm text-ink-soft">
      {!trained && <p data-testid="ledger-empty" className="max-w-[40rem]">{t(leak ? 'profile.ledger.empty' : 'profile.ledger.emptyNoLeak', { days: SETTLE_DAYS })}</p>}
      {measured > 0 && <p data-testid="ledger-count" className="text-base text-ink">{t('profile.ledger.count', { fixed, total: measured })}</p>}
      <details>
        <summary className="min-h-11 cursor-pointer content-center hover:text-ink">{t('profile.ledger.how')}</summary>
        <div className="max-w-[40rem] space-y-2 pb-2">
          <p>{t('profile.leaks.ranked')}</p>
          <p>{t('profile.ledger.plainRule', { days: SETTLE_DAYS, last: RECENT_GAMES, games: MIN_GAMES, confirm: CONFIRM_GAMES })}</p>
          {/* W9: what the test can and can't see, near the verdicts (a simulation of the rule: lib/mastery.test.ts) */}
          {measured > 0 && <p data-testid="ledger-power">{t('profile.ledger.power')}</p>}
          <p>{t('profile.ledger.rule', { days: SETTLE_DAYS, games: MIN_GAMES, since: MIN_SINCE, last: RECENT_GAMES, weeks: PACE_WEEKS, confirm: CONFIRM_GAMES, months: Math.round(FAR_WEEKS / 4.35), firm: FIRM_GAMES })}</p>
        </div>
      </details>
    </div>
  );
}
