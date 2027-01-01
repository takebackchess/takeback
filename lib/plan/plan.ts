import type { Tag } from '@/lib/analysis/tags';
import type { MsgKey } from '@/lib/i18n/t';
import type { Level } from '@/lib/settings';
import { targetThemes } from '@/lib/puzzles/targets';
import type { OpportunityRow } from '@/lib/types';
import type { Thinking } from './drills';
import { FIRST_PASS_MS, fitBudget } from './estimate';
import { OPENINGS_FIRST, type Phase } from './tournament';

/** `label`: a name other than the kind's (LABEL), set by makePlan (W3: the self-review's first pass). */
export type PlanItem = { kind: 'targeted' | 'rated' | 'review' | 'repertoire' | 'selfreview' | 'prep' | 'check' | Thinking | 'memory'; target: number; href: string; label?: MsgKey };
type Kind = PlanItem['kind'];

const TARGETED: Omit<PlanItem, 'target'> = { kind: 'targeted', href: '/puzzles/targeted' };
const RATED: PlanItem = { kind: 'rated', target: 5, href: '/puzzles/rated' };
// everything due (mistake cards, repertoire lines, play-outs, critical moments, endgames) in one queue: app/[locale]/due
const REVIEW: Omit<PlanItem, 'target'> = { kind: 'review', href: '/due' };
// U12: with a tournament coming, the repertoire lines due get a row of their own, out of the due-today row
const REPERTOIRE: Omit<PlanItem, 'target'> = { kind: 'repertoire', href: '/puzzles/repertoire' };
const MEMORY: PlanItem = { kind: 'memory', target: 1, href: '/memory' };
// a tournament's newest prep sheet, opened by its id (lib/prep.ts sheetId); without one, the saved sheets' list
const PREP: PlanItem = { kind: 'prep', target: 1, href: '/prep#prep-saved' };
export const prepHref = (key: string) => `/prep?sheet=${encodeURIComponent(key.replace(/^prep:/, ''))}`;
/** A stored prep link in its own shape only (shown rows may come from sync or a backup file). */
export const isPrepHref = (h: unknown): h is string => typeof h === 'string' && /^\/prep\?sheet=[A-Za-z0-9_-]+$/.test(h);
// One deep exercise is a long calculation; the others are short positions.
const THINKING_ITEM: Record<Thinking, PlanItem> = {
  threat: { kind: 'threat', target: 5, href: '/puzzles/threat' },
  positional: { kind: 'positional', target: 5, href: '/puzzles/positional' },
  defence: { kind: 'defence', target: 5, href: '/puzzles/defence' },
  deep: { kind: 'deep', target: 1, href: '/puzzles/deep' },
  clock: { kind: 'clock', target: 5, href: '/puzzles/clock' },
};
export const REVIEW_MAX = 10;
/** U11: the budget the targets are set for; a longer one asks for more of each row (not more deep exercises), up to
 *  twice as many at 60 minutes (V18). Past that the time goes to more rows and drills (rowCap, drills.ts extraDrills),
 *  so no row asks for an evening's worth of one thing. */
const BASE_MS = 30 * 60_000, SCALE_MAX_MS = 60 * 60_000;

/** Each item's link: the one place it is set, also for rows read back from storage (lib/plan/load.ts). The self-review
 *  row links to its game (selfHref); this is its fallback. */
export const HREF = Object.fromEntries([TARGETED, RATED, REVIEW, REPERTOIRE, MEMORY, PREP, ...Object.values(THINKING_ITEM), { kind: 'selfreview', href: '/games' }, { kind: 'check', href: '/games' }]
  .map((i) => [i.kind, i.href])) as Record<Kind, string>;
export const selfHref = (gameId: string) => `/games/${encodeURIComponent(gameId)}?self=1`;
/** A stored self-review link is kept only in selfHref's shape (rows may come from sync or a backup file). */
export const isSelfHref = (h: unknown): h is string => typeof h === 'string' && /^\/games\/[^/?#]+\?self=1$/.test(h);
// V12, between rounds: the review of the game just played, for a five-minute look at its opening
const checkHref = (gameId: string) => `/games/${encodeURIComponent(gameId)}`;

/** Each item's name; the newer drills use their own page titles. The prep row's takes the event's name ({event}). */
export const LABEL: Record<Kind, MsgKey> = {
  targeted: 'plan.item.targeted', rated: 'plan.item.rated', review: 'plan.item.review', repertoire: 'plan.item.repertoire', selfreview: 'plan.item.self',
  prep: 'plan.item.prep', check: 'plan.item.check', memory: 'plan.item.memory', threat: 'puzzles.threat', positional: 'puzzles.positional', defence: 'puzzles.defence', deep: 'puzzles.deep', clock: 'puzzles.clock',
};

/** One short session: never more than five rows, as before the newer drills. A longer budget adds a row per 15 minutes
 *  above 30 (45: six; 60 and 90: seven), never past MAX_ROWS, so a long evening's plan still reads at a glance. */
export const MAX_ITEMS = 5;
export const MAX_ROWS = 7;
export const rowCap = (budgetMs = 0) => Math.min(MAX_ROWS, MAX_ITEMS + Math.max(0, Math.floor((budgetMs - BASE_MS) / (15 * 60_000))));
// Most valuable first; over the cap or the time budget, items are dropped from the end. The tactics row (targeted or
// rated, so a plan always keeps one) and the review queue, which piles up when skipped, come first, then the thinking
// drill; the memory drill goes first. Rows already worked on today are kept ahead of all of these.
const VALUE: Kind[] = ['targeted', 'review', 'repertoire', 'rated', 'threat', 'positional', 'defence', 'clock', 'deep', 'selfreview', 'prep', 'memory'];
// T18, strong players: the day's thinking drill holds a fixed place (first, so neither the cap nor the budget drops
// it), then the due-today queue, then the last serious game reviewed yourself, then fewer tactics.
const STRONG_VALUE: Kind[] = ['deep', 'threat', 'positional', 'defence', 'clock', 'review', 'repertoire', 'selfreview', 'targeted', 'rated', 'prep', 'memory'];

// The order rows are listed in. Strong: the deep exercise, on its days, is the main item and comes first.
const ORDER: Kind[] = ['targeted', 'rated', 'review', 'repertoire', 'selfreview', 'threat', 'positional', 'defence', 'clock', 'deep', 'prep', 'memory'];
const STRONG_ORDER: Kind[] = ['deep', 'review', 'repertoire', 'selfreview', 'targeted', 'rated', 'threat', 'positional', 'defence', 'clock', 'prep', 'memory'];
// A tournament coming or on: prep, the opening check, the repertoire lines and the due-today queue lead both lists.
const LEAD: Kind[] = ['prep', 'check', 'repertoire', 'review'];
const openingsFirst = (kinds: Kind[]): Kind[] => [...LEAD, ...kinds.filter((k) => !LEAD.includes(k))];
const selfFirst = (kinds: Kind[]): Kind[] => ['selfreview', ...kinds.filter((k) => k !== 'selfreview')];

/** `review`: everything due in the review queue; adds its row when above zero. `repertoire`: the repertoire lines due,
 *  a row of their own with a tournament coming or on (left out of `review` then). `selfReview`: the id of the newest
 *  rapid or classical game you haven't reviewed yourself (a row at the strong level only). `thinking`: today's thinking
 *  drill (lib/plan/drills.ts), if any; `extra`: more of them with a longer budget (load.ts). `longSelf` (V18): the
 *  self-review is of a classical or correspondence game, paced as one (estimate.ts longSelfMs): the day's main item,
 *  listed first, and neither the cap nor the budget drops or shrinks it; the other rows shrink instead. With an event
 *  close or on (W3) its rows still lead, and the review stays, a first pass of a long game (load.ts paces it at
 *  FIRST_PASS_MS), unless the day has only that much time, when it is sized like any other row. `budget`: the time the day is
 *  sized to, with each kind's pace (lib/plan/estimate.ts). `tournament`: an event's phase (lib/plan/tournament.ts),
 *  its newest prep sheet's settings key (a prep row: before the event, and on its days while a round is ahead), and
 *  `check`, the id of the game just played on a round day (an opening check row). */
// `worked`: kinds done today; neither the cap nor the budget drops one of them, so a row doesn't vanish when a higher one
// turns up later. `shown`: the rows already shown today (lib/plan/load.ts). They stay, with their targets, ahead of
// everything else, so work done off the plan can't swap a row out; new rows only fill free places.
export function makePlan(input: {
  opps: OpportunityRow[]; targets?: ReturnType<typeof targetThemes> /* lib/skillRecord.ts loadTargets */; review?: number; repertoire?: number; selfReview?: string; longSelf?: boolean; thinking?: Thinking; extra?: readonly Thinking[];
  counts?: Partial<Record<Thinking, number>>; level?: Level;
  worked?: ReadonlySet<Kind>; shown?: readonly PlanItem[]; budget?: { ms: number; pace: Record<Kind, number> };
  tournament?: { phase: Phase; prep?: string; check?: string };
}): { tags: Tag[]; items: PlanItem[]; needsGames: boolean } {
  const { tags, themes } = input.targets ?? targetThemes(input.opps);
  const strong = input.level === 'strong';
  const shown = input.shown ?? [];
  const phase = input.tournament?.phase;
  const first = !!phase && OPENINGS_FIRST.includes(phase);
  const light = phase === 'light' || phase === 'calm'; // the last days before: no memory drill or rated puzzles
  const long = strong && !!input.longSelf && !first;
  // U11: targets grow with the budget, e.g. 10 targeted puzzles at 30 minutes, 15 at 45, 20 from 60 on
  const f = Math.max(1, Math.min(input.budget?.ms ?? 0, SCALE_MAX_MS) / BASE_MS);
  const more = (n: number) => Math.round(n * f);
  // V18: never more positions than the drill has today (its count when picked), so a longer budget's row can be finished
  const drill = (k: Thinking): PlanItem =>
    ({ ...THINKING_ITEM[k], target: Math.max(1, Math.min(k === 'deep' ? 1 : more(THINKING_ITEM[k].target), input.counts?.[k] ?? Infinity)) });
  const review = input.review ? [{ ...REVIEW, target: Math.min(more(REVIEW_MAX), input.review) }] : [];
  const openings: PlanItem[] = first ? [
    ...(input.repertoire ? [{ ...REPERTOIRE, target: Math.min(more(REVIEW_MAX), input.repertoire) }] : []),
    ...(input.tournament!.prep ? [{ ...PREP, href: prepHref(input.tournament!.prep) }] : []),
    ...(input.tournament!.check ? [{ kind: 'check' as const, target: 1, href: checkHref(input.tournament!.check) }] : []),
  ] : [];
  const self: PlanItem[] = strong && input.selfReview ? [{ kind: 'selfreview', target: 1, href: selfHref(input.selfReview) }] : [];
  const fresh: PlanItem[] = phase === 'during' ? [...review, ...openings, ...self] : [ // on the event's days: reviews, openings and prep
    // no pattern with puzzles stands out yet (or no games): rated puzzles keep the tactics going; a target with a
    // drill of its own (TAG_DRILL) is linked from the targets list on the plan page instead
    ...(themes.length ? [{ ...TARGETED, target: more(strong ? 6 : 10) }] : input.opps.length && !light ? [{ ...RATED, target: more(RATED.target) }] : []),
    ...review,
    ...openings,
    ...self,
    ...(input.thinking ? [drill(input.thinking)] : []),
    ...[...new Set(input.extra)].filter((k) => k !== input.thinking).map(drill),
    ...(light ? [] : [MEMORY]),
  ];
  const all = [...shown, ...fresh.filter((i) => !shown.some((s) => s.kind === i.kind))];
  const value = first ? openingsFirst(strong ? STRONG_VALUE : VALUE) : long ? selfFirst(STRONG_VALUE) : strong ? STRONG_VALUE : VALUE;
  const rank = (i: PlanItem) => (shown.includes(i) ? -2 * value.length : input.worked?.has(i.kind) ? -value.length : 0) + value.indexOf(i.kind);
  let keep = [...all].sort((a, b) => rank(a) - rank(b)).slice(0, rowCap(input.budget?.ms));
  // V10: its lines are out of the due-today row and queue, so the repertoire row stays, even as a row past MAX_ITEMS
  const rep = all.find((i) => i.kind === 'repertoire');
  if (rep && !keep.includes(rep)) keep.push(rep);
  const pass = first && (input.budget?.ms ?? Infinity) > FIRST_PASS_MS ? all.find((i) => i.kind === 'selfreview') : undefined;
  if (pass && !keep.includes(pass)) keep.push(pass);
  if (input.budget) {
    const { pace, ms } = input.budget, fixed = (i: PlanItem) => i === pass || shown.includes(i) || !!input.worked?.has(i.kind);
    // V18: the long review keeps its whole time and the rest is sized to what is left, the first of them keeping one
    // unit as ever; past today's time it stays with only the rows that always keep one (the page says it runs over)
    const self = long ? keep.find((i) => i.kind === 'selfreview') : undefined;
    keep = self ? [self, ...fitBudget(keep.filter((i) => i !== self), pace, Math.max(0, ms - self.target * pace.selfreview), fixed)]
      : fitBudget(keep, pace, ms, fixed);
  }
  const order = first ? openingsFirst(strong ? STRONG_ORDER : ORDER) : long ? selfFirst(STRONG_ORDER) : strong ? STRONG_ORDER : ORDER;
  // a check row kept from earlier today opens the game just played, which a second round of the day may have changed;
  // (the prep row likewise opens the next opponent's sheet);
  // with that game gone (deleted, or imported again under another id) the row goes, as it could never be done
  const check = input.tournament?.check, prep = phase === 'during' ? input.tournament!.prep : undefined;
  const items = keep.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))
    .flatMap((i) => (i.kind === 'selfreview' && first && input.longSelf ? [{ ...i, label: 'plan.item.selfFirstPass' as const }]
      : i.kind === 'prep' && prep ? [{ ...i, href: prepHref(prep) }]
      : i.kind !== 'check' ? [i] : check ? [{ ...i, href: checkHref(check) }] : []));
  return { tags, items, needsGames: input.opps.length === 0 };
}
