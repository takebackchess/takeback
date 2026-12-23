// Takeback service worker. Hand-written, no library. Records nothing and sends nothing.
// Navigations: network first, then the cached page, then /offline. Hashed assets and data files: cache first.
// Cached responses are returned as stored, so they keep the server's COOP/COEP headers.
const CACHE_VERSION = 'v5'; // v5: Hebrew and /play gone, Spanish added
const PAGES = 'bs-pages-' + CACHE_VERSION;
const ASSETS = 'bs-assets-' + CACHE_VERSION;
const PUZZLES = 'bs-puzzles'; // unversioned: the shard data is stable
const KEEP = [PAGES, ASSETS, PUZZLES];

// Copy of LOCALES in lib/i18n/config.ts (lib/pwa/route.test.ts checks); English is unprefixed.
const LOCALES = ['en', 'ru', 'de', 'es'];
const inLocale = (l, p) => (l === 'en' ? p : p === '/' ? '/' + l : '/' + l + p);
// The language of the page that registered the worker (components/RegisterSW.tsx); other languages are cached when visited.
const LOCALE = LOCALES.find((l) => l === new URL(location.href).searchParams.get('locale')) || 'en';
// Pages that work from local data alone, plus /prep (it says it's offline) and /offline itself. The endgame syllabus
// (the Lichess tablebase) and repertoire gaps (the Lichess explorer) need the network, so they're cached only when visited.
const PAGE_PATHS = [
  '/', '/puzzles', '/puzzles/rated', '/puzzles/streak', '/puzzles/storm', '/puzzles/race',
  '/puzzles/targeted', '/puzzles/theme', '/puzzles/mistakes', '/puzzles/critical',
  '/puzzles/judge', '/puzzles/repertoire', '/puzzles/playout', '/puzzles/clock', '/puzzles/threat', '/puzzles/compare', '/puzzles/positional', '/puzzles/defence', '/puzzles/deep', '/puzzles/cycle',
  '/memory', '/offline', '/plan', '/due', '/learn', '/guide', '/report', '/prep', '/games', '/wall',
  '/profile', '/profile/patterns', '/profile/thinking', '/profile/openings',
  '/settings', '/overview', '/import', '/about', '/openings', '/openings/basics', '/openings/play',
];
// A game page is drawn in the browser from IndexedDB: one cached shell serves every game offline (it reads the id
// from the address).
const GAME_SHELL = '/games/_';
// /offline in every language too: a language never visited online still says it's offline in its own words.
const PRECACHE_PAGES = [...PAGE_PATHS, GAME_SHELL].map((p) => inLocale(LOCALE, p))
  .concat(LOCALES.filter((l) => l !== LOCALE).map((l) => inLocale(l, '/offline')));

// Copy of shellRefresh() in lib/pwa/route.ts; lib/pwa/route.test.ts checks the bodies match.
// BEGIN shellRefresh
function shellRefresh(path, deployed, locales) {
  const first = path.split('/')[1];
  const rest = locales.includes(first) ? path.slice(first.length + 1) : path;
  if (/^\/games\/[^/]+$/.test(rest) && rest !== '/games/_') return 'response';
  return deployed ? 'fetch' : null;
}
// END shellRefresh
const PRECACHE_DATA = ['/puzzles/index.json', '/memory/real.json'];

// Copy of route() in lib/pwa/route.ts; lib/pwa/route.test.ts checks the bodies match.
// BEGIN route
function route(url, method, mode) {
  if (method !== 'GET' || url.origin !== location.origin) return 'bypass';
  const p = url.pathname;
  if (p === '/sw.js' || p.startsWith('/api/')) return 'bypass';
  // A malformed address (/games/%) is refused by the host with a protocol error, which would look like being offline.
  try { decodeURIComponent(p); } catch { return 'bypass'; }
  // Small files that change with a deploy: fresh online, the cached copy offline.
  if (p === '/puzzles/index.json' || p === '/memory/real.json' || p === '/masters/classics.json' || /^\/masters\/lessons\/[^/]+\.json$/.test(p)) return 'network-first';
  if (
    p.startsWith('/_next/static/') ||
    p.startsWith('/engine/') ||
    /^\/puzzles\/.+\.json$/.test(p) ||
    /^\/(memory|masters)\/[^/]+\.json$/.test(p)
  ) return 'cache-first';
  if (mode === 'navigate') return 'network-first';
  return 'bypass';
}
// END route

// Puzzle shards go to the unversioned cache; the index lists files, so it stays versioned with the deploy.
const cacheFor = (url) =>
  /^\/puzzles\/.+\/.+\.json$/.test(new URL(url, location.origin).pathname) ? PUZZLES : ASSETS;

const cacheable = (res) => res.ok && res.type === 'basic' && !res.redirected;

// Every body is read or cancelled: an unread body holds its connection, and a clone only flows as fast as its slowest reader.
const drop = (res) => res.body?.cancel().catch(() => {});

async function fetchInto(cacheName, url) {
  const res = await fetch(url);
  if (cacheable(res)) await (await caches.open(cacheName)).put(url, res);
  else drop(res);
}

// Copy of assetRefsIn() in lib/pwa/assets.ts; lib/pwa/assets.test.ts checks the bodies match.
// BEGIN assetRefsIn
function assetRefsIn(text, from) {
  return [...new Set(Array.from(text.matchAll(/(?:static\/(?:immutable\/)?|\.\.\/)(?:chunks|css|media)\/[\w\-.~/%]+/g),
    ([ref]) => new URL(ref.replace(/^static/, '/_next/static'), 'http://localhost' + from).pathname))];
}
// END assetRefsIn

// Same-origin hashed scripts, styles and fonts a page references, so the cached page can boot offline.
// Scripts and styles are searched too, so lazily loaded chunks (next/dynamic) and their imports come along.
const MAX_ASSETS_PER_PAGE = 200;
const inFlight = new Set(); // pages share most assets; fetch each once
async function cacheAsset(assets, u) {
  if (inFlight.has(u)) return ''; // the page fetching it follows its references
  inFlight.add(u);
  try {
    let res = await assets.match(u);
    if (!res) { await fetchInto(ASSETS, u); res = await assets.match(u); }
    if (!res) return '';
    if (/\.(js|css)$/.test(u)) return await res.text();
    drop(res);
    return '';
  } finally { inFlight.delete(u); }
}
async function cacheAssetsOf(html) {
  const seen = new Set(html.match(/\/_next\/static\/[\w\-.~/%]+/g) || []);
  const assets = await caches.open(ASSETS);
  let wave = [...seen];
  while (wave.length) {
    const refs = await Promise.all(wave.map(async (u) => assetRefsIn(await cacheAsset(assets, u).catch(() => ''), u)));
    wave = refs.flat().filter((u) => !seen.has(u) && seen.size < MAX_ASSETS_PER_PAGE && seen.add(u));
  }
}

// Copy of staleAssets() in lib/pwa/assets.ts; lib/pwa/assets.test.ts checks the bodies match.
// BEGIN staleAssets
function staleAssets(cachedPageHtml, cachedAssetUrls, assetText = {}) {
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

// Drops hashed assets no cached page still needs. Runs on activate, and when a re-cached page
// names different assets (a deploy), since the worker itself doesn't change with every deploy.
let pruning = null;
const pruneAssets = () => (pruning ??= (async () => {
  const [pages, assets] = await Promise.all([caches.open(PAGES), caches.open(ASSETS)]);
  const html = await Promise.all((await pages.keys()).map(async (r) => (await pages.match(r))?.text() ?? ''));
  const urls = (await assets.keys()).map((r) => r.url);
  const text = {};
  await Promise.all(urls.filter((u) => /\.(js|css)$/.test(new URL(u).pathname)).map(async (u) => { text[u] = (await (await assets.match(u))?.text()) ?? ''; }));
  await Promise.all(staleAssets(html, urls, text).map((u) => assets.delete(u)));
})().finally(() => { pruning = null; }));

const assetRefs = (html) => (html.match(/\/_next\/static\/[\w\-.~/%]+/g) || []).sort().join(' ');

// Resolves true when the page was cached before and now names different assets: a deploy.
async function cachePage(url, res) {
  if (!cacheable(res)) { drop(res); return false; }
  const pages = await caches.open(PAGES);
  const old = await pages.match(url);
  const [, html, before] = await Promise.all([pages.put(url, res.clone()), res.text(), old ? old.text() : null]);
  await cacheAssetsOf(html);
  const deployed = before !== null && assetRefs(before) !== assetRefs(html);
  if (deployed) await pruneAssets();
  return deployed;
}

// Best effort: one failed URL never fails the install.
async function precache() {
  await Promise.allSettled([
    ...PRECACHE_PAGES.map(async (p) => cachePage(p, await fetch(p))),
    ...PRECACHE_DATA.map((u) => fetchInto(cacheFor(u), u)),
  ]);
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(precache());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith('bs-') && !KEEP.includes(n)).map((n) => caches.delete(n)));
    await pruneAssets().catch(() => {});
    await self.clients.claim();
  })());
});

async function cacheFirst(event) {
  const req = event.request;
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (cacheable(res)) {
    const copy = res.clone();
    event.waitUntil(caches.open(cacheFor(req.url)).then((c) => c.put(req, copy)).catch(() => {}));
  }
  return res;
}

const localeOf = (url) => {
  const first = new URL(url).pathname.split('/')[1];
  return LOCALES.includes(first) ? first : 'en';
};

// Pages, and the small data files route() sends here (the puzzle index, memory and masters lists).
async function networkFirst(event) {
  const req = event.request;
  const page = req.mode === 'navigate';
  try {
    const res = await fetch(req);
    const copy = res.clone();
    // the game shell is otherwise only cached at install: a game page's response is a fresh one, and a deploy refetches it
    const path = new URL(req.url).pathname;
    const shellCopy = page && shellRefresh(path, false, LOCALES) === 'response' ? res.clone() : null;
    event.waitUntil((async () => {
      if (page) {
        const shell = inLocale(localeOf(req.url), GAME_SHELL);
        const deployed = await cachePage(req, copy);
        if (shellCopy) await cachePage(shell, shellCopy);
        else if (shellRefresh(path, deployed, LOCALES) === 'fetch') await cachePage(shell, await fetch(shell));
      } else if (cacheable(copy)) await (await caches.open(cacheFor(req.url))).put(req, copy);
      else drop(copy);
    })().catch(() => {}));
    return res;
  } catch {
    // offline, a page with a query string falls back to the same path without it
    const hit = (await caches.match(req, { ignoreVary: true })) || (page ? await caches.match(req, { ignoreVary: true, ignoreSearch: true }) : undefined);
    if (hit || !page) return hit || Response.error();
    const shell = shellRefresh(new URL(req.url).pathname, false, LOCALES) === 'response' && (await caches.match(inLocale(localeOf(req.url), GAME_SHELL), { ignoreVary: true }));
    if (shell) return shell;
    return (
      (await caches.match(inLocale(localeOf(req.url), '/offline'), { ignoreVary: true })) ||
      (await caches.match('/offline', { ignoreVary: true })) ||
      new Response("You're offline.", {
        status: 503,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
        },
      })
    );
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const how = route(new URL(req.url), req.method, req.mode);
  if (how === 'cache-first') event.respondWith(cacheFirst(event));
  else if (how === 'network-first') event.respondWith(networkFirst(event));
});
