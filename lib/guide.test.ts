import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MESSAGES } from '@/lib/i18n/messages';
import { FIRST_WEEK } from './firstWeek';
import { GAME_LESSONS } from './masters/lessons';
import { LOOP, QUESTIONS, type Feature } from './guide';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const APP = join(ROOT, 'app', '[locale]');
const files = (dir: string, name: RegExp): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? files(p, name) : name.test(f) ? [p] : [];
});
const features: Feature[] = LOOP.flatMap((s) => s.groups.flatMap((g) => [...g.features]));
const linked = features.filter((f) => f.href !== undefined);
const pathOf = (href: string) => href.replace(/[#?].*$/, '');
// the pages app/[locale]/puzzles/[mode] serves
const MODES: string[] = JSON.parse(readFileSync(join(APP, 'puzzles', '[mode]', 'page.tsx'), 'utf8').match(/const MODES = (\[[^\]]*\])/)![1].replace(/'/g, '"'));
const isPage = (route: string) => existsSync(join(APP, route, 'page.tsx')) || MODES.some((m) => route === `/puzzles/${m}`) || GAME_LESSONS.some((l) => route === `/masters/lessons/${l}`);
// every page with an address of its own (no [param] in it), as a route
const PAGES = [
  ...files(APP, /^page\.tsx$/).map((p) => p.slice(APP.length, -'page.tsx'.length).replace(/\\/g, '/').replace(/(.)\/$/, '$1')).filter((r) => !r.includes('[')),
  ...MODES.map((m) => `/puzzles/${m}`),
];
// pages the loop leaves out, and why
const OUTSIDE = [
  '/guide', // the guide itself
  '/about', // reference: method, sources, licences, privacy
  '/offline', // the service worker's fallback
  '/feedback', // the footer's link for testers
  '/blindfold/play', // opened from a blindfold level
  '/openings/basics', // the first thing on Openings
  '/otto', // the first page for someone new, before any loop
  '/more', // what the front page's one door opens: the whole app, introduced
  '/puzzles/homework', // opened from a homework set
  '/plan/run', // the session, started from the Plan page
  '/puzzles/theme', // needs a theme: the "By theme" row goes to the picker on the Puzzles page
];

describe('the guide loop', () => {
  it('has six steps, each with a name and a lead, and a head for every group but the first', () => {
    expect(LOOP.map((s) => s.id)).toEqual(['games', 'review', 'today', 'train', 'due', 'check']);
    const keys = LOOP.flatMap((s) => [`guide.step.${s.id}`, `guide.step.${s.id}.text`, ...s.groups.filter((g) => g.id !== 'main').map((g) => `guide.group.${g.id}`)]);
    expect(keys.filter((k) => !(k in MESSAGES.en))).toEqual([]);
  });

  it('names and describes every row with a plain English message', () => {
    const en: Partial<Record<string, string>> = MESSAGES.en;
    // a message with a {variable} or a <tag> would show them raw: the page prints these as they are
    expect(features.flatMap((f) => [f.name, f.text]).filter((k) => !en[k] || /[{<]/.test(en[k]!))).toEqual([]);
  });

  it('links only to pages that exist, and to anchors that are in the code', () => {
    expect(PAGES).toContain('/'); // the walk found the pages
    expect(linked.filter((f) => !isPage(pathOf(f.href!)) || (f.page !== undefined && !isPage(f.page))).map((f) => f.id)).toEqual([]);
    expect(FIRST_WEEK.filter((w) => !isPage(pathOf(w.href))).map((w) => w.id)).toEqual([]);
    expect(QUESTIONS.filter((q) => !isPage(q.href)).map((q) => q.id)).toEqual([]);
    const src = [...files(join(ROOT, 'app'), /\.tsx$/), ...files(join(ROOT, 'components'), /\.tsx$/)].map((p) => readFileSync(p, 'utf8')).join('\n');
    const anchors = [...linked.map((f) => f.href!), ...FIRST_WEEK.map((w) => w.href)].filter((h) => h.includes('#')).map((h) => h.slice(h.indexOf('#') + 1));
    // an id in the markup, or a group's id in a page's data (the puzzles' board list renders each group's tbody with it)
    expect(anchors.filter((a) => !src.includes(`id="${a}"`) && !src.includes(`id: '${a}'`))).toEqual([]);
  });

  it('has the words of every first-week step and question in every language', () => {
    const keys = [...FIRST_WEEK.flatMap((w) => [`guide.week.${w.id}`, `guide.why.${w.id}`, `guide.do.${w.id}`]), ...QUESTIONS.flatMap((q) => [`guide.q.${q.id}`, `guide.q.${q.id}.text`])];
    for (const m of Object.values(MESSAGES)) expect(keys.filter((k) => !(k in m))).toEqual([]);
  });

  it('places each page once', () => {
    const ids = features.map((f) => f.id), places = linked.map((f) => f.page ?? f.href!);
    expect(ids.filter((x, i) => ids.indexOf(x) !== i)).toEqual([]);
    expect(places.filter((x, i) => places.indexOf(x) !== i)).toEqual([]);
  });

  it('has every link of the Index', () => {
    const index = [...readFileSync(join(ROOT, 'components', 'Nav.tsx'), 'utf8').matchAll(/\['(\/[^']*)', 'nav\./g)].map((m) => m[1]);
    expect(index).toContain('/guide');
    expect(index.length).toBeGreaterThan(15);
    const placed = new Set(linked.map((f) => pathOf(f.href!)));
    expect(index.filter((h) => h !== '/guide' && !placed.has(h))).toEqual([]);
  });

  it('places every page of the app, or names it as outside the loop', () => {
    const placed = new Set(linked.flatMap((f) => [pathOf(f.href!), ...(f.page ? [f.page] : [])]));
    expect(PAGES.filter((p) => !placed.has(p) && !OUTSIDE.includes(p))).toEqual([]);
    expect(OUTSIDE.filter((p) => !PAGES.includes(p) || placed.has(p))).toEqual([]); // the list names real pages only
  });
});
