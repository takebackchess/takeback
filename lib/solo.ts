import { useLayoutEffect, useSyncExternalStore } from 'react';

// While a position is being solved, only the board, the sentence that says what to do and the way out stand on the page
// (globals.css, [data-solo]). "Show everything" brings the rest back, and is remembered on this device.
export const SHOW_ALL = 'blindspot:show-all';
/** Set once someone has asked for the box to type a move in: from then on it is there. */
export const TYPE_MOVES = 'blindspot:type-moves';
const root = () => document.documentElement;
const subs = new Set<() => void>();
let boards = 0;
const kept = (key: string) => { try { return localStorage.getItem(key) !== null; } catch { return false; } };
let typing = false;
// Escape is the Stop button: whichever one is on the page
const onKey = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !soloOn() || document.querySelector('dialog[open], [role="dialog"]')) return; // it closes that first
  if ((e.target as HTMLInputElement | null)?.value) return; // and never throws away what is being typed
  [...document.querySelectorAll<HTMLElement>('[data-stop]')].find((b) => b.offsetParent)?.click();
};

export const soloOn = () => 'solo' in root().dataset;
/** Turns it on or off for the board on the page, without touching what is remembered. */
function show(on: boolean) {
  if (on === soloOn()) return;
  if (on) { root().dataset.solo = ''; document.addEventListener('keydown', onKey); } else { delete root().dataset.solo; document.removeEventListener('keydown', onKey); }
}
/** The person's own choice: only the board, or everything. */
export function setSolo(on: boolean) {
  try { if (on) localStorage.removeItem(SHOW_ALL); else localStorage.setItem(SHOW_ALL, '1'); } catch { /* storage blocked: it holds for this board */ }
  show(on && boards > 0);
  subs.forEach((f) => f());
}

/** Mounted with every board that is being solved: while one is, the page around it is away. */
export function LiveBoard() {
  useLayoutEffect(() => {
    if (!boards++) { root().dataset.liveBoard = ''; show(!kept(SHOW_ALL)); subs.forEach((f) => f()); }
    return () => {
      if (--boards) return;
      delete root().dataset.liveBoard;
      show(false);
      subs.forEach((f) => f());
    };
  }, []);
  return null;
}

/** The box to type a move in is wanted, here and from now on. */
export function typeMoves() {
  typing = true;
  try { localStorage.setItem(TYPE_MOVES, '1'); } catch { /* storage blocked: it stays until the page is closed */ }
  subs.forEach((f) => f());
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useSolo = () => useSyncExternalStore(subscribe, soloOn, () => false);
export const useTypeMoves = () => useSyncExternalStore(subscribe, () => typing || kept(TYPE_MOVES), () => false);
export const useLiveBoard = () => useSyncExternalStore(subscribe, () => boards > 0, () => false);

/** Set once someone has asked for all of a game review: the list of moves, the graph, the engine. */
export const REVIEW_ALL = 'blindspot:review-all';
let reviewAll: boolean | undefined; // this visit's choice, for when storage is blocked
export function setReviewAll(on: boolean) {
  reviewAll = on;
  try { if (on) localStorage.setItem(REVIEW_ALL, '1'); else localStorage.removeItem(REVIEW_ALL); } catch { /* storage blocked: it holds until the page is closed */ }
  subs.forEach((f) => f());
}
export const useReviewAll = () => useSyncExternalStore(subscribe, () => reviewAll ?? kept(REVIEW_ALL), () => false);
/** Mounted with the calm review: the menu and the footer are away (globals.css, [data-calm]). */
export function CalmReview() {
  useLayoutEffect(() => { root().dataset.calm = ''; return () => { delete root().dataset.calm; }; }, []);
  return null;
}
