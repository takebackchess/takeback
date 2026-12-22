'use client';

import { movesOf } from '@/lib/games';
import { OPENING_PLIES, openingStats } from '@/lib/openings';
import { structureStats, withStructures } from '@/lib/structures';
import { useT } from '@/components/i18n/I18nProvider';
import OpeningWork from '@/components/openings/OpeningWork';
import OpeningTable from '@/components/profile/OpeningTable';
import StructureTable from '@/components/profile/StructureTable';
import ProfileFrame, { loadBase, type Base } from '@/components/profile/ProfileFrame';
import { SectionHead } from '@/components/ui';

async function load() {
  const base = await loadBase();
  const { done } = base;
  const [opening] = await Promise.all([
    movesOf(done.map((g) => g.id), OPENING_PLIES),
    withStructures(done), // kept on each game at analysis; older games are worked out once here
  ]);
  return { base, opening };
}

/** W7: a game waiting for your own review counts in the figures, but its slip is no link until you've reviewed it:
 *  listed last, so an opening's first slip comes from a reviewed game where there is one. */
const heldLast = ({ done, held }: Base) => [...done.filter((g) => !held.has(g.id)), ...done.filter((g) => held.has(g.id))];

export default function ProfileOpenings() {
  const t = useT();
  return (
    <ProfileFrame section="openings" load={load}>{({ base, opening }) => {
      const rows = openingStats(heldLast(base), opening).map((r) => (r.first && base.held.has(r.first.gameId) ? { ...r, first: undefined } : r));
      return (
      <div className="space-y-16">
        <OpeningWork rows={rows} />
        <section className="space-y-4"><SectionHead>{t('profile.openings')}</SectionHead>
          <OpeningTable rows={rows} /></section>
        <section className="space-y-4" data-testid="structures-section"><SectionHead>{t('profile.structures')}</SectionHead>
          <StructureTable rows={structureStats(base.done)} /></section>
      </div>
      );
    }}</ProfileFrame>
  );
}
