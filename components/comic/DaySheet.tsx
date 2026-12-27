'use client';

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { before } from '@/lib/comic/day';
import { newEnding, type Panel } from '@/lib/comic/story';
import { displayName } from '@/lib/names';
import type { DueItem } from '@/lib/plan/due';
import { PanelArt } from './Panel';

/** Where a position came from: the move before it, the time its own move had in the game, that move's number and the opponent. */
export type Origin = { prev?: string; ms?: number; n?: number; name?: string };
export type DayPanel = { key: string; state: 'found' | 'missed' | 'now' | 'wait'; item?: DueItem; art?: { fen: string; uci: string } };

const INK_MS = 450, INK_STEP = 170; // the end: how long a panel is inked in (app/comic.css .c-inking), and how long after the one before

/** `origin`: null while it is read. `inking`: the panel is wiped in over its own pencil sketch. */
function Cell({ p, n, origin, inking, onOpen }: { p: DayPanel; n: number; origin?: Origin | null; inking: boolean; onOpen?: () => void }) {
  const t = useT();
  const panel = useMemo((): Panel | undefined => {
    const drawn = p.art && newEnding(p.art.fen, p.art.uci);
    if (drawn) return { ...drawn, cap: undefined };
    const scene = origin !== null && p.item && before(p.item, origin?.prev);
    return scene ? { ...scene, tone: p.state === 'now' ? 'sun' : p.state === 'missed' ? 'red' : 'calm' } : undefined;
  }, [p.art, p.item, p.state, origin]);
  const sketch = useMemo((): Panel | undefined => (inking && panel ? { ...panel, tone: 'calm', say: undefined, bang: undefined } : undefined), [inking, panel]);
  const state = t(p.state === 'found' ? 'comic.day.found' : p.state === 'missed' ? 'comic.day.missed' : 'comic.day.wait');
  const open = p.state === 'now' || p.state === 'wait', name = t('comic.day.panel', { n });
  return (
    <li className="grid min-h-0 min-w-0" data-state={p.state} aria-current={p.state === 'now' ? 'step' : undefined}>
      {/* the pointer's way in only: the button beside the page says the same, and comes first for the keyboard */}
      <div className={`c-panel ${p.state === 'now' ? 'c-on' : p.state === 'wait' ? 'c-pencil' : ''} ${inking ? 'c-inking' : ''} ${onOpen ? 'cursor-pointer' : ''}`}
        style={inking ? { '--w': `${n * INK_STEP}ms` } as CSSProperties : undefined} onClick={onOpen}>
        <span className="sr-only">{name}: {state}. </span>
        {sketch && <div aria-hidden="true" className="c-pencil contents"><PanelArt p={sketch} cap={name} /></div>}
        {panel && <div aria-hidden={open || undefined} className="contents"><PanelArt p={panel} cap={open ? name : p.state === 'missed' ? t('home.session.verdict.missed') : undefined} /></div>}
      </div>
    </li>
  );
}

/** The next position, large, beside the page it belongs to (wide windows: on a phone its panel follows the box anyway). */
function Next({ p, n, origin, onOpen }: { p: DayPanel; n: number; origin?: Origin | null; onOpen?: () => void }) {
  const t = useT();
  const panel = useMemo((): Panel | undefined => {
    const scene = origin !== null && p.item && before(p.item, origin?.prev, true);
    return scene ? { ...scene, tone: 'sun' } : undefined;
  }, [p.item, origin]);
  return (
    <div data-testid="day-next" className="c-panel c-next cursor-pointer" onClick={onOpen}>
      {panel && <PanelArt p={panel} cap={origin?.name ? t('comic.day.versus', { name: displayName(origin.name, t), n: origin.n! }) : t('comic.day.panel', { n })} />}
    </div>
  );
}

/** The day's page: a panel a position. Solved ones are drawn, missed ones red, the next one yellow, the rest in pencil.
 *  `ink`: the last one was finished just now, so the page is inked in, panel after panel. */
export default function DaySheet({ panels, origins, ink, onOpen, children }: { panels: DayPanel[]; origins?: Record<string, Origin>; ink?: boolean; onOpen?: () => void; children: ReactNode }) {
  const t = useT();
  const { animation } = usePrefs();
  const [inking, setInking] = useState(!!ink && animation);
  // any key or press finishes it. Captured: the key that brought this page up is still on its way through the document
  useEffect(() => {
    if (!inking) return;
    const stop = () => setInking(false);
    const timer = setTimeout(stop, panels.length * INK_STEP + INK_MS);
    window.addEventListener('keydown', stop, true);
    window.addEventListener('pointerdown', stop, true);
    return () => { clearTimeout(timer); window.removeEventListener('keydown', stop, true); window.removeEventListener('pointerdown', stop, true); };
  }, [inking, panels.length]);
  const cols = panels.length > 6 ? 4 : panels.length > 4 ? 3 : panels.length === 4 ? 2 : panels.length;
  const originOf = (p: DayPanel) => (origins ? origins[p.key] : null), now = panels.findIndex((p) => p.state === 'now');
  return (
    <div className="c-day">
      <ol data-testid="day-sheet" data-inking={inking || undefined} aria-label={t('home.session.title')} className="c-box c-sheet" data-cols={cols} style={{ '--cols': cols, '--rows': Math.ceil(panels.length / cols) } as CSSProperties}>
        {panels.map((p, i) => <Cell key={p.key} p={p} n={i + 1} origin={originOf(p)} inking={inking} onOpen={p.state === 'now' ? onOpen : undefined} />)}
      </ol>
      <div className="c-box c-play c-side">
        {now >= 0 && <Next p={panels[now]} n={now + 1} origin={originOf(panels[now])} onOpen={onOpen} />}
        {children}
      </div>
    </div>
  );
}
