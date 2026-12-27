import { db } from '@/lib/db';
import { forgetKeys } from '@/lib/forget';
import { stopSync, SYNC_OFF_KEY } from '@/lib/sync';

/** Everything Takeback keeps in this browser: the database, its `blindspot:` keys (the sync clock and this device's
 *  id among them) and the offline caches. The language cookie stays: it is a choice, not data; so does,
 *  for one who stays signed in, that syncing is off after "Delete my synced data": the next visit would fetch what another
 *  device uploaded since. Signed out, it goes too: it names the account. */
export async function wipeDevice(signedIn: boolean) {
  const keep = signedIn ? [SYNC_OFF_KEY] : [];
  await stopSync(); // no sync may write into the database being deleted
  forgetKeys(...keep); // first, so another tab that loads afresh (lib/db.ts) finds nothing to pick up
  await db.delete();
  if ('caches' in globalThis) await Promise.all((await caches.keys()).map((k) => caches.delete(k)));
  forgetKeys(...keep); // and last, so a key written while the steps above ran goes too
}
