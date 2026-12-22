'use client';

import { useT } from '@/components/i18n/I18nProvider';
import type { GuideId } from '@/lib/openings/guides';
import { useOwnGames } from './parts';

/** " · 7 games of yours", once the player's games are read and there are some. */
export default function OwnCount({ id }: { id: GuideId }) {
  const t = useT();
  const n = useOwnGames()[id]?.reduce((a, x) => a + x.count, 0);
  return n ? <span>· {t('openings.yours', { count: n })}</span> : null;
}
