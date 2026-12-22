'use client';

import type { Tag } from '@/lib/analysis/tags';
import { MIN_GAMES, PACE_WEEKS, toGoAt, wilson, type Pace } from '@/lib/skills';
import { verdict, type LedgerRow } from '@/lib/mastery';
import { PROVISIONAL, type Rate } from '@/lib/rates';
import { useFormat, useT } from '@/components/i18n/I18nProvider';

// The training ledger's words, shared by the profile's pattern sheet (PatternSheet.tsx) and the share page.

/** A miss rate, with its 80% range in soft ink once there is one: "15% (8–28%)". */
export function RangedRate({ r }: { r: Rate }) {
  const fmt = useFormat();
  if (!r.available) return <>—</>;
  const [lo, hi] = wilson(r);
  return <><bdi>{fmt.percent(r.missed / r.available)}</bdi> <span className="font-normal text-ink-soft">(<bdi>{fmt.percentRange(lo, hi)}</bdi>)</span></>;
}

/** "About 14 more games, about 2 months at your pace": `more` games with a chance at a pattern at your `pace` (lib/skills.ts
 *  pace); where a date would be far off or shaky, "about 28 of your games" instead (toGoAt). */
export function useToGo() {
  const t = useT();
  return (more: number, pace?: Pace) => {
    const to = pace && toGoAt(more, pace);
    if (!to) return t('profile.ledger.togoNone', { count: more, weeks: PACE_WEEKS });
    if (!to.dated) return t('profile.ledger.togoMine', { count: more, mine: to.mine });
    const time = to.weeks <= 8 ? t('profile.ledger.weeks', { count: Math.max(1, Math.round(to.weeks)) }) : t('profile.ledger.months', { count: Math.round(to.weeks / 4.35) });
    return t('profile.ledger.togo', { count: more, time });
  };
}

/** A pattern's name, marked provisional while its detection is (lib/rates.ts PROVISIONAL). */
export function useTagName() {
  const t = useT();
  return (tag: Tag) => (PROVISIONAL.has(tag) ? t('profile.provisional', { tag: t(`tag.${tag}`) }) : t(`tag.${tag}`));
}

/** A ledger row's verdict in words (lib/mastery.ts verdict); `frozen` on a share link. */
export function useVerdict() {
  const t = useT();
  return (r: Parameters<typeof verdict>[0], frozen = false) => {
    const { v, vars } = verdict(r, frozen);
    return t(`profile.ledger.v.${v}`, vars);
  };
}

/** The rows still short of MIN_GAMES games since, which say how far they are: what can still be measured. */
export const toMeasure = (r: LedgerRow) => r.judgement !== 'nobase' && r.since.available < MIN_GAMES;
