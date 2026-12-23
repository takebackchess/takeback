'use client';

import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import type { Scene } from '@/lib/comic/scene';
import { newEnding, type Panel } from '@/lib/comic/story';
import type { DueItem } from '@/lib/plan/due';
import { toSessionStart } from '@/lib/puzzles/session';
import { PanelArt } from './Panel';

/** Where a position came from: the move before it, and the time its own move had in the game. */
export type Origin = { prev?: string; ms?: number };
export type DayPanel = { key: string; state: 'found' | 'missed' | 'now' | 'wait'; item?: DueItem; art?: { fen: string; uci: string } };

/** A position before it is played, seen from the last move played there (your own king where there is none): never from
 *  the piece that has to move, which would give it away. */
function before(item: DueItem, prev?: string): Omit<Scene, 'tone'> | undefined {
  const p = item.kind === 'missed' ? toSessionStart(item.missed.puzzle) : undefined;
  const fen = p?.fen ?? (item.kind === 'cards' ? item.mistake.fen : item.kind === 'critical' ? item.critical.fen : item.kind === 'lines' ? item.line.fen : undefined);
  if (!fen) return undefined;
  const me = fen.split(' ')[1] as 'w' | 'b', rows = fen.split(' ')[0].split('/').map((r) => r.replace(/\d/g, (n) => ' '.repeat(+n)));
  const y = rows.findIndex((r) => r.includes(me === 'w' ? 'K' : 'k'));
  const king = `${'abcdefgh'[rows[y].indexOf(me === 'w' ? 'K' : 'k')]}${8 - y}`;
  return { fen, me, on: (p?.opening ?? prev)?.slice(2, 4) ?? king, span: 3.4, tilt: 4 };
}

function Cell({ p, n, origin, onOpen }: { p: DayPanel; n: number; origin?: Origin; onOpen?: () => void }) {
  const t = useT();
  const panel = useMemo((): Panel | undefined => {
    const drawn = p.art && newEnding(p.art.fen, p.art.uci);
    if (drawn) return { ...drawn, cap: undefined };
    const scene = p.item && before(p.item, origin?.prev);
    return scene && { ...scene, tone: p.state === 'now' ? 'sun' : p.state === 'missed' ? 'red' : 'calm' };
  }, [p.art, p.item, p.state, origin?.prev]);
  const state = t(p.state === 'found' ? 'comic.day.found' : p.state === 'missed' ? 'comic.day.missed' : 'comic.day.wait');
  const art = panel && <PanelArt p={panel} cap={p.state === 'now' ? t('comic.day.panel', { n }) : p.state === 'missed' ? t('home.session.verdict.missed') : undefined} />;
  return (
    <li className="grid min-h-0 min-w-0" data-state={p.state} aria-current={p.state === 'now' ? 'step' : undefined}>
      {/* the pointer's way in only: the button beside the page says the same, and comes first for the keyboard */}
      <div className={`c-panel ${p.state === 'now' ? 'c-on' : p.state === 'wait' ? 'c-pencil' : ''} ${onOpen ? 'cursor-pointer' : ''}`} onClick={onOpen}>
        <span className="sr-only">{t('comic.day.panel', { n })}: {state}. </span>
        {art}
      </div>
    </li>
  );
}

/** The day's page: a panel a position. Solved ones are drawn, missed ones red, the next one yellow, the rest in pencil. */
export default function DaySheet({ panels, origins, onOpen, children }: { panels: DayPanel[]; origins: Record<string, Origin>; onOpen?: () => void; children: ReactNode }) {
  const t = useT();
  const cols = panels.length > 6 ? 4 : panels.length > 4 ? 3 : panels.length === 4 ? 2 : panels.length;
  return (
    <div className="c-day">
      <ol data-testid="day-sheet" aria-label={t('home.session.title')} className="c-box c-sheet" data-cols={cols} style={{ '--cols': cols } as CSSProperties}>
        {panels.map((p, i) => <Cell key={p.key} p={p} n={i + 1} origin={origins[p.key]} onOpen={p.state === 'now' ? onOpen : undefined} />)}
      </ol>
      <div className="c-box c-play c-side">{children}</div>
    </div>
  );
}
