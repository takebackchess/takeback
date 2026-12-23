import { db } from '@/lib/db';
import { stopSync } from '@/lib/sync';

function forgetKeys() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith('blindspot:')) localStorage.removeItem(k);
  } catch { /* storage blocked: nothing kept there either */ }
}

/** Everything Takeback keeps in this browser: the database, its `blindspot:` keys (the sync clock and this device's
 *  id among them) and the offline caches. The language cookie stays: it is a choice, not data. */
export async function wipeDevice() {
  await stopSync(); // no sync may write into the database being deleted
  forgetKeys(); // first, so another tab that loads afresh (lib/db.ts) finds nothing to pick up
  await db.delete();
  if ('caches' in globalThis) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  forgetKeys(); // and last, so a key written while the steps above ran goes too
}
