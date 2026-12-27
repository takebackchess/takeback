import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';

// public/sw.js with stand-in caches: what a page update leaves behind when the line is cut (280).
function worker(files: Record<string, string>) {
  const stores = new Map<string, Map<string, Response>>();
  const caches = { open: async (n: string) => {
    const m = stores.get(n) ?? stores.set(n, new Map()).get(n)!;
    return { match: async (u: string) => m.get(u)?.clone(), put: async (u: string, r: Response) => { m.set(u, r); }, delete: async (u: string) => m.delete(u), keys: async () => [...m.keys()].map((u) => ({ url: 'http://x' + u })) };
  } };
  const answer = (body: string) => Object.defineProperty(new Response(body), 'type', { value: 'basic' });
  const fetch = vi.fn(async (u: string) => { if (!(u in files)) throw new TypeError('cut'); return answer(files[u]); });
  const { cachePage } = new Function('self', 'caches', 'fetch', 'navigator', 'location', `${readFileSync('public/sw.js', 'utf8')}; return { cachePage };`)(
    { addEventListener() {} }, caches, fetch, {}, { href: 'http://x/sw.js', origin: 'http://x' }) as { cachePage: (u: string, r: Response) => Promise<boolean> };
  return { cachePage: (html: string) => cachePage('/due', answer(html)), page: async () => (await (await caches.open('bs-pages-v5')).match('/due'))?.text() };
}

it('a new page replaces the old one only once all its scripts are here, those its scripts name too', async () => {
  const old = '<script src="/_next/static/chunks/old.js">', fresh = '<script src="/_next/static/chunks/new.js">';
  const files: Record<string, string> = { '/_next/static/chunks/old.js': '', '/_next/static/chunks/new.js': '"static/chunks/lazy.js"' };
  const w = worker(files);
  await w.cachePage(old);
  await expect(w.cachePage(fresh)).rejects.toThrow('cut'); // lazy.js never came
  expect(await w.page()).toBe(old);
  files['/_next/static/chunks/lazy.js'] = '';
  expect(await w.cachePage(fresh)).toBe(true);
  expect(await w.page()).toBe(fresh);
});
