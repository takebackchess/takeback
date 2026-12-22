import { existsSync, readFileSync } from 'node:fs';
import { LOCALES } from '@/lib/i18n/config';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { route, shellRefresh, workerUrl } from './route';

const at = (p: string) => new URL(p, 'http://localhost:3000');

describe('route', () => {
  beforeAll(() => vi.stubGlobal('location', { origin: 'http://localhost:3000' }));

  it('bypasses the API, other origins, non-GET and the worker itself', () => {
    expect(route(at('/api/explorer'), 'GET', 'cors')).toBe('bypass');
    expect(route(at('/api/explorer'), 'GET', 'navigate')).toBe('bypass');
    expect(route(new URL('https://lichess.org/api/games/user/x'), 'GET', 'cors')).toBe('bypass');
    expect(route(new URL('https://lichess.org/'), 'GET', 'navigate')).toBe('bypass');
    expect(route(at('/puzzles/mix/1500.json'), 'POST', 'cors')).toBe('bypass');
    expect(route(at('/sw.js'), 'GET', 'no-cors')).toBe('bypass');
  });

  it('serves static assets and data files cache-first', () => {
    expect(route(at('/_next/static/chunks/x.js'), 'GET', 'no-cors')).toBe('cache-first');
    expect(route(at('/puzzles/mix/1500.json'), 'GET', 'cors')).toBe('cache-first');
    expect(route(at('/puzzles/fork/1200.json'), 'GET', 'cors')).toBe('cache-first');
    expect(route(at('/engine/stockfish-19-lite.wasm'), 'GET', 'cors')).toBe('cache-first');
  });

  it('fetches the small mutable data files network first', () => {
    expect(route(at('/puzzles/index.json'), 'GET', 'cors')).toBe('network-first');
    expect(route(at('/memory/real.json'), 'GET', 'cors')).toBe('network-first');
    expect(route(at('/masters/classics.json'), 'GET', 'cors')).toBe('network-first');
    expect(route(at('/masters/lessons/opera.en.json'), 'GET', 'cors')).toBe('network-first');
    // the lesson's page lives under the same path: Next's data for it must never be kept and served as the page
    expect(route(at('/masters/lessons/opera?_rsc=1'), 'GET', 'cors')).toBe('bypass');
    expect(route(at('/masters/lessons/opera'), 'GET', 'navigate')).toBe(route(at('/masters'), 'GET', 'navigate'));
  });

  it('sends page navigations to the network first', () => {
    expect(route(at('/puzzles/rated'), 'GET', 'navigate')).toBe('network-first');
    expect(route(at('/'), 'GET', 'navigate')).toBe('network-first');
  });

  it('bypasses everything else, including RSC fetches of page routes', () => {
    expect(route(at('/puzzles/rated'), 'GET', 'cors')).toBe('bypass');
    expect(route(at('/icon/192'), 'GET', 'no-cors')).toBe('bypass');
  });

  it('leaves a malformed address to the browser, so a host error never shows the offline page', () => {
    expect(route(at('/homework/%'), 'GET', 'navigate')).toBe('bypass');
    expect(route(at('/games/a%zz'), 'GET', 'navigate')).toBe('bypass');
    expect(route(at('/games/lichess%3Aabc'), 'GET', 'navigate')).toBe('network-first');
  });

  it('matches the copies in public/sw.js', () => {
    const ts = readFileSync(new URL('./route.ts', import.meta.url), 'utf8');
    const js = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
    for (const name of ['route', 'shellRefresh']) {
      const body = (src: string) => {
        const m = src.match(new RegExp(`// BEGIN ${name}[\\s\\S]*?\\)[^{]*\\{([\\s\\S]*)\\}\\s*// END ${name}`));
        expect(m, name).not.toBeNull();
        return m![1].replace(/\s+/g, ' ').trim();
      };
      expect(body(js), name).toBe(body(ts));
    }
  });

  it('refreshes the offline game shell from a game page, or refetches it after a deploy', () => {
    const L = [...LOCALES];
    expect(shellRefresh('/games/lichess%3Aabc', false, L)).toBe('response');
    expect(shellRefresh('/es/games/x', false, L)).toBe('response');
    expect(shellRefresh('/games/_', false, L)).toBeNull(); // the shell itself is cached as the page
    expect(shellRefresh('/games', false, L)).toBeNull();
    expect(shellRefresh('/de/puzzles', false, L)).toBeNull();
    expect(shellRefresh('/de/puzzles', true, L)).toBe('fetch');
    expect(shellRefresh('/games/x/extra', false, L)).toBeNull();
  });

  it('keeps the installed worker on a language switch; a first visit registers its own language', () => {
    expect(workerUrl('https://x.test/sw.js?locale=de', 'es')).toBe('https://x.test/sw.js?locale=de');
    expect(workerUrl(undefined, 'es')).toBe('/sw.js?locale=es');
  });

  it('public/sw.js precaches only pages that exist, in the registering locale, with the game list, a game shell and /offline in every locale', () => {
    const js = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');
    expect(JSON.parse(js.match(/const LOCALES = (\[.*\]);/)![1].replace(/'/g, '"'))).toEqual([...LOCALES]);
    expect(js).toMatch(/const PRECACHE_PAGES = \[\.\.\.PAGE_PATHS, GAME_SHELL\]\.map\(\(p\) => inLocale\(LOCALE, p\)\)\s*\.concat\(LOCALES\.filter\(\(l\) => l !== LOCALE\)\.map\(\(l\) => inLocale\(l, '\/offline'\)\)\);/);
    expect(js).toContain("const GAME_SHELL = '/games/_';");
    expect(existsSync(new URL('../../app/[locale]/games/[id]/page.tsx', import.meta.url))).toBe(true);
    const paths: string[] = JSON.parse(js.match(/const PAGE_PATHS = (\[[\s\S]*?\]);/)![1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
    expect(paths).toContain('/games');
    // these need the network anyway (the tablebase, the explorer)
    expect(paths).not.toContain('/puzzles/endgames');
    expect(paths).not.toContain('/puzzles/repertoire/gaps');
    for (const p of paths) {
      const dir = p === '/' ? '' : p.startsWith('/puzzles/') && !existsSync(new URL(`../../app/[locale]${p}/page.tsx`, import.meta.url)) ? '/puzzles/[mode]' : p;
      expect(existsSync(new URL(`../../app/[locale]${dir}/page.tsx`, import.meta.url)), p).toBe(true);
    }
  });
});
