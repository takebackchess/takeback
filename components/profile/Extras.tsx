'use client';

import { useEffect, useState } from 'react';
import { db } from '@/lib/db';
import { playedLike } from '@/lib/performance';
import { gamesIn, isSeason, SEASON_GAMES } from '@/lib/plan/season';
import { statSpeed } from '@/lib/settings';
import { useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { ROW_FIGURE } from '@/components/ui/Sheet';
import SeasonPanel from '@/components/plan/SeasonPanel';
import ShareProfile from '@/components/share/ShareProfile';
import { loadBase, loadLedger, verdictOpps } from '@/components/profile/ProfileFrame';

async function load() {
  const [base, all] = await Promise.all([loadBase('all'), verdictOpps()]);
  const [season, history, games, { attempts, rows }] = await Promise.all([db.settings.get('season'), db.settings.get('seasonHistory'), db.games.toArray(), loadLedger(base, all)]);
  // read only: lib/plan/season.ts loadSeasons, which closes seasons, is the season panel's to call
  const seasons = isSeason(season?.value) || (Array.isArray(history?.value) && history.value.length > 0);
  return { base, all, attempts, rows, seasons, played: playedLike(games.filter((g) => base.speeds.some((s) => s === statSpeed(g.speed)))) };
}

/** What closes the week's page, at every counted speed: how strong you played, the training season, the profile to share. */
export default function Extras() {
  const t = useT();
  const [data, setData] = useState<Awaited<ReturnType<typeof load>> | null>(null);
  useEffect(() => { let alive = true; load().then((d) => { if (alive) setData(d); }).catch(() => {}); return () => { alive = false; }; }, []);
  // a link to one of these sections came before it was there
  useEffect(() => { if (data && ['#season-h', '#share-h'].includes(location.hash)) document.getElementById(location.hash.slice(1))?.scrollIntoView(); }, [data]);
  if (!data?.base.analysed.length) return null;
  const { base, all, attempts, rows, seasons, played } = data, counted = gamesIn(all);
  return (
    <div className="mt-16 space-y-14">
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
}
