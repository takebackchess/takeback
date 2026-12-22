'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { getFlag, getLevel, getStatSpeeds, levelChosen, setFlag as storeFlag, setLevel as storeLevel, type Flag, type Level } from '@/lib/settings';

/** Dispatched on window after a pref is stored, so other provider instances (or a restore) resync. */
export const PREFS_EVENT = 'blindspot:prefs';
/** Dispatched on window when a re-tag for a new level added or took away review cards; detail: lib/analysis/retag Retag. */
export const RETAG_EVENT = 'blindspot:retagged';

type Values = { level: Level; chosen: boolean /* the level was picked, or set from imported games */; tips: boolean; jokes: boolean; otto: boolean; sound: boolean; animation: boolean; selfReview: boolean; moveOn: boolean; loaded: boolean };
type Prefs = Values & { setLevel(l: Level, guessed?: boolean): Promise<void>; setFlag(k: Flag, v: boolean): Promise<void> };

// Until IndexedDB answers, every consumer renders these, so the first paint matches the server's.
const DEFAULTS: Values = { level: 'club', chosen: false, tips: true, jokes: true, otto: true, sound: true, animation: true, selfReview: false, moveOn: false, loaded: false };
const Ctx = createContext<Prefs>({ ...DEFAULTS, setLevel: async () => {}, setFlag: async () => {} });

// Mounted once in app/[locale]/layout.tsx: hidden (Activity) routes read the same context, so a change shows everywhere.
export function PrefsProvider({ children }: { children: ReactNode }) {
  const [values, setValues] = useState(DEFAULTS);
  // Bumped by every change made here: a load that started before it would bring back the old value, so it's dropped.
  const changes = useRef(0);

  useEffect(() => {
    let alive = true;
    const load = () => {
      const at = changes.current;
      return Promise.all([getLevel(), levelChosen(), getFlag('tips'), getFlag('jokes'), getFlag('otto'), getFlag('sound'), getFlag('animation'), getFlag('selfReview'), getFlag('moveOn')]).then(
        ([level, chosen, tips, jokes, otto, sound, animation, selfReview, moveOn]) => { if (alive && at === changes.current) setValues({ level, chosen, tips, jokes, otto, sound, animation, selfReview, moveOn, loaded: true }); },
        () => { if (alive) setValues((v) => ({ ...v, loaded: true })); }, // no IndexedDB: keep the defaults
      );
    };
    void load();
    // the counted speeds are settled on the first page load, before any import: a fresh database starts without
    // correspondence, one with games keeps it (lib/settings.ts getStatSpeeds)
    void getStatSpeeds().catch(() => {});
    window.addEventListener(PREFS_EVENT, load);
    return () => { alive = false; window.removeEventListener(PREFS_EVENT, load); };
  }, []);

  const setLevel = useCallback(async (level: Level, guessed = false) => {
    changes.current++;
    setValues((v) => ({ ...v, level, chosen: !guessed }));
    await storeLevel(level, guessed);
    window.dispatchEvent(new Event(PREFS_EVENT));
  }, []);
  const setFlag = useCallback(async (k: Flag, on: boolean) => {
    changes.current++;
    setValues((v) => ({ ...v, [k]: on }));
    await storeFlag(k, on);
    window.dispatchEvent(new Event(PREFS_EVENT));
  }, []);

  // games analysed at another level are re-tagged to this one's error definition, from their stored analysis
  const { loaded, level } = values;
  useEffect(() => {
    if (loaded) void import('@/lib/analysis/retag').then((m) => m.retagGames(level))
      .then((r) => {
        if (r.added || r.removed) window.dispatchEvent(new CustomEvent(RETAG_EVENT, { detail: r }));
        if (r.games) void import('@/lib/analysis/queue').then((q) => q.queue.start()); // games re-tagged to inaccuracies wait for the deep pass
      })
      .catch(() => { /* retried on the next load */ });
  }, [loaded, level]);

  const value = useMemo(() => ({ ...values, setLevel, setFlag }), [values, setLevel, setFlag]);
  return <Ctx value={value}>{children}</Ctx>;
}

const noop = () => () => {};
/** The prefs. While the calling component hydrates (false only then), the defaults the server rendered with: a part
 *  behind a Suspense boundary can hydrate after IndexedDB answered, and the stored level would not match its HTML. */
export function usePrefs(): Prefs {
  const prefs = useContext(Ctx);
  const hydrated = useSyncExternalStore(noop, () => true, () => false);
  return hydrated ? prefs : { ...prefs, ...DEFAULTS };
}
