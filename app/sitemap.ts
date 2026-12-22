import type { MetadataRoute } from 'next';
import { LOCALES, localeHref } from '@/lib/i18n/config';
import { languages, PUBLIC_PATHS, SITE_URL } from '@/lib/site';

const abs = (path: string) => new URL(path, SITE_URL).href;

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PATHS.flatMap((path) => {
    const alternates = { languages: Object.fromEntries(Object.entries(languages(path)).map(([l, p]) => [l, abs(p)])) };
    return LOCALES.map((l) => ({ url: abs(localeHref(l, path)), alternates }));
  });
}
