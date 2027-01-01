'use client';

import { useEffect, useState } from 'react';
import { playedOn } from '@/components/games/GameRow';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { outcome, tagValue } from '@/lib/games/filter';
import { nameKeys, sideOf } from '@/lib/import/map';
import { againstBot, displayName } from '@/lib/names';
import { getPgnNames } from '@/lib/settings';
import type { GameRow } from '@/lib/types';

/** Which game this is and how it ended (455): "You lost to quietrook, 21 Dec 2026." A pasted game may have been given the wrong
 *  side (the import form starts on White), so it says "you" only when your saved name is on that side. */
export default function GameLine({ game }: { game: GameRow }) {
  const t = useT();
  const fmt = useFormat();
  const pasted = game.source === 'pgn' && !againstBot(game);
  const [named, setNamed] = useState<boolean>();
  useEffect(() => {
    if (!pasted) return;
    let alive = true;
    getPgnNames().then((names) => alive && setNamed(sideOf({ White: game.white, Black: game.black }, nameKeys(names)) === game.userColor), () => alive && setNamed(false));
    return () => { alive = false; };
  }, [pasted, game]);
  if (pasted && named === undefined) return null;

  const day = playedOn(game, fmt.day), list = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(', ');
  const rival = tagValue(game.userColor === 'white' ? game.black : game.white);
  const won = game.result === '1-0' ? 'white' : game.result === '0-1' ? 'black' : game.result === '1/2-1/2' && 'even';
  const which = list(tagValue(game.white) && tagValue(game.black) && t('games.vs', { white: displayName(game.white, t), black: displayName(game.black, t) }), day);
  const text = (named || !pasted) && rival
    ? t(`review.calm.result.${outcome(game) ?? 'open'}`, { game: list(displayName(rival, t), day) })
    : [won && t(`review.calm.result.${won}`), which && `${which}.`.replace('..', '.')].filter(Boolean).join(' ');
  return text ? <p className="text-ink-soft" data-testid="calm-game">{text}</p> : null;
}
