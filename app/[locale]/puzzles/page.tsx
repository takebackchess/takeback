'use client';

import { useEffect, useState, type ReactNode } from 'react';
import type { Tag } from '@/lib/analysis/tags';
import { dueCards } from '@/lib/srs';
import { peekPuzzle } from '@/lib/puzzles/next';
import { getRating, type PuzzleRating } from '@/lib/puzzles/rating';
import { loadTargets } from '@/lib/skillRecord';
import { db } from '@/lib/db';
import { hubCounts, type Count, type Counts, type Drill } from '@/lib/puzzles/ready';
import { listHomework, removeHomework, summary, type HomeworkSet } from '@/lib/share/sets';
import { dueDay } from '@/lib/share/homework';
import type { AttemptRow, MistakeRow, PuzzleRunRow } from '@/lib/types';
import { Button, ButtonLink, SectionHead } from '@/components/ui';
import { PageHeader } from '@/components/ui/PageHeader';
import { COL_HEAD, GroupRow, ROW, ROW_CELLS, ROW_FIGURE, ROW_LINK, Sheet } from '@/components/ui/Sheet';
import Link from '@/components/LocaleLink';
import NextBoard, { shownOf, type Shown } from '@/components/puzzle/NextBoard';
import { PanelArt } from '@/components/comic/Panel';
import { DOORS } from '@/lib/comic/heads';
import OfflinePuzzles from '@/components/puzzle/OfflinePuzzles';
import PatternPicker from '@/components/puzzle/PatternPicker';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import type { MsgKey } from '@/lib/i18n/t';
import CoachTip from '@/components/coach/CoachTip';
import { usePrefs } from '@/components/prefs/PrefsProvider';

type Data = { rating: PuzzleRating; tags: Tag[]; themes: string[]; due: number; card?: MistakeRow; homework: HomeworkSet[]; games: number;
  tries: Map<string, AttemptRow>; runs: Map<string, PuzzleRunRow>; waits: string[] };

const RUNS = ['streak', 'storm', 'race'] as const;
// "Last time" reads the newest attempts only: a drill not tried among them shows nothing there
const RECENT = 500;
// the drills that waited for games on the last visit: at their group's foot from the first paint, so no row moves when the counts arrive
const WAITS_KEY = 'blindspot:hubWaits';
const lastWaits = () => { try { return (localStorage.getItem(WAITS_KEY) ?? '').split(','); } catch { return []; } };

async function load(): Promise<Data> {
  const now = Date.now();
  const [rating, targets, runs, due, homework, games, recent] = await Promise.all([getRating(), loadTargets(), db.puzzleRuns.toArray(), dueCards(now), listHomework(), db.games.count(),
    db.puzzleAttempts.orderBy('at').reverse().limit(RECENT).toArray()]);
  const newest = <R extends { mode: string; at: number }>(rows: R[]) => {
    const m = new Map<string, R>();
    for (const r of rows) if (!m.has(r.mode) || m.get(r.mode)!.at < r.at) m.set(r.mode, r);
    return m;
  };
  return { rating, ...targets, due: due.length, card: due[0]?.mistake, homework, games, tries: newest(recent), runs: newest(runs), waits: lastWaits() };
}

// once the browser is idle (Safari has no requestIdleCallback: a short timeout there)
const whenIdle = (f: () => void) => {
  if (typeof requestIdleCallback === 'function') { const id = requestIdleCallback(f, { timeout: 2000 }); return () => cancelIdleCallback(id); }
  const id = setTimeout(f, 200);
  return () => clearTimeout(id);
};

const MAIN = 'px-4 pb-16 pt-6 sm:px-6 sm:pt-8';
// the name and its one line share a cell: side by side on a wide screen, the line under the name below that
const NAMED = 'lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:items-baseline lg:gap-x-4';

/** The one thing to do now: cards that are due, else puzzles on what your games miss, else puzzles at your level. The
 *  board beside it holds the very position its button opens (lib/puzzles/next.ts keeps the puzzle). */
function First({ due, card, tags, themes }: Pick<Data, 'due' | 'card' | 'tags' | 'themes'>) {
  const t = useT();
  const mode = due ? 'mistakes' : themes.length ? 'targeted' : 'rated';
  const [at, setAt] = useState<Shown>();
  const pool = mode === 'targeted' ? themes.join() : 'mix';
  useEffect(() => {
    if (mode === 'mistakes') return;
    let alive = true;
    peekPuzzle(mode, pool.split(',')).then((p) => alive && p && setAt(shownOf(p)), () => {}); // no puzzle file: the drill's page says why
    return () => { alive = false; };
  }, [mode, pool]);
  return (
    <section aria-labelledby="first-h" data-testid="first-drill" className="c-boxed grid gap-x-10 gap-y-3 sm:grid-cols-[18rem_minmax(0,1fr)] sm:items-center">
      <NextBoard at={mode === 'mistakes' ? card && { fen: card.fen } : at} href={`/puzzles/${mode}`} className="max-sm:w-64" />
      <div className="max-sm:order-first sm:pb-6">
        <h2 id="first-h" className="font-display text-[2rem] leading-[2.125rem] font-bold text-balance sm:text-headline sm:leading-[1.08]">
          {mode === 'mistakes' ? t('puzzles.first.mistakes', { count: due }) : t(`puzzles.first.${mode}`)}
        </h2>
        <p className="mt-3 max-w-[36rem] text-ink-soft">
          {mode === 'targeted' ? t('puzzles.first.targeted.why', { tags: tags.map((x) => t(`tag.${x}`)).join(', ') }) : t(`puzzles.first.${mode}.why`)}
        </p>
        <ButtonLink variant="primary" href={`/puzzles/${mode}`} className="mt-4 max-sm:hidden">{t('puzzles.first.start')}</ButtonLink>
      </div>
      <ButtonLink variant="primary" href={`/puzzles/${mode}`} className="sm:hidden">{t('puzzles.first.start')}</ButtonLink>
    </section>
  );
}

/** One row of the board list. A drill with nothing ready has no link; one that needs more games waits at its group's foot. */
type Line = { key: string; name: ReactNode; brief: ReactNode; href?: string; ready?: ReactNode; readyId?: string; last?: ReactNode; waits?: boolean; n?: number; extra?: ReactNode };
type Group = { id: string; title: string; rows: Line[] };

export default function PuzzlesPage() {
  const t = useT();
  const fmt = useFormat();
  const { level, loaded } = usePrefs();
  const strong = level === 'strong';
  const [data, setData] = useState<Data | null>(null);
  const [ready, setReady] = useState<Partial<Counts>>({});
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    load().then((d) => alive && setData(d), (e) => alive && setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t]);
  // the counts come in once the hub is on screen and the browser idle (lib/puzzles/ready.ts keeps them until the data
  // changes); if they fail, the drills just show no count
  const shown = data !== null;
  useEffect(() => {
    if (!shown) return;
    let alive = true;
    const cancel = whenIdle(() => void hubCounts().then((c) => {
      try { localStorage.setItem(WAITS_KEY, Object.entries(c).filter(([, x]) => !x.n && x.why === 'importMore').map(([d]) => d).join()); } catch { /* storage blocked */ }
      if (alive) setReady(c);
    }, () => {}));
    return () => { alive = false; cancel(); };
  }, [shown]);

  // a link into a part of the page (#theme, #think): the part is there only now, and a goal it names opens
  useEffect(() => {
    if (!shown || !loaded) return;
    const el = location.hash && document.getElementById(location.hash.slice(1));
    if (!el) return;
    if (el instanceof HTMLDetailsElement) el.open = true;
    (el.querySelector(':scope > summary') ?? el).scrollIntoView(); // a door has no box of its own (comic.css .c-doors)
  }, [shown, loaded]);

  const title = <PageHeader id="puzzles-h" art="puzzles" title={t('puzzles.title')} />;
  if (error) return <main className={MAIN}>{title}<p role="alert" className="mt-6">{error}</p></main>;
  if (!data || !loaded) return <main className={MAIN}>{title}<p className="mt-6">{t('puzzles.loading')}</p></main>; // prefs too: a strong player never sees the club hub flash first
  const { rating, tags, themes, due, card, homework, games: imported, tries, runs } = data;

  const figure = (x: ReactNode, id?: string, tone = '') => <span data-testid={id} className={`${ROW_FIGURE} ${tone}`}>{x}</span>;
  const note = (x: ReactNode) => <span className="whitespace-nowrap text-xs text-ink-soft">{x}</span>;
  // why a drill isn't ready: on a phone it wraps in a narrow column and leaves the drill's line its room
  const reason = (x: ReactNode) => <span className="text-xs text-ink-soft max-sm:inline-block max-sm:w-20 sm:whitespace-nowrap">{x}</span>;
  const why = (w: Count['why']) => reason(t(w === 'importMore' ? 'puzzles.why.needsGames' : `puzzles.why.${w}`));
  // your last try: a 1 found, a red 0 missed, and its day
  const lastTry = (mode: string) => {
    const a = tries.get(mode);
    return a && <span className="whitespace-nowrap">
      {figure(a.solved ? 1 : 0, undefined, a.solved ? '' : 'text-danger')}<span className="sr-only"> {t(`home.session.verdict.${a.solved ? 'found' : 'missed'}`)}</span> {note(fmt.day(a.at))}
    </span>;
  };
  const own = (d: Drill, name: string, brief: MsgKey, href = `/puzzles/${d}`): Line => {
    const c = ready[d];
    const off = !!c && c.n === 0 && c.why !== 'unchecked';
    return { key: d, name, brief: t(brief), href: off ? undefined : href, waits: off && c.why === 'importMore', n: c?.n, readyId: `ready-${d}`,
      ready: c && (c.n ? figure(d === 'repertoire' ? t('puzzles.due', { count: c.n }) : c.n) : why(c.why)), last: lastTry(d === 'gaps' ? '' : d) };
  };
  const run = (m: (typeof RUNS)[number]): Line => {
    const r = runs.get(m);
    return { key: m, name: t(`puzzles.runName.${m}`), brief: t(`puzzles.runLine.${m}`), href: `/puzzles/${m}`,
      last: <span className="whitespace-nowrap">{figure(r?.score, `last-${m}`)} {r && note(fmt.day(r.at))}</span> };
  };

  const homeworkRows: Line[] = homework.map((h) => {
    const s = summary(h);
    return { key: h.id, name: <bdi>{h.title}</bdi>, href: `/puzzles/homework?set=${encodeURIComponent(h.id)}`,
      brief: <><span data-testid="homework-progress">{t('shared.homeworkLine', { firstTry: s.firstTry, solved: s.solved, total: s.total })}</span>{h.due && <>{' '}{note(t('puzzles.homeworkDue', { date: fmt.day(dueDay(h.due)) }))}</>}</>,
      extra: <span className="relative z-10 ms-3"><Button variant="quiet" className="text-danger" onClick={() => {
        if (!window.confirm(t('homework.removeConfirm', { title: h.title }))) return;
        void removeHomework(h.id).then(() => setData((d) => d && { ...d, homework: d.homework.filter((x) => x.id !== h.id) }), () => {});
      }}>{t('homework.remove')}<span className="sr-only"> {h.title}</span></Button></span> };
  });
  // Every drill, by what you want to work on. A beginner picks a goal and sees its few drills; a strong player gets the
  // same groups as one numbered sheet, their own games first.
  const groups: Group[] = [
    { id: 'general', title: t('puzzles.goal.general'), rows: [
      { key: 'rated', name: t('puzzles.rated'), brief: t('puzzles.brief.rated'), href: '/puzzles/rated',
        last: <span className="whitespace-nowrap">{figure(<bdi>{rating.rating}</bdi>)} {note(t('puzzles.lastRating'))}</span> },
      { key: 'targeted', name: t('puzzles.targeted'), href: '/puzzles/targeted', last: lastTry('targeted'),
        brief: tags.length ? t('puzzles.training', { tags: tags.map((x) => t(`tag.${x}`)).join(', ') }) : t('puzzles.targetedLine'),
        ready: !tags.length && reason(t('puzzles.notEnoughData')) },
      { key: 'theme', name: t('puzzles.byTheme'), brief: t('puzzles.themeLine'), href: '/puzzles#theme', last: lastTry('theme') },
      { key: 'cycle', name: t('puzzles.cycle'), brief: t('puzzles.brief.cycle'), href: '/puzzles/cycle' },
    ] },
    { id: 'games', title: t('puzzles.goal.games'), rows: [
      // the due count is shown here, on the drill it belongs to; with no games at all, mistakes wait for them too
      { key: 'mistakes', name: t('puzzles.mistakes'), brief: t('puzzles.brief.mistakes'), href: due ? '/puzzles/mistakes' : undefined, waits: !imported,
        readyId: 'mistakes-due', n: due, ready: imported ? figure(t('puzzles.due', { count: due }), undefined, due ? '' : 'text-ink-soft') : why('importMore'), last: lastTry('mistakes') },
      own('critical', t('puzzles.critical'), 'puzzles.brief.critical'),
      own('playout', t('puzzles.playout'), 'puzzles.brief.playout'),
    ] },
    { id: 'think', title: t('puzzles.goal.think'), rows: [
      own('threat', t('puzzles.threat'), 'puzzles.brief.threat'),
      own('compare', t('puzzles.compare'), 'puzzles.brief.compare'),
      own('judge', t('puzzles.judge'), 'puzzles.brief.judge'),
      own('positional', t('puzzles.positional'), 'puzzles.brief.positional'),
      own('defence', t('puzzles.defence'), 'puzzles.brief.defence'),
      own('deep', t('puzzles.deep'), 'puzzles.brief.deep'),
    ] },
    { id: 'rep', title: t('puzzles.goal.rep'), rows: [
      own('endgames', t('puzzles.endgames'), 'puzzles.brief.endgames'),
      own('repertoire', t('puzzles.rep'), 'puzzles.brief.repertoire'),
      own('gaps', t('puzzles.gaps.title'), 'puzzles.brief.gaps', '/puzzles/repertoire/gaps'),
    ] },
    { id: 'quick', title: t('puzzles.goal.quick'), rows: [
      ...RUNS.map(run),
      own('clock', t('puzzles.clock'), 'puzzles.brief.clock'),
    ] },
  ];
  if (strong) groups.push(groups.shift()!);
  // "Last time" shows once a row has a day in it: a run, or a try of a drill listed here
  const dated = runs.size > 0 || groups.some((g) => g.rows.some((r) => r.last && r.key !== 'rated' && !RUNS.some((m) => m === r.key)));
  const waits = (r: Line) => r.waits || (!Object.keys(ready).length && data.waits.includes(r.key));
  const waiting = groups.reduce((n, g) => n + g.rows.filter(waits).length, 0);
  // what waits for more games goes to its group's foot; the rows are numbered down the whole sheet
  const sheet = groups.map((g) => ({ ...g, rows: [...g.rows.filter((r) => !waits(r)), ...g.rows.filter(waits)] }));
  const first = sheet.map((_, i) => sheet.slice(0, i).reduce((n, g) => n + g.rows.length, 1));

  const row = (r: Line, no?: number) => (
    <tr key={r.key} className={r.href ? ROW : `${ROW_CELLS} text-ink-soft`}>
      <td className={`${ROW_FIGURE} w-10 text-ink-soft max-sm:hidden`}>{no}</td>
      {/* on a phone the cell takes what the figure leaves (max-w-0), and its brief wraps there */}
      <td className="max-sm:w-full max-sm:max-w-0 max-sm:!ps-0">
        <span className={NAMED}>
          {r.href ? <Link className={ROW_LINK} href={r.href}>{r.name}</Link> : <span className="font-bold">{r.name}</span>}
          <span className="block text-sm"><span className="max-sm:block">{r.brief}</span>{r.extra && <> {r.extra}</>}</span>
        </span>
      </td>
      {/* with "Last time" hidden, the rating stands in Rated's empty Ready cell, and Ready closes the row */}
      <td data-testid={r.readyId} className={`text-end ${dated ? 'max-md:!pe-0' : '!pe-0'}`}>{r.key === 'rated' && !dated ? r.last : r.ready}</td>
      {/* hidden, not dropped: its cells keep their test ids */}
      <td className={`text-end ${dated ? 'max-md:hidden' : 'hidden'}`}>{r.key === 'rated' && !dated ? null : r.last}</td>
    </tr>
  );

  const table = (labelledby: string, list: { id: string; title: string; rows: Line[] }[], ids: boolean) => (
    <Sheet aria-labelledby={labelledby}>
      <thead><tr>
        <th scope="col" className={`${COL_HEAD} text-start max-sm:hidden`}>{t('puzzles.col.no')}</th>
        <th scope="col" className={`${COL_HEAD} text-start max-sm:!ps-0`}><span className={NAMED}><span>{t('puzzles.col.drill')}</span><span className="max-lg:hidden">{t('puzzles.col.what')}</span></span></th>
        <th scope="col" className={`${COL_HEAD} text-end sm:w-36 ${dated ? 'max-md:!pe-0' : '!pe-0'}`}>{t('puzzles.col.ready')}</th>
        <th scope="col" className={`${COL_HEAD} w-36 text-end ${dated ? 'max-md:hidden' : 'hidden'}`}>{t('puzzles.col.last')}</th>
      </tr></thead>
      {list.map((g, i) => (
        <tbody key={g.id} id={ids ? g.id : undefined} className="scroll-mt-16">
          <GroupRow span={4} testid="drill-group">{g.title}</GroupRow>
          {g.rows.map((r, k) => row(r, first[i] + k))}
        </tbody>
      ))}
    </Sheet>
  );
  const waitText = (count: number) => <T k={imported ? 'puzzles.waiting' : 'puzzles.waitingFirst'} vars={{ count }} components={{ link: (s) => <Link href="/import" className="link">{s}</Link> }} />;
  const waitLine = waiting > 0 && <p className="mt-3 text-sm" data-testid="drills-waiting">{waitText(waiting)}</p>;

  return (
    <main className={MAIN}>
      {title}
      <First due={due} card={card} tags={tags} themes={themes} />
      {homeworkRows.length > 0 && (
        <section aria-labelledby="homework" className="mt-14">
          <SectionHead id="homework" className="!border-t-0 pb-1.5">{t('puzzles.homework')}</SectionHead>
          <Sheet aria-labelledby="homework"><tbody>{homeworkRows.map((r) => row(r))}</tbody></Sheet>
        </section>
      )}
      {strong ? (
        <section aria-labelledby="all-h" className="mt-14">
          <SectionHead id="all-h" className="!border-t-0 pb-1.5">{t('puzzles.sheet.title')}</SectionHead>
          {table('all-h', sheet, true)}
          {waitLine}
        </section>
      ) : (
        <section aria-labelledby="goals-h" className="mt-12">
          <SectionHead id="goals-h" className="!border-t-0 pb-1.5">{t('puzzles.goals.title')}</SectionHead>
          <div className="c-doors divide-y divide-rule-soft border-y-[1.5px] border-ink">
            {sheet.map((g) => (
              <details key={g.id} id={g.id} name="puzzle-goal" className="group">
                <summary className="flex cursor-pointer scroll-mt-20 list-none items-center gap-x-4 py-2 hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                  <span aria-hidden="true" className="c-panel"><PanelArt p={DOORS[g.id as keyof typeof DOORS]} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="c-door-name block text-title font-bold">{g.title}</span>
                    <span className="block text-sm text-ink-soft">{t(`puzzles.goal.${g.id as 'general'}.line`)}</span>
                  </span>
                  <svg aria-hidden="true" viewBox="0 0 12 12" className="me-2 size-4 shrink-0 group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M2 4.5l4 4 4-4" /></svg>
                </summary>
                <ul className="border-t border-rule-soft pb-4 sm:ps-6">
                  {g.rows.map((r) => (
                    <li key={r.key} className={`relative flex min-h-11 items-center gap-x-4 py-2 ${r.href ? 'hover:bg-surface-2 focus-within:bg-surface-2' : 'text-ink-soft'}`}>
                      <span className="min-w-0 flex-1 lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:items-baseline lg:gap-x-4">
                        {r.href ? <Link className={`${ROW_LINK} !underline`} href={r.href}>{r.name}</Link> : <span className="font-bold">{r.name}</span>}
                        <span className="block text-sm">{r.brief}</span>
                      </span>
                      <span className="me-2 shrink-0 text-end text-sm">{r.n ? t('puzzles.ready.n', { n: r.n }) : r.readyId && r.ready}</span>
                    </li>
                  ))}
                  {g.rows.every(waits) && <li className="c-waits pt-2 text-sm">{waitText(g.rows.length)}</li>}
                </ul>
              </details>
            ))}
          </div>
          {waitLine}
        </section>
      )}
      <PatternPicker />
      {!strong && (
        <details data-testid="all-drills" className="c-boxed">
          <summary className="min-h-11 cursor-pointer">
            <h2 id="all-h" className="group-head inline">{t('puzzles.sheet.title')}</h2>
            <span className="block text-sm text-ink-soft">{t('puzzles.sheet.lead')}</span>
          </summary>
          <div className="mt-3">{table('all-h', sheet, false)}</div>
        </details>
      )}
      <OfflinePuzzles rating={rating.rating} themes={themes} />
      <CoachTip area="puzzles" />
    </main>
  );
}
