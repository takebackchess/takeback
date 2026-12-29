'use client';

import { db } from '@/lib/db';
import { gameRates, judgement, perTen } from '@/lib/rates';
import { firstImport, ledger, overallRating } from '@/lib/mastery';
import { playedLike } from '@/lib/performance';
import { MIN_CHANCES, plainTrend, rankedLeaks, recentGames } from '@/lib/skills';
import { loadTrainingForm } from '@/lib/skillRecord';
import { noPattern, TAGS, type Tag } from '@/lib/analysis/tags';
import { spotGames, tagGames, verbOf } from '@/lib/spots';
import { gamesIn, isSeason, SEASON_GAMES } from '@/lib/plan/season';
import { drillWork, loadStarts } from '@/lib/plan/starts';
import { statSpeed } from '@/lib/settings';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { ROW_FIGURE } from '@/components/ui/Sheet';
import PatternSheet, { PatternFoot, type PatternRow } from '@/components/profile/PatternSheet';
import SeasonPanel from '@/components/plan/SeasonPanel';
import ShareProfile from '@/components/share/ShareProfile';
import ProfileFrame, { loadBase, loadOpps, newestMistake, verdictOpps } from '@/components/profile/ProfileFrame';

const TOP = 5; // the leaks shown at once; the rest wait behind a fold

async function load() {
  const base = await loadBase();
  // `opps` under the speed filter, for the figures; `all`, every counted speed, for the verdicts and the leaks (W8)
  const [opps, all, attempts, planned, cards, season, history, games] = await Promise.all([loadOpps(base), base.only ? verdictOpps() : undefined,
    db.puzzleAttempts.toArray(), loadStarts(), drillWork(), db.settings.get('season'), db.settings.get('seasonHistory'), db.games.toArray()]);
  // read only: lib/plan/season.ts loadSeasons, which closes seasons, is the season panel's to call
  const seasons = isSeason(season?.value) || (Array.isArray(history?.value) && history.value.length > 0);
  return { base, own: await newestMistake(base, all ?? opps, rankedLeaks(all ?? opps)[0]), opps, all: all ?? opps, attempts, planned, cards, seasons, played: playedLike(games.filter((g) => base.speeds.some((s) => s === statSpeed(g.speed)))) /* results need no analysis */, form: await loadTrainingForm(attempts), now: Date.now() /* for the ledger's pace, read here, not in render */ };
}

const title = ({ base, all }: Awaited<ReturnType<typeof load>>, t: ReturnType<typeof useT>) => {
  const top = rankedLeaks(all)[0];
  // only half the games rank (lib/rates.ts), so a pattern needs about twice MIN_CHANCES of them
  if (!top) return t(base.done.length < 2 * MIN_CHANCES ? 'profile.title.none' : 'profile.title.clear', { count: base.done.length, need: 2 * MIN_CHANCES });
  const r = gameRates(all)[top];
  return t('profile.title.leak', { tag: t(`tag.${top}`), verb: t(`profile.verb.${verbOf(top)}`), missed: r.missed, count: r.available });
};

export default function ProfileOverview() {
  const t = useT();
  const fmt = useFormat();
  return (
    <ProfileFrame section="overview" load={load} title={(d) => title(d, t)} art={(d) => d.own}>{({ base, opps, all, attempts, planned, cards, seasons, played, form, now }) => {
      // ruling 8: a miss rate needs a chance in MIN_CHANCES games; a pattern you never missed is no leak. W10: one
      // ranking for the sheet's leaks, the top leak, what to train and the plan's targets (lib/puzzles/targets.ts): misses
      // per 10 of the last games of the selection half (lib/skills.ts rankedLeaks), so the baseline that judges it stays clean
      const last = recentGames(all), selRates = gameRates(last), selGames = last.length;
      const per = (tag: Tag) => fmt.number(perTen(selRates[tag], selGames), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      const ranked = rankedLeaks(all);
      const overall = overallRating(attempts);
      const rows = ledger(attempts, all, overall, firstImport(base.analysed), planned, cards, now);
      const trained = new Map(rows.map((r) => [r.tag, r]));
      // the figures under the speed filter: the leaks, then the others you train (a fixed one is no leak any more, and its verdict must show), then behind the fold the rest you missed, by the games missed in
      const rates = gameRates(opps);
      const mine = rows.map((r) => r.tag);
      const main = ranked.slice(0, TOP) /* a trained pattern is no blind spot by itself: it goes under training */;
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
      const counted = gamesIn(all);
      return (
        <div className="space-y-14">
          <PatternSheet rows={main.map(row)} training={training.map(row)} rest={rest.map(row)} overall={overall}
            plain={{ list: spotGames(shown, () => true, (o) => o.bad && noPattern(o.missed)), games, errors, trend, at }}
            foot={<PatternFoot trained={rows.some((r) => r.work > 0)} leak={ranked.length > 0} measured={rows.length} fixed={rows.filter((r) => r.judgement === 'fixed').length} />} />
          {played && (
            <section aria-labelledby="played-h" data-testid="played-like">
              <h2 id="played-h" className="font-display text-section font-bold"><T k="profile.played.title" vars={{ like: String(played.like) }} components={{ n: (s) => <span className="whitespace-nowrap">{s}</span> }} /></h2>
              <p className="mt-2"><T k="profile.played.line" vars={{ games: played.games, site: played.source === 'lichess' ? 'Lichess' : 'Chess.com', speed: t(`settings.speed.${played.speed}`), own: String(played.own) }} components={{ n: (s) => <span className={ROW_FIGURE}>{s}</span> }} /></p>
              {played.before.length > 0 && <p className="mt-1"><T k="profile.played.before" vars={{ list: played.before.slice(0, 5).join(', ') }} components={{ n: (s) => <span className={ROW_FIGURE}>{s}</span> }} /></p>}
              <p className="mt-1 text-ink-soft">{t('profile.played.how')}</p>
            </section>
          )}
          {/* V24: the training season lives here; until one can start, how many games it still needs */}
          {counted < SEASON_GAMES && !seasons ? (
            <section aria-labelledby="season-h">
              <h2 id="season-h" className="font-display text-section font-bold">{t('profile.season.title')}</h2>
              <p className="mt-2"><T k="profile.season.more" vars={{ count: SEASON_GAMES - counted }} components={{ n: (s) => <span className={ROW_FIGURE}>{s}</span> }} /></p>
            </section>
          ) : (
            // the panel is the plan's: here it sits on the page, not in a box
            <div className="empty:hidden [&>section]:mt-0"><SeasonPanel /></div>
          )}
          <ShareProfile games={base.counted} opps={all} ledger={rows} attempts={attempts} />
        </div>
      );
    }}</ProfileFrame>
  );
}
