'use client';

import { noPattern, TAGS, type Tag } from '@/lib/analysis/tags';
import { avgSpentMs, endgameRates, gameRates, phaseRates, type Rate } from '@/lib/profile';
import { looseDrill, trainHref } from '@/lib/puzzles/targets';
import { plainTrend, rankedLeaks, recentGames } from '@/lib/skills';
import { loadTrainingForm } from '@/lib/skillRecord';
import { spotGames, tagGames, verbOf, worth } from '@/lib/spots';
import { judgement, perTen } from '@/lib/rates';
import type { EndgameType, Phase } from '@/lib/analysis/motifs';
import { loadStarts } from '@/lib/plan/starts';
import type { OpportunityRow } from '@/lib/types';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import PatternSheet, { PatternFoot, type PatternRow } from '@/components/profile/PatternSheet';
import RateTable, { JUDGED, type RateRow } from '@/components/profile/RateTable';
import RollingChart from '@/components/profile/RollingChart';
import CoachTip from '@/components/coach/CoachTip';
import { useTagName } from '@/components/profile/TrainingLedger';
import ProfileFrame, { loadBase, loadLedger, loadOpps, newestMistake, verdictOpps } from '@/components/profile/ProfileFrame';
import { SectionHead } from '@/components/ui';

async function load() {
  const base = await loadBase();
  // `leaks`: the one ranking home, the plan and the overview share, over every counted speed (W8)
  const [opps, all, starts] = await Promise.all([loadOpps(base), base.only ? verdictOpps() : undefined, loadStarts()]);
  const ledger = await loadLedger(base, all ?? opps);
  const d = { base, opps, all: all ?? opps, leaks: rankedLeaks(all ?? opps), starts, ledger, form: await loadTrainingForm(ledger.attempts) };
  return { ...d, own: await newestMistake(base, opps, named(d)) };
}

/** The patterns most worth training first: the leaks as ranked everywhere, then the rest by the games they were missed in. */
const ordered = ({ opps, leaks }: { opps: OpportunityRow[]; leaks: Tag[] }) => {
  const rates = gameRates(opps);
  return [...leaks, ...TAGS.filter((tag) => !leaks.includes(tag)).sort((a, b) => rates[b].missed - rates[a].missed || worth(rates[b]) - worth(rates[a]))];
};

/** The pattern the title names: the table's first row, of the patterns seen in enough games to rank. */
const named = (d: Parameters<typeof ordered>[0]) => { const rates = gameRates(d.opps); return ordered(d).find((tag) => rates[tag].available >= JUDGED && rates[tag].missed); };
const title = (d: Awaited<ReturnType<typeof load>>, t: ReturnType<typeof useT>) => {
  const rates = gameRates(d.opps), top = named(d);
  return top ? t('profile.patterns.fact', { tag: t(`tag.${top}`), verb: t(`profile.verb.${verbOf(top)}`), missed: rates[top].missed, count: rates[top].available })
    : t('profile.patterns.factNone', { count: d.base.done.length });
};

// the rows that show before "Show all": as many as a phone reads without tiring
const TOP = 6;
// the blind spots above the fold
const SHEET_TOP = 5;

// where a phase and an endgame type are trained
const PHASE_DRILL: Record<Phase, string> = { opening: '/puzzles/repertoire', middlegame: '/puzzles/theme?theme=middlegame', endgame: '/puzzles/endgames' };
const ENDGAME_DRILL: Record<EndgameType, string> = { pawn: 'pawnEndgame', rook: 'rookEndgame', minor: 'bishopEndgame', queen: 'queenEndgame' };

/** Your blind spots in full, the first thing on the page. */
function Spots({ base, opps, all, form, ledger: { overall, rows } }: Awaited<ReturnType<typeof load>>) {
  const fmt = useFormat();
  // ruling 8: a miss rate needs a chance in MIN_CHANCES games; a pattern you never missed is no leak. W10: one
  // ranking for the sheet's leaks, the top leak, what to train and the plan's targets (lib/puzzles/targets.ts): misses
  // per 10 of the last games of the selection half (lib/skills.ts rankedLeaks), so the baseline that judges it stays clean
  const last = recentGames(all), selRates = gameRates(last), selGames = last.length;
  const per = (tag: Tag) => fmt.number(perTen(selRates[tag], selGames), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const ranked = rankedLeaks(all);
  const trained = new Map(rows.map((r) => [r.tag, r]));
  // the figures under the speed filter: the leaks, then the others you train (a fixed one is no leak any more, and its verdict must show), then behind the fold the rest you missed, by the games missed in
  const rates = gameRates(opps);
  const mine = rows.map((r) => r.tag);
  const main = ranked.slice(0, SHEET_TOP) /* a trained pattern is no blind spot by itself: it goes under training */;
  const training = mine.filter((tag) => !main.includes(tag));
  const rest = TAGS.filter((tag) => !trained.has(tag) && !main.includes(tag) && rates[tag].missed > 0)
    .sort((a, b) => rates[b].missed - rates[a].missed || rates[a].available - rates[b].available);
  // W7: a game waiting for your own review gives no per-game verdict away, so it is no square
  const shown = opps.filter((o) => !base.held.has(o.gameId));
  const row = (tag: Tag): PatternRow => ({ tag, games: tagGames(shown, tag), rate: rates[tag], ledger: trained.get(tag), per: ranked.includes(tag) ? per(tag) : undefined, form: form?.[tag] });
  // V16: errors no pattern explains, newest first, and their trend since the first training began
  const at = all.filter((o) => o.bad && noPattern(o.missed) && !base.held.has(o.gameId)).sort((a, b) => b.date - a.date || b.ply - a.ply);
  const { errors, games } = judgement(opps);
  const trend = rows.length ? plainTrend(all, Math.min(...rows.map((r) => r.start))) : undefined;
  return (
    <PatternSheet rows={main.map(row)} training={training.map(row)} rest={rest.map(row)} overall={overall}
        plain={{ list: spotGames(shown, () => true, (o) => o.bad && noPattern(o.missed)), games, errors, trend, at }}
        foot={<PatternFoot trained={rows.some((r) => r.work > 0)} leak={ranked.length > 0} measured={rows.length} fixed={rows.filter((r) => r.judgement === 'fixed').length} />} />
  );
}

/** What a table shows and what to do with it, before its figures. */
const Lead = ({ children }: { children: string }) => <p className="max-w-[40rem]">{children}</p>;

export default function ProfilePatterns() {
  const t = useT();
  const name = useTagName();
  return (
    <ProfileFrame section="patterns" load={load} title={(d) => title(d, t)} art={(d) => d.own}>{(d) => {
      const { opps, leaks, starts } = d;
      // patterns per game, with their 80% range; phases and endgame types stay mistakes per move (a share of moves, no range)
      const rates = gameRates(opps);
      const gamesWhere = (f: (o: (typeof opps)[number]) => boolean) => new Set(opps.filter(f).map((o) => o.gameId)).size;
      const plain = judgement(opps).games;
      // judgement errors: a row of its own, games with an error no pattern explains (never a leak or a target), last
      const train = (tag: Tag) => { const near = looseDrill(tag); return near ? t('profile.spots.closest', { drill: t(near) }) : t('profile.ledger.start', { tag: t(`tag.${tag}`) }); };
      const tacticRows: RateRow[] = [...ordered({ opps, leaks }).map((tag) => ({ key: tag, label: name(tag), desc: t(`tag.${tag}.text`), rate: rates[tag], games: rates[tag].available,
        next: { href: trainHref(tag)!, label: train(tag) } })),
        { key: 'judgement', label: t('profile.judgement'), desc: t('profile.judgement.text'), rate: plain, games: plain.available }];
      const ranked = tacticRows.filter((r) => r.rate.available >= JUDGED), thin = tacticRows.filter((r) => r.rate.available > 0 && r.rate.available < JUDGED);
      const times = avgSpentMs(opps);
      const byWorth = (a: RateRow, b: RateRow) => worth(b.rate) - worth(a.rate);
      const phaseRows: RateRow[] = (Object.entries(phaseRates(opps)) as [Phase, Rate][]).map(([p, rate]) => ({ key: p, label: t(`profile.phase.${p}`), rate,
        games: gamesWhere((o) => o.phase === p), ms: times[p], next: { href: PHASE_DRILL[p], label: t(`profile.phase.train.${p}`) } })).sort(byWorth);
      const endRows: RateRow[] = (Object.entries(endgameRates(opps)) as [EndgameType, Rate][]).map(([k, rate]) => ({ key: k, label: t(`profile.endgame.${k}`), rate,
        games: gamesWhere((o) => o.endgame === k), next: { href: `/puzzles/theme?theme=${ENDGAME_DRILL[k]}`, label: t(`profile.endgame.train.${k}`) } })).sort(byWorth);
      return <>
        <div className="space-y-16">
          <Spots {...d} />
          <section className="space-y-4"><SectionHead>{t('profile.tactics')}</SectionHead>
            <Lead>{t('profile.tactics.lead')}</Lead>
            <p className="max-w-[40rem] text-sm text-ink-soft">{t('profile.tactics.note')}</p>
            {ranked.length > 0 && <RateTable caption={t('profile.tactics')} first={t('profile.pattern')} countHead={t('profile.missedChances')} rows={ranked} range order={t('profile.tactics.order')}
              top={TOP} more={t('profile.tactics.all', { n: ranked.filter((r) => r.key !== 'judgement').length })} />}
            {/* patterns with a chance in under 10 games say nothing yet: they wait behind a toggle instead of filling the page with zeros */}
            {thin.length > 0 && (
              <details className="group" open={ranked.length === 0}>
                <summary className="min-h-11 cursor-pointer content-center text-ink-soft hover:text-ink">{t('profile.thin', { count: thin.length })}</summary>
                <RateTable caption={t('profile.thinCaption')} first={t('profile.pattern')} countHead={t('profile.missedChances')} rows={thin} range order={t('profile.tactics.order')} />
              </details>
            )}</section>
          <section className="space-y-4"><SectionHead>{t('profile.overTime')}</SectionHead>
            <RollingChart opps={opps} starts={starts} /></section>
          <section className="min-w-0 space-y-4"><SectionHead>{t('profile.byPhase')}</SectionHead>
            <Lead>{t('profile.byPhase.lead')}</Lead>
            <RateTable caption={t('profile.byPhase')} first={t('profile.phase')} countHead={t('profile.mistakesMoves')} rows={phaseRows} timeHead={t('profile.avgTime')} order={t('profile.byPhase.order')} /></section>
          <section className="min-w-0 space-y-4"><SectionHead>{t('profile.endgames')}</SectionHead>
            <Lead>{t('profile.endgames.lead')}</Lead>
            <RateTable caption={t('profile.endgames')} first={t('profile.type')} countHead={t('profile.mistakesMoves')} rows={endRows} order={t('profile.byPhase.order')} /></section>
        </div>
        {/* its tips are about the tactics table, the time column and the chart over time, all on this page */}
        <CoachTip area="profile" />
      </>;
    }}</ProfileFrame>
  );
}
