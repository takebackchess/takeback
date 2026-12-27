import { createElement, Fragment, type ReactNode } from 'react';
import type { Locale } from './config';
import type { Catalog, Messages } from './messages';

type Plural<K> = K extends `${infer B}_other` ? B : never;
// A key from the English messages, or the base of a plural family (`games` for `games_one`, `games_other`...).
export type MsgKey = keyof Messages | Plural<keyof Messages>;
export type Vars = Record<string, string | number>;
export type T = (key: MsgKey, vars?: Vars) => string;

const warned = new Set<string>();

// Missing keys fall back to `fallback` (English); plurals pick `${key}_${Intl.PluralRules(locale)}`, then `${key}_other`.
export function createT(locale: Locale, messages: Catalog, fallback: Catalog = {}): T {
  const plural = new Intl.PluralRules(locale);
  const look = (k: string) => {
    if (messages[k] !== undefined) return messages[k];
    if (fallback[k] !== undefined && process.env.NODE_ENV === 'development' && !warned.has(`${locale}:${k}`)) {
      warned.add(`${locale}:${k}`);
      console.warn(`[i18n] ${locale} is missing "${k}"; using English`);
    }
    return fallback[k];
  };
  return (key, vars) => {
    const n = vars?.count;
    const msg = (typeof n === 'number' ? look(`${key}_${plural.select(n)}`) ?? look(`${key}_other`) : undefined) ?? look(key) ?? key;
    // a value that ends in its own full stop ("11 дек. 2026 г.") takes the place of the sentence's
    return vars ? msg.replace(/\{(\w+)\}(\.(?!\.))?/g, (m, v: string, stop = '') => (v in vars ? String(vars[v]) + (/[^.]\.$/.test(String(vars[v])) ? '' : stop) : m)) : msg;
  };
}

// "Read <link>the rules</link>." -> ["Read ", ["link", "the rules"], "."]
export function splitRich(msg: string): (string | [string, string])[] {
  return msg.split(/(<(\w+)>[\s\S]*?<\/\2>)/).flatMap((part, i): (string | [string, string])[] => {
    if (i % 3 === 2) return []; // the tag-name capture
    const m = /^<(\w+)>([\s\S]*)<\/\1>$/.exec(part);
    return m ? [[m[1], m[2]] as [string, string]] : part ? [part] : [];
  });
}

// Rich text for server components; client components use <T>.
export function rich(msg: string, components: Record<string, (s: string) => ReactNode>): ReactNode[] {
  return splitRich(msg).map((p, i) =>
    typeof p === 'string' ? p : createElement(Fragment, { key: i }, components[p[0]] ? components[p[0]](p[1]) : p[1]));
}

// A value kept left to right inside a translated sentence ("18%–45%" in Hebrew), as a <bdi>, not invisible marks
// that copying would carry along: put ltr(value) in the vars, show the message with isolated().
export const ltr = (s: string) => `<ltr>${s}</ltr>`;
export const isolated = (msg: string) => rich(msg, { ltr: (s) => createElement('bdi', { dir: 'ltr' }, s) });
