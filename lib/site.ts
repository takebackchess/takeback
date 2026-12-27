import { DEFAULT_LOCALE, LOCALES, localeHref } from './i18n/config';

// Absolute URLs in <head>, the sitemap and robots.txt point at the production deployment.
export const SITE_URL = new URL(
  process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : 'https://blindspot-sepia.vercel.app',
);

// The public, indexable routes (no per-game or per-mode pages, nor /settings, which is noindex).
export const PUBLIC_PATHS = ['/', '/otto', '/more', '/plan', '/due', '/games', '/wall', '/import', '/profile', '/profile/patterns', '/profile/thinking', '/profile/openings', '/puzzles', '/report', '/prep', '/masters', '/openings', '/memory', '/blindfold', '/about', '/learn', '/guide'] as const;

/** hreflang targets for one path: English unprefixed, the rest under /{locale}. */
export const languages = (path: string) => ({
  ...Object.fromEntries(LOCALES.map((l) => [l, localeHref(l, path)])),
  'x-default': localeHref(DEFAULT_LOCALE, path),
});
