'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import type { GuideId } from '@/lib/openings/guides';
import { useOpeningNames } from './names';
import { parseGame, PLAY_KEY, stateOf, type OpeningGame } from '@/lib/play/openingGame';

/** The unfinished game against a bot, if there is one. */
export default function KeptGame({ names }: { names: Record<GuideId, string> }) {
  const t = useT();
  const named = useOpeningNames();
  const [game, setGame] = useState<OpeningGame | null>(null);
  useEffect(() => {
    let g: OpeningGame | null = null;
    try { g = parseGame(localStorage.getItem(PLAY_KEY)); } catch { /* storage blocked: none kept */ }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- what this browser kept, read once the page is up (and on a return to it)
    setGame(g && stateOf(g).status === 'playing' ? g : null);
  }, []);
  return game && (
    <p data-testid="openings-kept">{t('openings.play.kept', { name: game.guide ? names[game.guide] : game.own ? named(game.own) : t('openings.play.none') })} <Link href="/openings/play" className="link">{t('openings.play.continue')}</Link></p>
  );
}
