// The browser's side of /api/share. Errors come back as the server's code ('signin', 'cap', 'rate', 'size', ...) or
// 'network'; the pages turn them into words.
import type { Homework } from './homework';
import type { Snapshot } from './snapshot';

export type Link = { id: string; kind: 'profile' | 'homework'; at: number; title?: string };
export { LINK_DAYS, MAX_HOMEWORK_LINKS, MAX_LINKS } from './snapshot';

async function call<T>(url: string, init?: RequestInit): Promise<T | { error: string }> {
  try {
    const r = await fetch(url, { cache: 'no-store', ...init });
    if (r.status === 204) return {} as T;
    const body = (await r.json().catch(() => ({}))) as T & { error?: string };
    return r.ok ? body : { error: body.error ?? 'network' };
  } catch {
    return { error: 'network' };
  }
}

export const createLink = (kind: 'profile' | 'homework', data: Snapshot | Homework) =>
  call<{ id: string; at: number }>('/api/share', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind, data }) });
export const listLinks = () => call<{ links: Link[] }>('/api/share');
export const revokeLink = (id: string) => call<object>(`/api/share/${encodeURIComponent(id)}`, { method: 'DELETE' });
export const readLink = <D>(id: string) => call<{ kind: Link['kind']; at: number; data: D }>(`/api/share/${encodeURIComponent(id)}`);

/** The page a link opens, on this site, in this language. */
export const linkPath = (l: Pick<Link, 'id' | 'kind'>) => `/${l.kind === 'profile' ? 'shared' : 'homework'}/${l.id}`;
