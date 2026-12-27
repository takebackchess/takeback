'use client';

import { useEffect } from 'react';
import { noteSync, readSyncResult, syncHold, syncNow, unsent } from '@/lib/sync';
import { getSession } from '@/components/settings/AccountPanel';

const EVERY = 10 * 60 * 1000;

const AGAIN = 60 * 1000; // no answer to whether you're signed in (opened without a network): asked again this soon

const HIDDEN_GAP = 60 * 1000; // between two syncs on leaving the page: a tab switch after every answer is not a sync each

/** When you're signed in: sync shortly after the app opens, then every ten minutes while the tab is visible, asking each
 *  time whether you still are (you may have signed out, here or in another tab). Each
 *  outcome is recorded (lib/sync.ts), and DataNotice shows a failure. A device that synced before and is signed out
 *  without signing out here (the 90-day session ended) records that too. Nothing syncs on its own while syncHold says
 *  so (another account's data here, or the synced data deleted): Settings asks what to do.
 *  Hiding the page (another app or tab, the phone locked) syncs too when something was written here since the last sync,
 *  so a short visit reaches the other devices (112). A closed tab may cut that off: it goes up at the next visit. */
export default function AutoSync() {
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined, later: ReturnType<typeof setTimeout> | undefined;
    let left = -HIDDEN_GAP;
    const hidden = () => {
      clearTimeout(later);
      if (document.visibilityState !== 'hidden' || !unsent()) return;
      const wait = left + HIDDEN_GAP - performance.now();
      if (wait > 0) { later = setTimeout(hidden, wait); return; }
      left = performance.now();
      void getSession().then((s) => {
        if (alive && s.user && !syncHold(s.user.id)) return syncNow(s.user.id, true);
      }).catch(() => { /* recorded by syncNow */ });
    };
    const stop = () => { clearTimeout(later); document.removeEventListener('visibilitychange', hidden); };
    const tick = async (opening = false) => {
      let next = EVERY;
      if (opening || document.visibilityState === 'visible') {
        const s = await getSession();
        if (!alive) return;
        const id = s.user?.id;
        if (s.unknown) next = AGAIN;
        else if (!id) {
          const last = s.available && readSyncResult(); // signing out on purpose forgets it
          if (last && last.error !== 'signin') noteSync({ at: new Date().toISOString(), error: 'signin' });
          return stop(); // signing in loads the page again
        } else if (opening) next = 3000;
        else if (!syncHold(id)) await syncNow(id).catch(() => { /* recorded by syncNow */ });
      }
      if (alive) timer = setTimeout(() => void tick(), next);
    };
    void tick(true);
    document.addEventListener('visibilitychange', hidden);
    return () => { alive = false; clearTimeout(timer); stop(); };
  }, []);
  return null;
}
