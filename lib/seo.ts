import type { Metadata } from 'next';
import { localeHref } from './i18n/config';
import { getLocale, getT } from './i18n/server';
import type { MsgKey } from './i18n/t';
import { languages } from './site';

/** Title ("Page — Takeback"), description, hreflang links and Open Graph text for one page. */
export async function pageMetadata(path: string, title: MsgKey | null, description: MsgKey): Promise<Metadata> {
  const locale = await getLocale();
  const t = await getT(locale);
  const name = title ? `${t(title)} — Takeback` : `Takeback — ${t('meta.description')}`;
  return {
    // shortcut: a layout's metadata also reaches its sub-routes (/games/[id] gets the /games title and hreflang); give those their own if they get indexed.
    title: { absolute: name },
    description: t(description),
    alternates: { canonical: localeHref(locale, path), languages: languages(path) },
    // A page's own openGraph replaces the layout's, so the [locale] opengraph-image is named here too.
    openGraph: { type: 'website', siteName: 'Takeback', locale, title: name, description: t(description), images: [{ url: localeHref(locale, '/opengraph-image'), width: 1200, height: 630, alt: 'Takeback' }] },
  };
}

/** The not-found page's title. A 404 inside a route keeps its layouts' metadata (only a root not-found has its own), so
 *  a layout whose address turns out not to exist returns this, and a page that is always a 404 exports it. */
export async function notFoundMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: { absolute: `${t('notFound.meta')} — Takeback` }, robots: { index: false, follow: false } };
}

/** pageMetadata for a page search engines should leave out: private to this browser, or a dead end. */
export const unlistedMetadata = async (...args: Parameters<typeof pageMetadata>): Promise<Metadata> =>
  ({ ...(await pageMetadata(...args)), robots: { index: false, follow: false } });
