'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { PREFS_EVENT } from '@/components/prefs/PrefsProvider';
import { Button, ButtonLink, PageHeader } from '@/components/ui';
import { sheetTitle } from '@/components/ui/Sheet';
import { moveNo } from '@/lib/puzzles/line';
import { queue } from '@/lib/analysis/queue';
import { ownMove } from '@/lib/comic/own';
import { db } from '@/lib/db';
import { getMoves } from '@/lib/games';
import { blindSpots, type Spot } from '@/lib/home/blindSpots';
import { patternGrid, weekOf, type Cell } from '@/lib/home/season';
import type { Calibration } from '@/lib/import/calibrate';
import { importChesscom, importLichess } from '@/lib/import/fetch';
import { openingName } from '@/lib/openings';
import { PROVISIONAL, gameRates } from '@/lib/rates';
import { heldBack } from '@/lib/review/self';
import { recentGames } from '@/lib/skills';
import { SESSION_KEY, WEEK_KEY, dayKey, parseSession, parseWeek, points, roundsOf, scoreOf, withDay, type DayRow } from '@/lib/session';
import { getUsernames, type Usernames } from '@/lib/settings';
import { countedOpportunities } from '@/lib/stats';
import Patterns from './Patterns';
import RecentGames, { type Recent } from './RecentGames';
import WeekChart from './WeekChart';
import { errorLine } from '@/lib/saving';

type Data = {
  today: string; games: number; analysed: number; week: DayRow[]; names: Usernames;
  spots: Spot[]; early: boolean; provisional: boolean /* a provisional pattern missed in the recent games: the profile lists it */; grid: { games: { id: string; date: number }[]; cells: Cell[][] }; recent: Recent[];
};
const MAX_FETCH = 300; // the /import form's cap: a smaller one would leave a gap the next since-import never fills
const RECENT = 5;

async function load(): Promise<Data> {
  const now = Date.now();
  const [games, analysed, names] = await Promise.all([db.games.count(), db.games.where('analysis').equals('done').count(), getUsernames()]);
  let stored: DayRow[] = [];
  try {
    stored = parseWeek(localStorage.getItem(WEEK_KEY));
    // a session under way today is in the chart too; the week's row is written only when one ends
    const saved = parseSession(localStorage.getItem(SESSION_KEY), now);
    if (saved.done.length) stored = withDay(stored, { day: dayKey(now), rounds: roundsOf(saved.done) }, 7);
  } catch { /* storage blocked: an empty week */ }
  const base = { today: dayKey(now), games, analysed, week: weekOf(now, stored), names };
  if (!analysed) return { ...base, spots: [], early: false, provisional: false, grid: { games: [], cells: [] }, recent: [] };

  const [opps, held, last] = await Promise.all([
    countedOpportunities(), heldBack(),
    db.games.orderBy('date').reverse().filter((g) => g.analysis === 'done').limit(RECENT).toArray(),
  ]);
  const { spots, early } = blindSpots(opps);
  const rates = gameRates(recentGames(opps));
  const provisional = [...PROVISIONAL].some((tag) => rates[tag].missed > 0);
  const grid = patternGrid(opps, spots.map((s) => s.tag));
  const recent = await Promise.all(last.map(async (game): Promise<Recent> => {
    const [ms, moves] = await Promise.all([db.mistakes.where('gameId').equals(game.id).toArray(), getMoves(game.id)]);
    // a game waiting for your own review gives nothing away
    const worst = held.has(game.id) ? undefined : ms.sort((a, b) => b.winDrop - a.winDrop)[0];
    const at = worst && moves.find((m) => m.ply === worst.ply);
    const spent = at && (await db.opportunities.get([game.id, at.ply]))?.spentMs;
    return {
      game, held: held.has(game.id), opening: openingName(game.pgn, moves.map((m) => m.san)),
      move: at && { ply: at.ply, san: `${moveNo(at.fen)}${at.san}`, fen: at.fen, uci: at.uci, ms: spent },
    };
  }));
  return { ...base, spots, early: early && spots.length > 0, provisional, grid: { games: grid.games, cells: grid.rows.map((r) => r.cells) }, recent };
}

/** The overview as the player's season sheet: the week's wall chart, the blind spots against the recent games and the
 *  last results, with the next thing to do in the margin. With nothing to show yet it is the blank sheet, never an
 *  empty page. */
export default function SeasonSheet() {
  const t = useT();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [calibrated, setCalibrated] = useState<Calibration>(); // the level a first fetch set from your ratings
  const refresh = useCallback(() => load().then((d) => { setData(d); setFailed(false); }, (e) => { console.error('Overview:', e); setFailed(true); }), []);
  useEffect(() => {
    // a game finishing analysis fills in the sheet (the first one turns the blank sheet into yours)
    let pending: number | undefined;
    return queue.subscribe((s) => {
      if (s.pending !== pending) { pending = s.pending; void refresh(); }
    });
  }, [refresh]);

  if (failed && !data) return (
    <div role="alert">
      <p className="text-ink-soft">{t('home.loadFailed')}</p>
      <Button className="mt-2" onClick={() => void refresh()}>{t('queue.retry')}</Button>
    </div>
  );
  if (!data) return <div aria-hidden="true" className="min-h-96" />;

  const { lichess, chesscom } = data.names;
  const fetchNew = async () => {
    setBusy(true);
    setStatus(t('import.importing'));
    const runs = await Promise.allSettled([
      lichess && importLichess({ username: lichess, max: MAX_FETCH }, setStatus, t),
      chesscom && importChesscom({ username: chesscom, max: MAX_FETCH }, setStatus, t),
    ]);
    const added = runs.reduce((n, r) => n + (r.status === 'fulfilled' && r.value ? r.value.added : 0), 0);
    const errors = runs.flatMap((r) => (r.status === 'rejected' ? [r.reason instanceof TypeError ? t('import.unreachable') : errorLine(r.reason)] : []));
    if (added) queue.start();
    const set = runs.flatMap((r) => (r.status === 'fulfilled' && r.value && r.value.calibrated ? [r.value.calibrated] : []))[0];
    if (set) { setCalibrated(set); window.dispatchEvent(new Event(PREFS_EVENT)); } // a first fetch set the level: say so
    setStatus([added ? t('today.fetched', { count: added }) : errors.length ? '' : t('import.noNew'), ...errors].filter(Boolean).join('. '));
    setBusy(false);
    void refresh();
  };

  const played = data.week.filter((r) => r.rounds.length);
  const rounds = played.flatMap((r) => r.rounds);
  const title = !data.games ? t('overview.title.empty')
    : !data.analysed ? t('overview.title.pending', { count: data.games })
      : played.length ? t('overview.title.week', { count: played.length, points: points(scoreOf(rounds)), total: rounds.length })
        : t('overview.title.none');

  // a blank sheet's first row says what fills it: importing, or the analysis already under way
  const blank = (k: 'overview.spots.blank' | 'overview.recent.blank') => (data.games ? t('overview.pending')
    : <T k={k} components={{ link: (s) => <Link href="/import" className="link">{s}</Link> }} />);

  return (<>
    {/* the one action (today's session) sits by the title, so a phone meets it before the sheets */}
    <PageHeader art={ownMove(data.recent.find((r) => r.move)?.move) ?? 'profile'} title={<span data-testid="overview-title" className={`block ${sheetTitle()}`}>{title}</span>}
      actions={data.analysed > 0 && <div data-testid="overview-next"><ButtonLink variant="primary" href="/">{t('home.session.title')}</ButtonLink></div>} />
    <div className="grid gap-x-6 gap-y-6 lg:grid-cols-12">
      {/* phones: a blank sheet puts its one action (the margin) first */}
      <div className={`min-w-0 space-y-14 lg:row-start-1 ${data.analysed ? 'lg:col-span-12' : 'lg:col-span-8 max-lg:order-last'}`}>
        <WeekChart rows={data.week} today={data.today} />
        <Patterns spots={data.spots} early={data.early} games={data.grid.games} cells={data.grid.cells}
          note={data.analysed && !data.spots.length ? t(data.provisional ? 'overview.spots.provisional' : 'today.spots.none') : undefined}
          blank={blank('overview.spots.blank')} />
        <div>
          <RecentGames recent={data.recent} blank={blank('overview.recent.blank')} actions={data.games > 0 && (
            <p className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
              <ButtonLink variant="quiet" href="/games">{t('today.allGames')}</ButtonLink>
              {lichess || chesscom
                ? <Button variant="quiet" onClick={fetchNew} disabled={busy}>{t('today.fetch')}</Button>
                : <ButtonLink variant="quiet" href="/import">{t('today.fetch')}</ButtonLink>}
            </p>
          )} />
          <p aria-live="polite" data-testid="fetch-status" className="mt-2 min-h-6 text-sm text-ink-soft">{status}</p>
          {calibrated && (
            <p data-testid="fetch-calibrated" className="text-sm text-ink-soft">
              <T k="import.calibrated" vars={{ level: t(`settings.level.${calibrated.level}`), rating: calibrated.rating }}
                components={{ link: (s) => <Link href="/settings" className="underline underline-offset-4">{s}</Link> }} />
            </p>
          )}
        </div>
      </div>

      {/* the margin, until there is an analysed game: what fills the sheet */}
      {!data.analysed && <div data-testid="overview-next" className="space-y-3 lg:col-span-4 lg:row-start-1">
        {!data.games ? <>
          <p className="max-w-[28rem]">{t('overview.empty')}</p>
          <ButtonLink variant="primary" href="/import">{t('overview.import')}</ButtonLink>
        </> : <>
          <p role="status" className="font-num text-[1.75rem] font-bold leading-none">{t('games.analysing', { done: data.analysed, total: data.games })}</p>
          <p className="max-w-[28rem] text-sm text-ink-soft">{t('overview.pending')}</p>
        </>}
      </div>}
    </div>
  </>);
}
