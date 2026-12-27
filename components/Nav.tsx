'use client';

import { MARK } from '@/lib/pwa/icon-art';
import Link from '@/components/LocaleLink';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import QueueStatus from '@/components/QueueStatus';
import { useT } from '@/components/i18n/I18nProvider';
import { splitLocale } from '@/lib/i18n/config';
import type { MsgKey } from '@/lib/i18n/t';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { setSolo } from '@/lib/solo';

type Group = { key: MsgKey; links: readonly (readonly [string, MsgKey])[] };
const SIDE: (readonly [string, MsgKey])[] = [['/blindfold', 'nav.blindfold'], ['/memory', 'nav.memory']];

// Grouped as the daily loop runs: today, review your games, train, check progress (the profile and the weekly report);
// study tools after. Import is setup (the home page fetches new games in one click), so it sits with Settings.
// D13: the bar is the hall's green, one line at every width: the brand, the five pages of the daily loop (from lg up),
// the analysis queue and the Index button; the Index lists every group in a panel under it. At the strong level (V24) the side tools (memory, blindfold, masters) join Import
// under "More". The guide (how the pages connect) is under Start, and the chess words close it, at every level.
const MAIN: (readonly [string, MsgKey])[] = [['/', 'nav.today'], ['/games', 'nav.games'], ['/plan', 'nav.plan'], ['/puzzles', 'nav.puzzles'], ['/profile', 'nav.profile']];
const groups = (strong: boolean): Group[] => [
  { key: 'nav.group.start', links: [['/', 'nav.home'], ['/overview', 'nav.overview'], ['/guide', 'nav.guide']] },
  { key: 'nav.group.review', links: [['/games', 'nav.games'], ['/wall', 'wall.title'], ['/prep', 'nav.prep']] },
  { key: 'nav.group.train', links: [...(strong ? [] : [['/otto', 'otto.nav'] as const]), ['/due', 'nav.due'], ['/puzzles', 'nav.puzzles'], ['/openings/play', 'nav.play'], ...(strong ? [] : SIDE)] },
  { key: 'nav.group.progress', links: [['/plan', 'nav.plan'], ['/profile', 'nav.profile'], ['/report', 'nav.report']] },
  { key: 'nav.group.study', links: [['/learn', 'learn.lessons.title'], ['/openings', 'nav.openings'], ['/puzzles/repertoire', 'nav.repertoire'], ...(strong ? [] : [['/masters', 'nav.masters'] as const])] },
  // every column has its heading, so all the first links sit on one line
  { key: 'nav.group.more', links: [...(strong ? [['/memory', 'nav.memory'], ['/blindfold', 'nav.blindfold'], ['/masters', 'nav.masters'], ['/otto', 'otto.nav']] as const : []),
    ['/import', 'nav.import'], ['/settings', 'nav.settings'], ['/homework', 'homework.title'], ['/learn#glossary', 'footer.learn']] },
];

// The review queue's size beside "Due today", read again a moment after each page change (work there lowers it).
// Loaded on demand, so the queue's code stays out of every page's first load.
// lib/plan/due.ts keeps the total until the data changes. On /due itself the queue shows its own count: no recount there.
function useDue(path: string | null): number {
  const [due, setDue] = useState(0);
  const onQueue = !!path && splitLocale(path)[1] === '/due';
  useEffect(() => {
    if (onQueue) return;
    let alive = true;
    const timer = setTimeout(() => {
      void import('@/lib/plan/due').then(({ dueTotal }) => dueTotal()).then((n) => alive && setDue(n), () => {});
    }, 1000);
    return () => { alive = false; clearTimeout(timer); };
  }, [path, onQueue]);
  return due;
}

// The brand mark (lib/pwa/icon-art.tsx).
const Mark = () => (
  <svg aria-hidden="true" width="30" height="30" viewBox="0 1 64 63" className="shrink-0">
    <path d={MARK.bubble} fill="#ffd91a" stroke="#14110f" strokeWidth="5" strokeLinejoin="round" /><path d={MARK.pawn} fill="#14110f" />
  </svg>
);

const Chevron = ({ up }: { up: boolean }) => (
  <svg aria-hidden="true" viewBox="0 0 12 12" className={`size-3 ${up ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 4.5l4 4 4-4" /></svg>
);

const row = (on: boolean) =>
  `flex min-h-11 items-center px-3 no-underline transition-colors duration-150 hover:bg-surface-2 hover:text-ink ${on ? 'bg-surface-2 font-semibold text-ink' : 'text-ink-soft'}`;

// usePathname() is request data for dynamic routes, so the layout renders <Nav> in a Suspense
// boundary with <NavBar path={null} /> (no current item) as the static shell.
export default function Nav() {
  const path = usePathname();
  useEffect(() => () => setSolo(false), [path]); // focus mode belongs to the page it was started on
  return <NavBar path={path} due={useDue(path)} />;
}

export function NavBar({ path, due = 0 }: { path: string | null; due?: number }) {
  const t = useT();
  const GROUPS = groups(usePrefs().level === 'strong');
  const here = path && splitLocale(path)[1];
  const under = (href: string) => (href === '/' ? here === '/' : here === href || !!here?.startsWith(href + '/'));
  // the deepest link that holds the page: on /puzzles/repertoire that is Your repertoire, not Puzzles
  const hrefs = GROUPS.flatMap((g) => g.links.map(([h]) => h));
  const active = (href: string) => under(href) && !hrefs.some((h) => h.length > href.length && h.startsWith(href) && under(h));
  // the Index stays open only on the page it was opened on: any route change closes it
  const [opened, setOpened] = useState<readonly [string, string] | null>(null);
  const which = opened && opened[0] === (path ?? '') ? opened[1] : null; // '' : the static shell, which has no path
  const open = (w: string | null) => setOpened(w ? [path ?? '', w] : null);
  const nav = useRef<HTMLElement>(null);
  // a press anywhere outside the bar closes it
  useEffect(() => {
    if (!which) return;
    const away = (e: PointerEvent) => { if (!nav.current?.contains(e.target as Node)) setOpened(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [which]);
  // opening the Index moves focus into it, on the current page (or the first link); Escape closes and goes back
  const list = useRef<HTMLDivElement>(null);
  const toggleMenu = () => {
    open(which === 'menu' ? null : 'menu');
    if (which !== 'menu') requestAnimationFrame(() => (list.current?.querySelector<HTMLElement>('[aria-current]') ?? list.current?.querySelector<HTMLElement>('a'))?.focus());
  };
  const close = () => { setOpened(null); if (which) document.getElementById(`nav-btn-${which}`)?.focus(); };
  // how many positions are due, in words, where the bar has room for them; under lg a dot says the Index holds something,
  // and the count stands there beside "Due today". On /due the page shows its own count
  const words = due > 0 && here !== '/due';

  return (
    <nav
      ref={nav}
      aria-label={t('nav.label')}
      onKeyDown={(e) => { if (which && e.key === 'Escape') close(); }}
      // Tab out of the bar closes what is open; a null relatedTarget (a click on plain text, Safari's unfocused links) does not
      onBlur={(e) => { if (which && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpened(null); }}
      className="site-nav sticky top-0 z-30 bg-hall text-on-hall"
    >
      <div className="flex min-h-14 flex-wrap items-center gap-x-4 px-4 sm:px-6 lg:px-10">
        {/* the name starts with the visible text (WCAG label-in-name): "Takeback, home"; an sr-only span would join as "Takeback , home" */}
        <Link href="/" aria-label={`Takeback${t('nav.homeSuffix')}`} className="me-4 inline-flex min-h-11 shrink-0 items-center gap-2.5 font-display text-[1.875rem] font-bold leading-none text-on-hall no-underline hover:text-on-hall">
          <Mark />Takeback
        </Link>
        {/* someone new gets Otto's comic and one door to all the rest: no menu, no pages of the daily loop (globals.css .nav-visit) */}
        <p className="nav-visit ms-auto text-on-hall [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center [&>a]:font-semibold [&>a]:text-on-hall [&>a]:no-underline [&>a]:hover:underline">
          <Link href="/more">{t('otto.else')}</Link>
        </p>
        <ul className="nav-days hidden items-center gap-x-1 lg:flex">
          {MAIN.map(([href, key]) => (
            <li key={href}>
              {/* the report is a profile tab, so the bar marks Profile there */}
              <Link href={href} aria-current={under(href) || (href === '/profile' && under('/report')) ? 'page' : undefined}
                className="inline-flex min-h-11 items-center px-3 font-semibold text-on-hall no-underline decoration-now decoration-[3px] underline-offset-[10px] hover:text-on-hall hover:underline aria-[current]:underline">
                {t(key)}
              </Link>
            </li>
          ))}
        </ul>
        <span className="min-w-0 text-end empty:hidden max-lg:order-last max-lg:basis-full max-lg:pb-2 max-lg:text-start lg:ms-auto"><QueueStatus /></span>
        {/* D12: one line at every width; the Index button opens every group in a panel under the bar */}
        {words && <Link href="/due" data-testid="nav-due-link" className="ms-auto hidden min-h-11 items-center px-2 font-semibold text-on-hall no-underline hover:text-on-hall hover:underline lg:inline-flex">{t('due.count', { count: due })}</Link>}
        <button id="nav-btn-menu" type="button" aria-label={due > 0 ? `${t('nav.menu')}, ${t('nav.due')}: ${due}` : undefined} onClick={toggleMenu} aria-expanded={which === 'menu'} aria-controls="nav-index"
          className={`${words ? 'max-lg:ms-auto' : 'ms-auto'} inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 font-semibold text-on-hall transition-colors duration-150 hover:bg-[color-mix(in_srgb,var(--on-hall)_14%,transparent)]`}>
          {t('nav.menu')}{words && <span aria-hidden="true" className="size-2 rounded-full bg-current lg:hidden" />}<Chevron up={which === 'menu'} />
        </button>
      </div>
      <div id="nav-index" ref={list} hidden={which !== 'menu'} className="max-h-[calc(100svh-3.5rem)] overflow-y-auto border-b-[1.5px] border-ink bg-surface px-1 py-2 text-ink sm:px-3 lg:px-7">
        {/* six groups: two, three or six to a row, never a row with one left over */}
        <div className="grid max-w-[88rem] grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 xl:gap-x-4">
        {GROUPS.map((g, gi) => (
          <div key={gi} className="min-w-0 py-1.5" role="group" aria-labelledby={`nav-index-${gi}`}>
            <p id={`nav-index-${gi}`} className="mx-3 mb-1 border-b-[1.5px] border-ink pb-1 font-bold">{t(g.key)}</p>
            <ul>
              {g.links.map(([href, key]) => (
                <li key={href}>
                  <Link href={href} onClick={() => setOpened(null)} aria-current={active(href) ? 'page' : undefined}
                    className={`${row(active(href))} rounded-md`}>
                    {t(key)}
                    {href === '/due' && due > 0 && <span data-testid="nav-due" className="ms-1.5 text-sm tabular-nums">{due}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
        </div>
      </div>
    </nav>
  );
}
