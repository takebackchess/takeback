import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { sourceFiles } from './sources';

// Internal links must keep the locale: next/link only through components/LocaleLink, and no raw "/..." href on <a> or router calls.
const RAW = [
  { what: 'next/link import', re: /from ['"]next\/link['"]/ },
  { what: 'raw <a href="/...">', re: /<a\b[^>]*?\bhref=\{?\s*['"`]\/(?!\/)/ },
  { what: 'router push/replace to "/..."', re: /\.(?:push|replace)\(\s*['"`]\/(?!\/)/ },
];
// global-error.tsx replaces the root layout when it fails: no locale or router to lean on, so a plain full load
const ALLOW = new Set(['components/LocaleLink.tsx', 'app/global-error.tsx']);

export function rawLinks(src: string) {
  return RAW.filter(({ re }) => re.test(src)).map(({ what }) => what);
}

describe('links', () => {
  it('spots raw links', () => {
    expect(rawLinks(`import Link from 'next/link';`)).toEqual(['next/link import']);
    expect(rawLinks(`<a className="x" href="/puzzles">`)).toEqual(['raw <a href="/...">']);
    expect(rawLinks('<a href={`/games/${id}`}>')).toEqual(['raw <a href="/...">']);
    expect(rawLinks(`router.push('/plan')`)).toEqual(['router push/replace to "/..."']);
    expect(rawLinks(`<a href="https://lichess.org/">x</a> <a href="#top"> <Link href="/plan">`)).toEqual([]);
  });
  it('app/ and components/ have none', () => {
    const bad = sourceFiles().flatMap((f) => (ALLOW.has(f) ? [] : rawLinks(readFileSync(f, 'utf8')).map((w) => `${f}: ${w}`)));
    expect(bad).toEqual([]);
  });
});
