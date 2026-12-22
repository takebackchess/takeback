export const LOCALES = ['en', 'ru', 'de', 'es'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

// Each language's name in itself, for the switcher.
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', ru: 'Русский', de: 'Deutsch', es: 'Español' };

export const isLocale = (s: string | undefined): s is Locale => LOCALES.includes(s as Locale);

// The language picked in Settings (components/i18n/LocalePick.tsx); proxy.ts opens the unprefixed URLs in it.
export const LOCALE_COOKIE = 'blindspot-locale';

/** The language for an unprefixed URL: the one picked in Settings, else the browser's best match, else English. */
export function pickLocale(cookie: string | undefined, acceptLanguage: string | null): Locale {
  if (isLocale(cookie)) return cookie;
  // "de-CH,de;q=0.9,en;q=0.8": the primary tag and its weight (1 when unstated); the order breaks ties
  const wants = (acceptLanguage ?? '').split(',').map((part) => {
    const [tag, ...params] = part.trim().split(';');
    const q = params.map((x) => x.trim()).find((x) => x.startsWith('q='));
    return { l: tag.split('-')[0].toLowerCase(), q: q ? Number(q.slice(2)) || 0 : 1 };
  });
  const best = wants.filter((w) => w.q > 0 && isLocale(w.l)).sort((a, b) => b.q - a.q)[0];
  return best ? (best.l as Locale) : DEFAULT_LOCALE;
}

// English lives at the unprefixed URLs; the others under /{locale}.
export function localeHref(locale: Locale, path: string): string {
  if (locale === DEFAULT_LOCALE || !path.startsWith('/') || path.startsWith('//')) return path;
  return path === '/' ? `/${locale}` : `/${locale}${path}`;
}

// The locale a pathname is in, and the pathname without its prefix. usePathname() can return the
// rewritten /en/... path for English, so an /en prefix is stripped too.
export function splitLocale(pathname: string): [Locale, string] {
  const first = pathname.split('/')[1];
  if (!isLocale(first)) return [DEFAULT_LOCALE, pathname];
  return [first, pathname.slice(first.length + 1) || '/'];
}
