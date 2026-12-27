'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { hideSaveFailure, saveFailure, subscribeSaves } from '@/lib/saving';
import { Button } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';

// The move box is off after a wrong answer, until the move is taken back: then it needs no room.
const BUTTONS = '.solution-steps button, .c-over button, form :is(input, button):enabled, [data-keep] :is(button, textarea)', PRESSED = `${BUTTONS}, cg-board`, GIVE_UP = '[data-testid="give-up"]'; // on one line with "Focus"
// Everything to press or write in, but not each move of a game's list (328).
const KEYS = ':is(button, input, textarea):enabled:not([data-testid="move"], [data-testid="var-move"]), cg-board';
const onScreen = (what: string) => [...document.querySelectorAll(`#main :is(${what}), .site-nav`)].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.bottom > 0 && r.top < innerHeight);

const UPRIGHT = 'not ((min-width: 64rem) or ((min-width: 35rem) and (max-height: 30rem) and (orientation: landscape)))'; // globals.css: `stack`

/** Upright no one place is always free: its own at the foot when it is (322), else the lowest one that covers no button and no board, and if
 *  there is none, one that spares at least the solution's arrows, the way on, the move box (320) and the board; halfway down the page a piece
 *  of the board may have to give way to the buttons. */
function place(note: HTMLElement, scrolled = false) {
  if (!matchMedia(UPRIGHT).matches) { note.style.bottom = ''; return; }
  // While scrolling it stands still until something you press comes under it: "Next puzzle" sticks at the foot only later (321).
  const now = note.getBoundingClientRect();
  if (scrolled && onScreen(KEYS).every((r) => r.top >= now.bottom + 1 || r.bottom <= now.top + 1)) return;
  note.style.bottom = '';
  const gap = 2, height = note.offsetHeight, own = note.getBoundingClientRect().bottom; // 2: a small phone has 52 px between the question and the move box, the note is 50
  const all = ':is(button, input, textarea):enabled, a, cg-board', said = '[data-testid="puzzle-status"]'; // the question, or the verdict: before "Focus" and the options
  for (const what of [`${all}, ${said}`, `${KEYS}, ${said}`, `${PRESSED}, ${GIVE_UP}, ${said}`, all, KEYS, PRESSED, BUTTONS]) {
    const taken = onScreen(what);
    const foot = [own, ...[innerHeight - gap, ...taken.map((r) => r.top - gap)].sort((a, b) => b - a)]
      .find((y) => y <= innerHeight - gap && y >= height && taken.every((r) => r.top >= y || r.bottom <= y - height + 1)); // 1: rounding
    if (foot !== undefined) { note.style.bottom = `${innerHeight - foot}px`; return; }
  }
}

/** Results are not being stored (lib/saving.ts). In the layout, so it is on the screen wherever you are on the page and stays
 *  with the next puzzle. At the foot, off the board: on a phone above the next step where that sticks there (--foot, set by
 *  ResultBlock), beside a board in the corner. A phone on its side has the move box and the next step there, so it hangs
 *  under the top bar and stays at the top of the words as they scroll (308); there and with very large text (309) it is one short
 *  line, and only a screen reader gets it all. */
export default function SaveFailed() {
  const t = useT();
  const failed = useSyncExternalStore(subscribeSaves, saveFailure, () => null);
  const box = useRef<HTMLDivElement>(null);
  const n = failed?.n;
  useEffect(() => {
    const note = box.current, main = document.getElementById('main');
    if (!note || !main) return;
    const seen = new ResizeObserver(() => requestAnimationFrame(() => place(note))); // the answer, the solution, the next puzzle: each changes the page's height
    seen.observe(main);
    let frame = 0;
    const scrolled = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => place(note, true)); };
    addEventListener('scroll', scrolled, { passive: true });
    return () => { seen.disconnect(); removeEventListener('scroll', scrolled); cancelAnimationFrame(frame); };
  }, [n]);
  if (!failed) return null;
  return (
    <div className="save-failed z-40 sideways:sticky sideways:top-1 sideways:h-0">
    {/* the key: a screen reader hears each failure, not only the first */}
    <div key={failed.n} ref={box} role="alert" className="box fixed inset-x-2 bottom-2 z-40 flex items-center gap-4 bg-surface p-3 ps-4 stack:bottom-[var(--foot,0.5rem)] stack:py-2 stack:text-sm side:start-auto side:max-w-[min(26rem,45vw)] sideways:absolute sideways:bottom-auto sideways:top-1 brief:gap-1.5 brief:px-1.5 brief:py-0 brief:text-[min(0.875rem,7.2vw)] brief:leading-tight">
      <p className="min-w-0 flex-1 break-words brief:sr-only"><span className="font-bold text-danger">{t('puzzles.saveFailed', { error: failed.error })}</span> {t('puzzles.saveFailed.until')}</p>
      <p aria-hidden="true" className="hidden min-w-0 flex-1 font-bold text-danger brief:block">{t(failed.full ? 'puzzles.saveFailed.full' : 'puzzles.saveFailed.short')}</p>
      <Button variant="quiet" className="shrink-0 text-sm brief:text-[min(0.875rem,7.2vw)]" onClick={() => { hideSaveFailure(); document.getElementById('main')?.focus({ preventScroll: true }); }}>{t('guide.gotIt')}</Button>
    </div>
    </div>
  );
}
