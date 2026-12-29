import { useLayoutEffect, useSyncExternalStore } from 'react';

// Focus mode: only the board, its status and the move box on screen (globals.css [data-solo][data-live-board]). Kept on <html>, so it
// outlives the next puzzle; components/Nav.tsx ends it when the page changes. The browser's own full screen goes with it.
const root = () => document.documentElement;
const subs = new Set<() => void>();
export const soloOn = () => 'solo' in root().dataset;

const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setSolo(false); };
// `full`: the browser has granted full screen to this turn of focus, so losing it means you left it. The change event of
// an earlier turn's exit can come late, when focus is already on again: `full` is still false then, and it is passed over.
let full = false;
let leaving: Promise<void> | undefined;
const onFull = () => { if (full && !document.fullscreenElement) setSolo(false); };
const leave = () => { const p = leaving = document.exitFullscreen().catch(() => {}).then(() => { if (leaving === p) leaving = undefined; }); };
// refused, or a phone without it: the page still clears; granted after focus already ended: leave it again
const ask = () => {
  if (!soloOn()) return;
  root().requestFullscreen?.().then(() => { if (soloOn()) full = true; else leave(); }).catch(() => {});
};

export function setSolo(on: boolean) {
  if (on === soloOn()) return;
  if (on) {
    root().dataset.solo = '';
    document.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFull);
    if (leaving) void leaving.then(ask); // asked while the exit is under way, it would be granted and then taken back
    else ask();
  } else {
    delete root().dataset.solo;
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', onFull);
    full = false;
    if (document.fullscreenElement && !leaving) leave();
  }
  subs.forEach((f) => f());
}

// Boards on the page you see. Next keeps left pages mounted but hidden, so a look into the document would find theirs too;
// hiding a page runs its effects' cleanups, so this count doesn't.
let boards = 0;
/** Put inside every board that focus mode may stand on, or its placeholder. With none left the whole page shows at once
 *  (the attribute goes); focus and the full screen end a moment later, unless the next board has come by then. */
export function LiveBoard() {
  useLayoutEffect(() => {
    boards++;
    root().dataset.liveBoard = '';
    subs.forEach((f) => f());
    return () => {
      if (--boards) return;
      delete root().dataset.liveBoard;
      subs.forEach((f) => f());
      setTimeout(() => { if (!boards) setSolo(false); }, 1500);
    };
  }, []);
  return null;
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useSolo = () => useSyncExternalStore(subscribe, soloOn, () => false);
/** Is a puzzle board up on this page? */
export const useLiveBoard = () => useSyncExternalStore(subscribe, () => boards > 0, () => false);
