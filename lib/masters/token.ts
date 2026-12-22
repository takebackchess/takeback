import { db } from '@/lib/db';

let version = 0;
/** Bumps on every setToken/clearToken so the explorer client can forget a rejection. */
export const tokenVersion = () => version;

export async function getToken(): Promise<string | undefined> {
  const v = (await db.settings.get('lichessToken'))?.value;
  return typeof v === 'string' && v ? v : undefined;
}
export async function clearToken(): Promise<void> {
  version++;
  await db.settings.delete('lichessToken');
}
export async function setToken(t: string): Promise<void> {
  const s = t.trim();
  if (!s) return clearToken();
  version++;
  await db.settings.put({ key: 'lichessToken', value: s });
}
