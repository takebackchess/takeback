import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, pickLocale } from '@/lib/i18n/config';
import { LINK_ID } from '@/lib/share/id';

// English keeps the unprefixed URLs: /x is served from /en/x, and /en/x redirects to /x. The bare site address goes to
// the language picked in Settings, else the browser's (Accept-Language), when that isn't English; crawlers, sending
// neither, keep getting English. Any other URL stays as asked, so a shared English link opens in English.
export function proxy(request: NextRequest) {
  const url = request.nextUrl.clone();
  const first = url.pathname.split('/')[1];
  if (first === DEFAULT_LOCALE) {
    url.pathname = url.pathname.slice(DEFAULT_LOCALE.length + 1) || '/';
    return NextResponse.redirect(url, 308);
  }
  // A link address no link could have (/shared/xyz) goes to the catch-all: a real 404 with the not-found title.
  // shortcut: a well-formed id that doesn't exist (or has expired) is still a 200 that says so, since the link is read
  // in the browser; check the store here if those ever need a 404.
  const rest = isLocale(first) ? url.pathname.slice(first.length + 1) : url.pathname;
  const link = /^\/(?:shared|homework)\/([^/]+)$/.exec(rest);
  if (link && !LINK_ID.test(link[1])) {
    url.pathname = `/${isLocale(first) ? first : DEFAULT_LOCALE}/not-a-link`;
    return NextResponse.rewrite(url);
  }
  if (isLocale(first)) return NextResponse.next();
  if (url.pathname === '/') {
    const locale = pickLocale(request.cookies.get(LOCALE_COOKIE)?.value, request.headers.get('accept-language'));
    if (locale !== DEFAULT_LOCALE) return NextResponse.redirect(new URL(`/${locale}${url.search}`, url), 307); // depends on the visitor
  }
  url.pathname = `/${DEFAULT_LOCALE}${url.pathname === '/' ? '' : url.pathname}`;
  return NextResponse.rewrite(url);
}

export const config = {
  // Not pages: route handlers, Next internals, the service worker, the manifest, icons and data files
  // (puzzle shards, the engine, json). /offline is a page and stays localised.
  matcher: [
    '/((?!api/|_next/|__next|sw\\.js$|manifest\\.webmanifest$|icon|apple-icon|favicon\\.ico$|.*\\.(?:json|js|mjs|wasm|map|ico|png|svg|txt|xml)$).*)',
  ],
};
