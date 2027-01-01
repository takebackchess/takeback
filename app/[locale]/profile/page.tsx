'use client';

import { MIN_CHANCES } from '@/lib/skills';
import { shortList } from '@/lib/shortList';
import { tagGames } from '@/lib/spots';
import { useT } from '@/components/i18n/I18nProvider';
import ProfileFrame, { loadBase, loadLedger, verdictOpps } from '@/components/profile/ProfileFrame';
import ShortList, { LookCloser, shortTitle } from '@/components/profile/ShortList';

/** Every counted speed: the speed filter belongs to the other sections. */
async function load() {
  const base = await loadBase('all'), all = await verdictOpps();
  const ledger = new Map((await loadLedger(base, all)).rows.map((r) => [r.tag, r]));
  // W7: a game waiting for your own review gives no verdict away, so it is no square
  const shown = all.filter((o) => !base.held.has(o.gameId));
  return { base, rows: shortList(all).map((r) => ({ ...r, row: { tag: r.tag, rate: r.rate, games: tagGames(shown, r.tag), ledger: ledger.get(r.tag) } })) };
}

function title({ base, rows }: Awaited<ReturnType<typeof load>>, t: ReturnType<typeof useT>) {
  if (rows[0]) return shortTitle(rows[0], t);
  // until a situation has come up in MIN_CHANCES games, no pattern can be a blind spot: the title counts the games and says about how many it takes
  return t(base.done.length < 2 * MIN_CHANCES ? 'profile.title.none' : 'profile.title.clear', { count: base.done.length, need: 2 * MIN_CHANCES });
}

/** What goes wrong most often, and one thing to do about it; the figures behind it are on the pages "Look closer" leads to. */
export default function ProfileOverview() {
  const t = useT();
  return (
    <ProfileFrame section="overview" load={load} title={(d) => title(d, t)}>{({ rows }) => <><ShortList rows={rows} /><LookCloser /></>}</ProfileFrame>
  );
}
