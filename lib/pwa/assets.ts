// public/sw.js keeps a copy of these function bodies (a worker can't import TS); assets.test.ts checks they match.
/**
 * The cached /_next/static assets nothing live refers to: not named in a cached page, nor in a live
 * script or stylesheet (fonts come from CSS, lazy chunks from other chunks). Hashed names never repeat
 * between builds, so the old build's files drop out once the pages that used them are re-cached.
 * `assetText` holds the text of cached scripts and stylesheets; other assets are never searched.
 */
// BEGIN staleAssets
export function staleAssets(cachedPageHtml: string[], cachedAssetUrls: string[], assetText: Record<string, string> = {}): string[] {
  const path = (u = '') => new URL(u, 'http://localhost').pathname;
  let left = cachedAssetUrls.filter((u) => path(u).startsWith('/_next/static/'));
  let texts = cachedPageHtml;
  for (;;) {
    // "chunks/x.js" matches /_next/static/chunks/x.js in HTML, static/chunks/x.js in JS; "media/f.woff2" matches ../media/f.woff2 in CSS
    const found = left.filter((u) => texts.some((t) => t.includes(path(u).replace(/^\/_next\/static\/(immutable\/)?/, ''))));
    if (!found.length) return left;
    left = left.filter((u) => !found.includes(u));
    texts = found.map((u) => assetText[u] ?? '');
  }
}
// END staleAssets

/**
 * The /_next/static paths a script or stylesheet names: "static/chunks/x.js" in JS (lazy chunks),
 * "../media/f.woff2" in CSS. Same spellings staleAssets matches on.
 */
// BEGIN assetRefsIn
export function assetRefsIn(text: string, from: string): string[] {
  return [...new Set(Array.from(text.matchAll(/(?:static\/(?:immutable\/)?|\.\.\/)(?:chunks|css|media)\/[\w\-.~/%]+/g),
    ([ref]) => new URL(ref.replace(/^static/, '/_next/static'), 'http://localhost' + from).pathname))];
}
// END assetRefsIn
