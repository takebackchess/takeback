'use client';

import { useEffect } from 'react';
import { addWorkTime, TRAINING } from '@/lib/plan/clock';

// U10: the week's "15 minutes of work" from the time actually spent on training pages (puzzles and drills, Due today,
// a game's review, prep, memory, blindfold, masters, play, homework), not only the seconds to each answer. A page
// counts while it is shown and was used (key, pointer, wheel) in the last IDLE_MS: a tab left open adds at most that.
const TICK_MS = 15_000;
const IDLE_MS = 5 * 60_000;
const FLUSH_MS = 60_000;
const DEVICE_KEY = 'blindspot:device';

function deviceId(): string {
  const made = Math.random().toString(36).slice(2, 10);
  try {
    const had = localStorage.getItem(DEVICE_KEY);
    if (had) return had;
    localStorage.setItem(DEVICE_KEY, made);
  } catch { /* storage blocked: this tab counts as a device of its own */ }
  return made;
}

export default function WorkClock() {
  useEffect(() => {
    let device = ''; // made when time is first saved, so a visit that counts none leaves no id behind (a wipe's reload)
    let last = Date.now(), input = last, pending = 0;
    const used = () => { input = Date.now(); };
    const flush = () => {
      if (pending <= 0) return;
      device ||= deviceId();
      void addWorkTime(pending, Date.now(), device).catch(() => { /* lost: a minute's count at most */ });
      pending = 0;
    };
    const tick = () => {
      const now = Date.now();
      const dt = Math.min(now - last, 2 * TICK_MS); // a sleeping laptop's gap is not work
      last = now;
      if (document.visibilityState === 'visible' && now - input < IDLE_MS && TRAINING.test(location.pathname)) pending += dt;
      if (pending >= FLUSH_MS) flush();
    };
    // hidden: what is counted so far is saved; shown again: the time away is not counted
    const hidden = () => { if (document.visibilityState === 'hidden') { tick(); flush(); } else last = Date.now(); };
    const timer = setInterval(tick, TICK_MS);
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const;
    for (const e of events) window.addEventListener(e, used, { passive: true });
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('pagehide', flush);
    return () => {
      clearInterval(timer);
      for (const e of events) window.removeEventListener(e, used);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);
  return null;
}
