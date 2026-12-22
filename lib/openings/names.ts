// What an opening is called on screen. Games keep the name their PGN gave (English, as Lichess writes it) or an ECO
// code; content/openings/<locale>/names.json has the names in the other languages, by that English name.
import { ecoFamily } from '@/lib/openings';
import type { Locale } from '@/lib/i18n/config';

export type OpeningNames = Record<string, string>;
export const loadNames = (locale: Locale): Promise<OpeningNames> =>
  locale === 'en' ? Promise.resolve({}) : import(`../../content/openings/${locale}/names.json`).then((m) => m.default as OpeningNames);

/** "Sicilian Defense" and "B22" in the reader's language; a name not translated stays, in the app's one spelling. Among
 *  `others`, an ECO code whose family is there under another name too keeps the code, so no two read the same. */
export function openingLabel(name: string, names: OpeningNames, others: readonly string[] = []): string {
  const plain = (n: string) => { const family = ecoFamily(n) ?? n; return names[family] ?? family.replace(/\bDefense\b/g, 'Defence'); };
  const label = plain(name);
  return ecoFamily(name) && others.some((o) => o !== name && plain(o) === label) ? `${label} (${name})` : label;
}
