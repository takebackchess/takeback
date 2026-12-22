import type { Metadata } from 'next';
import { getT } from '@/lib/i18n/server';
import type { MsgKey } from '@/lib/i18n/t';

/** Link pages are private by address: never indexed, and the address isn't sent on as a referrer. */
export async function privateMetadata(title: MsgKey): Promise<Metadata> {
  const t = await getT();
  return { title: { absolute: `${t(title)} — Takeback` }, robots: { index: false, follow: false }, referrer: 'no-referrer' };
}
