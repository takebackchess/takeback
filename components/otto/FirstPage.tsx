'use client';

import type { ReactNode } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import MiniBoard from '@/components/openings/MiniBoard';
import type { MsgKey } from '@/lib/i18n/t';
import { EXAMPLE, replay, type First } from '@/lib/otto/first';
import { GAME, moved, piecesOf, type Place } from '@/lib/otto/play';
import { WEEK } from '@/lib/otto/story';
import { tryMove } from '@/lib/puzzles/line';
import { Cut } from './Cut';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
/** What the last panel shows before there is a mistake to put in it. */
const LATER = [{ id: 1, k: 'wP', sq: 'd4' }, { id: 2, k: 'wK', sq: 'f3' }, { id: 3, k: 'bP', sq: 'e5' }, { id: 4, k: 'bK', sq: 'c7' }];
const CAPS = ['otto.two.cap', 'otto.game.cap', 'otto.own.cap'] as const;

/** How a panel of the first page ended, as a picture: `first` holds the game and the mistake. */
export function Ended({ place: [d, i], first, tone }: { place: Place; first?: First; tone?: 'sun' | 'calm' }) {
  if (i < GAME) return <Cut at={WEEK[d][i].at} pieces={moved(piecesOf(WEEK[d][i]), WEEK[d][i].best)} tone={tone} />;
  if (i === GAME) return <MiniBoard fen={replay(first?.moves ?? [])?.fen() ?? START} className="w-full" />;
  const own = first?.own ?? EXAMPLE, c = replay([]);
  c?.load(own.fen);
  if (c) tryMove(c, own.good[0]);
  return <MiniBoard fen={c?.fen() ?? own.fen} className="w-full" />;
}

/** The first page: three frames in a row, played from left to right. On narrow screens only the one being played is shown. */
export default function FirstPage({ at, first, skip, strip, children }: { at: number; first?: First; skip: ReactNode; strip: ReactNode; children: ReactNode }) {
  const t = useT();
  const now = Math.max(0, at - 1); // both tactics are in the first frame
  const text: MsgKey[] = ['otto.1.2.learn', now > 1 ? 'otto.game.done' : 'otto.game.ask', 'otto.own.back'];
  return (
    <div className="o-first">
      <div className="o-title">
        <div><h1>{t('otto.first.h')}</h1>{at < 2 && <p>{t('otto.lead')}</p>}</div>
        {skip}
      </div>
      {strip}
      <ol className="o-frames">
        {CAPS.map((cap, f) => (
          <li key={cap} className="c-box o-frame" data-s={f === now ? 'now' : f < now ? 'done' : 'wait'} aria-current={f === now ? 'step' : undefined}>
            {f === now ? children : <>
              <div className="o-panel">
                <p className="o-cap">{t(cap)}</p>
                {f < now ? <Ended place={[0, f ? GAME : 1]} first={first} /> : f === 1 ? <MiniBoard fen={START} className="w-full" /> : <Cut at="c3" pieces={LATER} tone="calm" />}
              </div>
              <div className="o-words"><p>{t(text[f])}</p></div>
            </>}
          </li>
        ))}
      </ol>
    </div>
  );
}
