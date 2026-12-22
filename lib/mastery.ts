import type { Tag } from '@/lib/analysis/tags';
import type { Rate } from '@/lib/profile';
import { CONFIRM_GAMES, datedGames, MIN_ATTEMPTS, MIN_GAMES, MIN_SINCE, pace, provenDrop, provenRise, themeRatings, transfer, type CardWork, type Look, type Pace, type Transfer } from '@/lib/skills';
import type { AttemptRow, GameRow, OpportunityRow } from '@/lib/types';

// "Is your training working?", on the profile, the plan and in the report. A pattern is judged only by games played
// after its training began, never by time spent or by the games you came in with, and it drops back as soon as
// those games stop showing it, so it can't be farmed.

/** When training began: the first import (Infinity without games, so no game counts as played after it). */
export const firstImport = (games: Pick<GameRow, 'importedAt'>[]) => games.reduce((m, g) => Math.min(m, g.importedAt), Infinity);

/** The overall puzzle rating after the latest rated attempt, as the rating module stores it. */
export const overallRating = (attempts: AttemptRow[]) =>
  [...attempts].filter((a) => a.ratingAfter !== undefined).sort((a, b) => b.at - a.at)[0]?.ratingAfter ?? 1500;

// The verdicts, in the order rows are listed: what moved first, then what hasn't, then what can't be judged. All
// counts are games with a chance (lib/rates.ts byGame): the last RECENT_GAMES of them from the measurement half before
// training against all those since (lib/skills.ts transfer). Games decide alone: a theme rating below the overall
// rating is a note on the row (`behind`), never a verdict.
// nobase: under MIN_GAMES from before, so nothing to compare with.
// measuring: under MIN_SINCE since, or under MIN_GAMES since and no lower rate: too few to say anything yet.
// better: MIN_SINCE to MIN_GAMES since and a lower rate: early, not a verdict.
// One look, once MIN_GAMES games since: the test (provenDrop: MIN_GAMES on each side and a drop beyond the untrained
// patterns' drift that a one-sided test puts at 90%) on those first MIN_GAMES, never re-judged as newer games come in, so
// looking after every game can't turn chance into "fixed". (While an import's older games are still being analysed,
// newest first, the first MIN_GAMES can still shift back in time; it settles once they are done, and nothing is stored.) holding: it passed, under CONFIRM_GAMES since. fixed: it
// passed and still passes on the first CONFIRM_GAMES and on all games since (a fixed pattern goes back once your games
// stop showing it). worse: provenRise at the look (and on all games since, from CONFIRM_GAMES on). same: anything
// else from MIN_GAMES on: no clear change (verdict says slightly lower or higher). A rate at or above the one before
// is never better.
export const JUDGEMENTS = ['fixed', 'holding', 'better', 'worse', 'same', 'measuring', 'nobase'] as const;
export type Judgement = (typeof JUDGEMENTS)[number];
export type LedgerRow = { tag: Tag; before: Rate; since: Rate; start: number /* when training began */;
  rating?: number /* the theme rating, once MIN_ATTEMPTS puzzles carry it */; behind?: true /* that rating is below the overall: a note, not a verdict */;
  work: number /* real work on it: targeted and theme puzzles, and its own drill once planned (lib/skills.ts trainingStarts) */;
  judgement: Judgement; pace?: Pace /* how often it comes up lately (lib/skills.ts pace) */ };

const lower = (a: Rate, b: Rate) => b.missed / b.available < a.missed / a.available;

function judge(e: Rate, c: Rate, drift: number, [first, confirm]: [Look, Look]): Judgement {
  if (e.available < MIN_GAMES) return 'nobase';
  const n = c.available;
  if (n < MIN_GAMES) return n >= MIN_SINCE && lower(e, c) ? 'better' : 'measuring';
  if (provenDrop(e, first.rate, first.control)) {
    if (n < CONFIRM_GAMES) return 'holding';
    return provenDrop(e, confirm.rate, confirm.control) && provenDrop(e, c, drift) ? 'fixed' : 'same';
  }
  return provenRise(e, first.rate) && (n < CONFIRM_GAMES || provenRise(e, c)) ? 'worse' : 'same';
}

/**
 * A row per pattern trained on purpose (targeted or theme puzzles on it, or the plan targeting it: `planned`, from
 * lib/plan/starts.ts loadStarts), judged by the rule above. `overall`: the overall puzzle rating, for the note;
 * `imported` is the first import's time (firstImport); `cards`: card-drill work for `work` (lib/plan/starts.ts
 * drillWork); `now`, for each row's pace (none without it).
 */
export function ledger(attempts: AttemptRow[], opps: OpportunityRow[], overall: number, imported: number, planned: Partial<Record<Tag, number>> = {}, cards: CardWork = {}, now?: number): LedgerRow[] {
  const ratings = themeRatings(attempts), games = now === undefined ? [] : datedGames(opps);
  return (Object.entries(transfer(opps, attempts, imported, planned, cards)) as [Tag, Transfer][])
    .map(([tag, { earlier, recent, since, work, control, looks }]) => {
      const r = ratings[tag], rating = r && r.n >= MIN_ATTEMPTS ? r.rating : undefined;
      return { tag, before: earlier, since: recent, start: since, rating, ...(rating !== undefined && rating < overall ? { behind: true as const } : {}),
        work, judgement: judge(earlier, recent, control, looks), ...(now === undefined ? {} : { pace: pace(games, tag, now) }) };
    })
    .sort((a, b) => JUDGEMENTS.indexOf(a.judgement) - JUDGEMENTS.indexOf(b.judgement));
}

/** What a verdict says: the message (profile.ledger.v.*) and its values. `judgement` may be one a share link stored
 *  under an older rule ('rating': games had proven the drop, so fixed now that games decide). `frozen`: a share
 *  link, which never updates: nothing early or unconfirmed reads as progress there, only as still measuring. */
export function verdict(r: { judgement: string; before: Rate; since: Rate }, frozen = false) {
  const n = r.since.available;
  let v = r.judgement === 'rating' ? 'fixed' : r.judgement;
  if (frozen && v === 'holding') return { v: 'measuring', vars: { n, total: CONFIRM_GAMES } } as const;
  if (v === 'better' && (frozen || n >= MIN_GAMES)) v = n < MIN_GAMES ? 'measuring' : 'same'; // a link stored when better ran on
  if (v === 'same') v = lower(r.before, r.since) ? 'lower' : lower(r.since, r.before) ? 'higher' : 'same';
  return { v: v as 'fixed' | 'holding' | 'better' | 'worse' | 'same' | 'lower' | 'higher' | 'measuring' | 'nobase',
    vars: { n, total: MIN_GAMES, ...(v === 'holding' ? { count: CONFIRM_GAMES - n } : {}) } };
}
