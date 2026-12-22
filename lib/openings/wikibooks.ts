/** Opening notes from the Wikibooks "Chess Opening Theory" book (CC BY-SA 4.0), looked up by the moves played. */
export type BookNote = { title: string; text: string; url: string };

/** Books are written by hand and stop deepening after the main lines; past this many plies there is rarely a page. */
export const BOOK_PLIES = 20;

/** "Chess Opening Theory/1. e4/1...c5/2. Nf3" for the moves e4 c5 Nf3. */
export function bookTitle(sans: string[]): string {
  return ['Chess Opening Theory', ...sans.map((s, i) => (i % 2 ? `${(i + 1) / 2}...${s}` : `${i / 2 + 1}. ${s}`))].join('/');
}

/** The page's first section as plain text, without headings, cut at a sentence end near `max` characters. */
export function bookIntro(extract: string, max = 600): string {
  const paras = extract.split(/\n+/).map((p) => p.trim()).filter((p) => p && !/^=+.*=+$/.test(p));
  let text = '';
  for (const p of paras) {
    if (text && text.length + p.length > max) break;
    text += (text ? '\n\n' : '') + p;
  }
  if (text.length > max) text = text.slice(0, max).replace(/[^.!?]*$/, '') || text.slice(0, max);
  return text;
}

const cache = new Map<string, Promise<BookNote | null>>();

/** The book's note on the position after `sans`, or null when the book has no page for it or can't be reached. */
export function bookNote(sans: string[]): Promise<BookNote | null> {
  if (!sans.length || sans.length > BOOK_PLIES) return Promise.resolve(null);
  const title = bookTitle(sans);
  let hit = cache.get(title);
  if (!hit) {
    const q = new URLSearchParams({ action: 'query', prop: 'extracts', explaintext: '1', redirects: '1', format: 'json', origin: '*', titles: title });
    hit = fetch(`https://en.wikibooks.org/w/api.php?${q}`, { signal: AbortSignal.timeout(6000) })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: unknown) => {
        // untrusted: take only a string extract from a page that exists
        const pages = (d as { query?: { pages?: Record<string, { missing?: unknown; extract?: unknown; title?: unknown }> } })?.query?.pages;
        const page = pages && Object.values(pages)[0];
        if (!page || 'missing' in page || typeof page.extract !== 'string') return null;
        const text = bookIntro(page.extract);
        const t = typeof page.title === 'string' ? page.title : title;
        return text ? { title: t, text, url: `https://en.wikibooks.org/wiki/${encodeURIComponent(t.replace(/ /g, '_')).replace(/%2F/g, '/')}` } : null;
      })
      .catch(() => { cache.delete(title); return null; });
    cache.set(title, hit);
  }
  return hit;
}
