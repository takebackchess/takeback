import { locale as rootLocale } from 'next/root-params';
import { isLocale, type Locale } from './config';
import { MESSAGES, type Catalog } from './messages';
import ROUTE_KEYS from './route-keys.json';
import { createT } from './t';

// The [locale] segment is the root layout, so any server component can read it without props.
export async function getLocale(): Promise<Locale> {
  const l = await rootLocale();
  return isLocale(l) ? l : 'en';
}

export async function getT(locale?: Locale) {
  const l = locale ?? (await getLocale());
  return createT(l, MESSAGES[l], MESSAGES.en);
}

export type Route = keyof typeof ROUTE_KEYS;
const PLURAL = /_(zero|one|two|few|many|other)$/;

/** What a route hands to I18nProvider: only the keys its client components use (lib/i18n/route-keys.json, written
 *  by scripts/route-keys.mjs), this locale's with English filling the gaps. A locale's own plural forms (Russian
 *  `_few`) come along with any English form of the same key. */
export function routeMessages(l: Locale, route: Route): Catalog {
  const want = new Set<string>(ROUTE_KEYS[route]);
  const bases = new Set([...want].map((k) => k.replace(PLURAL, '')));
  const pick = (c: Catalog) => Object.fromEntries(Object.entries(c).filter(([k]) => want.has(k) || bases.has(k.replace(PLURAL, ''))));
  return { ...pick(MESSAGES.en), ...pick(MESSAGES[l]) };
}
