import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { sourceFiles } from './sources';

// Physical horizontal utilities break right-to-left layouts; use ms/me/ps/pe/start/end/text-start/border-s/rounded-s.
// (Tailwind 4's space-x and divide-x are already logical.)
const PHYSICAL = /^-?(?:(?:m[lr]|p[lr]|left|right|scroll-[mp][lr])-\S|(?:border-[lr]|rounded-[lr]|rounded-[tb][lr])(?:-\S|$)|(?:text|float|clear)-(?:left|right)$)/;
// file -> physical classes allowed there. Only for markup inside a dir="ltr" wrapper (boards, eval bar and graph,
// ClickGrid, race track), where logical and physical agree anyway; empty for now.
const ALLOW: Record<string, string[]> = {};

export function physical(src: string): string[] {
  return src
    .split(/[\s"'`{}()<>,;=?|&]+/)
    .map((tok) => tok.replace(/^.*:/, '').replace(/^!|!$/g, ''))
    .filter((cls) => PHYSICAL.test(cls));
}

describe('rtl', () => {
  it('flags physical utilities only', () => {
    expect(physical('className="ml-2 sm:pr-4 !pl-4 text-left left-1/2 border-l rounded-r-md ms-2 text-start" right. left')).toEqual(
      ['ml-2', 'pr-4', 'pl-4', 'text-left', 'left-1/2', 'border-l', 'rounded-r-md'],
    );
  });
  it('app/ and components/ use logical utilities', () => {
    const bad = sourceFiles().flatMap((f) =>
      physical(readFileSync(f, 'utf8')).filter((c) => !ALLOW[f]?.includes(c)).map((c) => `${f}: ${c}`));
    expect(bad).toEqual([]);
  });
});
