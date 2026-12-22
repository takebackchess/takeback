'use client';

import { useEffect } from 'react';
import { noteSync, readSyncResult, syncHold, syncNow } from '@/lib/sync';
import { getSession } from '@/components/settings/AccountPanel';

const EVERY = 10 * 60 * 1000;

/** When you're signed in: sync shortly after the app opens, then every ten minutes while the tab is visible. Each
 *  outcome is recorded (lib/sync.ts), and DataNotice shows a failure. A device that synced before and is signed out
 *  without signing out here (the 90-day session ended) records that too. Nothing syncs on its own while syncHold says
 *  so (another account's data here, or the synced data deleted): Settings asks what to do. */
export default function AutoSync() {
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async (id: string) => {
      if (!alive) return;
      if (document.visibilityState === 'visible' && !syncHold(id)) await syncNow(id).catch(() => { /* recorded by syncNow */ });
      if (alive) timer = setTimeout(() => void tick(id), EVERY);
    };
    void getSession().then((s) => {
      if (!alive) return;
      const id = s.user?.id;
      if (id) timer = setTimeout(() => void tick(id), 3000);
      else if (s.available) {
        const last = readSyncResult(); // signing out on purpose forgets it
        if (last && last.error !== 'signin') noteSync({ at: new Date().toISOString(), error: 'signin' });
      }
    });
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  return null;
}
