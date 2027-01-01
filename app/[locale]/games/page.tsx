'use client';

import { isolated, ltr, type MsgKey } from '@/lib/i18n/t';
import { Fragment, memo, Suspense, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from '@/components/LocaleLink';
import { listGames, getMoves, movesOf } from '@/lib/games';
import { queue, retryFailed, type QueueState } from '@/lib/analysis/queue';
import { annotatedPgns, downloadPgn } from '@/lib/pgn/export';
import type { GameRow, MoveRow } from '@/lib/types';
import { STAMP } from '@/lib/db';
import { Button, ButtonLink, LoadFailed, PageHeader, Placeholder } from '@/components/ui';
import { COL_HEAD, GroupRow, ROW, ROW_FIGURE, ROW_LINK, Sheet, sheetTitle } from '@/components/ui/Sheet';
import { moveNo } from '@/lib/puzzles/line';
import AccuracyNote from '@/components/AccuracyNote';
import { signOf } from '@/components/review/classes';
import { useFetchNew } from '@/components/games/useFetchNew';
import { ColourMark, DecidingMove, playedOn, RESULT, useRowName } from '@/components/games/GameRow';
import { openingName, points } from '@/lib/openings';
import { getUsernames, SPEEDS as SPEED_FILTERS, type Usernames } from '@/lib/settings';
import { COLORS, PAGE, RESULTS, filterGames, filterQuery, formatResult, groupRows, newestFirst, outcome, parseFilter, tagValue, type GameFilter, type Group } from '@/lib/games/filter';
import { useOpeningNames } from '@/components/openings/names';
import { againstBot, BOT_EVENT, displayName } from '@/lib/names';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import Joke from '@/components/coach/Joke';
import { allNotes, heldBack } from '@/lib/review/self';
import { San } from '@/components/chess/San';
import { incrementMs, spentMs } from '@/lib/clock';
import { parseInitialMs, timeControlOf } from '@/lib/analysis/tags';
import { points as score } from '@/lib/session';
import { ownMove } from '@/lib/comic/own';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
// a filter term in the sentence: the native select, drawn as an underlined word. The rule is painted 0.6em below the
// box's middle, so it sits under the word, not under the box, whatever its height (44px on a phone, for the thumb)
const TERM = 'c-term cursor-pointer appearance-none rounded-none border-0 bg-transparent p-0 font-bold leading-normal text-ink [field-sizing:content] max-sm:min-h-11 '
  + 'bg-[image:linear-gradient(var(--ink-soft),var(--ink-soft))] bg-[length:100%_1.5px] bg-[position:0_calc(50%_+_0.6em)] bg-no-repeat hover:bg-[image:linear-gradient(var(--ink),var(--ink))]';
const SAN = { b: (x: string) => <span className="whitespace-nowrap"><San>{x}</San></span> }; // a move never breaks after its number
const COLS = 7;

type Bad = 'inaccuracy' | 'mistake' | 'blunder' | 'missedWin';
/** The move the game turned on: your move that cost the most, numbered ("28.Bd2"), and the time you spent on it. */
type Turn = { move: string; fen: string; uci: string; cls: Bad; drop: number; ms?: number };
type Row = { g: GameRow; opening: string; turn?: Turn; blunders?: number; held?: boolean };

const SPEEDS = new Set(['ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence']);

const BAD = new Set<string>(['inaccuracy', 'mistake', 'blunder', 'missedWin']);

// The rows as last read, by game: every analysed game reads the list again, and with 2000 games reading all their moves
// takes seconds. A game's row is reused until the game is written again (its stamp) or your own review of it is done.
const known = new Map<string, Row>();
const stamp = (g: GameRow) => (g as { [STAMP]?: number })[STAMP];

async function load(): Promise<Row[]> {
  const [games, held] = await Promise.all([listGames(), heldBack()]);
  const same = (g: GameRow) => { const r = known.get(g.id); return r && stamp(g) !== undefined && stamp(r.g) === stamp(g) && !!r.held === held.has(g.id) ? r : undefined; };
  const by = new Map<string, MoveRow[]>();
  for (const m of await movesOf(games.filter((g) => g.analysis === 'done' && !same(g)).map((g) => g.id))) (by.get(m.gameId) ?? by.set(m.gameId, []).get(m.gameId)!).push(m);
  const rows = games.map((g) => same(g) ?? toRow(g, by.get(g.id) ?? [], held.has(g.id)));
  known.clear();
  for (const r of rows) known.set(r.g.id, r);
  return rows;
}

function toRow(g: GameRow, moves: MoveRow[], held: boolean): Row {
  if (g.analysis !== 'done') return { g, opening: openingName(g.pgn, []) };
  const opening = openingName(g.pgn, moves.map((m) => m.san));
  let best: { drop: number; i: number } | undefined, blunders = 0;
  moves.forEach((m, i) => {
    if (m.fen.split(' ')[1] !== g.userColor[0] || !m.cls || !BAD.has(m.cls) || m.winBefore === undefined || m.winAfter === undefined) return;
    const drop = m.winBefore - m.winAfter;
    if (signOf(m.cls, drop) === '??') blunders++; // as the move list marks them
    if (!best || drop > best.drop) best = { drop, i };
  });
  const turn = best && (({ drop, i }) => {
    const m = moves[i];
    return { move: `${moveNo(m.fen)}${m.san}`, fen: m.fen, uci: m.uci, cls: signOf(m.cls!, drop) === '??' ? 'blunder' : m.cls as Bad, drop,
      ms: spentMs(moves, i, parseInitialMs(timeControlOf(g)), incrementMs(timeControlOf(g)), timeControlOf(g)) };
  })(best);
  return { g, opening, turn, blunders, held };
}

export default function GamesPage() {
  const t = useT();
  return <Suspense fallback={<main className={MAIN}><PageHeader art={null} title={<span className={`block ${sheetTitle()}`}>{t('games.title')}</span>} /><Placeholder label={t('home.loading')} /></main>}><Games /></Suspense>;
}

/** One game's row. Memoised: the queue reports every position it analyses, and 2000 rows can't be drawn again each time. */
const GameTr = memo(function GameTr({ r, no, imported, live }: { r: Row; no: number; imported: boolean; live?: string }) {
  const t = useT();
  const fmt = useFormat();
  const rowName = useRowName();
  const { g, turn, held: hide } = r;
  // a game waiting for your own review keeps its engine verdict until you've done it
  const acc = hide ? undefined : g.accuracy?.[g.userColor];
  const res = outcome(g);
  const event = againstBot(g) ? undefined : tagValue(g.event), round = tagValue(g.round); // a bot game's group says it
  // the group already names an online game's speed; an imported file's games say theirs
  const speed = !imported || !g.speed ? '' : SPEEDS.has(g.speed) ? t(`import.speed.${g.speed as 'blitz'}`) : g.speed === 'daily' ? t('import.speed.correspondence') : g.speed;
  const about = [speed, event && <bdi key="e">{event}</bdi>, round && <span key="r">{isolated(t('games.round', { round: ltr(round) }))}</span>].filter(Boolean);
  // the move the game turned on: ringed in the red pen, then its time, struck twice when it was under the rush line
  const turned = (phone = false) => {
    if (g.analysis !== 'done') return <span className={`text-xs ${g.analysis === 'error' ? 'font-bold text-ink' : 'text-ink-soft'}`}>{live ?? t(`games.status.${g.analysis}`)}</span>;
    if (hide) return <span className="text-xs text-ink-soft" data-testid={phone ? undefined : 'self-first'}>{t('games.selfFirst')}</span>;
    if (!turn) return <span className="text-xs text-ink-soft">{t('games.turned.none')}</span>;
    return <DecidingMove san={turn.move} ms={turn.ms}><span className="sr-only">({t(`games.cls.${turn.cls}`)})</span></DecidingMove>;
  };

  return (
    <tr data-analysis={g.analysis} className={ROW}>
      <td className={`${ROW_FIGURE} text-ink-soft max-md:hidden`}>{no}</td>
      <td className={`${RESULT} text-center ${res ? '' : 'text-ink-soft'}`}>
        {res ? <><span aria-hidden="true">{score(points(g))}</span><span className="sr-only">{t(`games.filter.${res}`)}</span></> : <bdi dir="ltr">{formatResult(g.result)}</bdi>}
      </td>
      <td><ColourMark color={g.userColor} /></td>
      <td className="min-w-0">
        <Link className={`${ROW_LINK} [overflow-wrap:anywhere]`} href={`/games/${encodeURIComponent(g.id)}`} aria-label={rowName(g, hide || g.analysis !== 'done' ? undefined : r.turn?.move)}>{displayName(g.userColor === 'white' ? g.black : g.white, t)}</Link>
        {about.length > 0 && <span className="block truncate text-sm text-ink-soft max-sm:hidden sm:max-w-96" title={event} data-testid="game-event">
          {about.map((x, k) => <span key={k}>{k > 0 && ', '}{x}</span>)}
        </span>}
        {/* a phone's second line: the move the game turned on */}
        <span className="mt-1 block sm:hidden">{turned(true)}</span>
      </td>
      <td className="max-sm:hidden">{turned()}</td>
      <td className={`${ROW_FIGURE} text-end max-md:hidden`}>
        <span data-testid="accuracy">{acc === undefined ? '' : fmt.number(acc, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</span>
        {acc !== undefined && <span className="block font-sans text-sm font-normal text-ink-soft" data-testid="blunders">{t('games.blunders', { count: r.blunders ?? 0 })}</span>}
      </td>
      <td className={`${ROW_FIGURE} text-end max-sm:!text-sm sm:whitespace-nowrap`}>{playedOn(g, fmt.day) ?? '–'}</td>
    </tr>
  );
});

/** Open on a wide screen, where the filter sentence is the page's own line; a phone folds it behind "Filter". */
const openWide = (el: HTMLDetailsElement | null) => { if (el && matchMedia('(min-width: 40rem)').matches) el.open = true; };

function Games() {
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const filter = parseFilter(params);
  // replace, not push: tweaking filters shouldn't fill the back history, and the query survives back navigation
  const setFilter = (f: GameFilter) => { asked.current = f; const q = filterQuery(f); router.replace(q ? `${path}?${q}` : path, { scroll: false }); };
  // the filter last asked for, until the URL has it: a second change before the first lands builds on it (M4)
  const asked = useRef<GameFilter | null>(null);
  useEffect(() => { if (asked.current && filterQuery(asked.current) === filterQuery(parseFilter(params))) asked.current = null; }, [params]);
  const setTerm = (key: keyof GameFilter, v: string) => setFilter({ ...(asked.current ?? filter), [key]: v || undefined });
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState<QueueState | null>(null);
  const [names, setNames] = useState<Usernames>();
  useEffect(() => { getUsernames().then(setNames, () => {}); }, []);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tries, setTries] = useState(0); // a retry after a failed read subscribes again
  const fetchNew = useFetchNew(names, 'secondary', () => setTries((n) => n + 1)); // read again: with an analysis under way the queue tells nothing new
  const [more, setMore] = useState<Partial<Record<Group, number>>>({}); // the rows asked for past the first PAGE, by group
  const seq = useRef(0);
  const t = useT();
  const named = useOpeningNames();

  useEffect(() => {
    let alive = true;
    let key = '';
    let started = false;
    const read = () => {
      const my = ++seq.current;
      setLoading(true);
      load().then((r) => {
        if (my !== seq.current || !alive) return;
        setRows(r);
        setError('');
        setLoading(false);
        if (!started && r.some((x) => x.g.analysis === 'pending')) { started = true; void queue.start(); }
      }).catch((e) => {
        if (my !== seq.current || !alive) return;
        setError(t('games.loadError', { error: (e as Error).message }));
        setLoading(false);
      });
    };
    const unsub = queue.subscribe((s) => {
      setQ(s);
      // Progress ticks don't change the table; only re-read on status/game/pending changes.
      const k = `${s.status}|${s.gameId}|${s.pending}`;
      if (k === key) return;
      key = k;
      read();
    });
    // another tab may have imported or analysed games meanwhile
    const back = () => { if (document.visibilityState === 'visible') read(); };
    document.addEventListener('visibilitychange', back);
    return () => { alive = false; unsub(); document.removeEventListener('visibilitychange', back); };
  }, [t, tries]);

  if (error || !rows)
    return (
      <main className={MAIN}>
        <PageHeader art={error ? 'games' : null} title={<span className={`block ${sheetTitle()}`}>{t('games.title')}</span>} />
        <div>{error ? <LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => { setError(''); setTries((n) => n + 1); }} /> : <Placeholder label={t('home.loading')} />}</div>
      </main>
    );
  if (rows.length === 0)
    return (
      <main className={MAIN}>
        <PageHeader art="games" title={<span className={`block ${sheetTitle()}`}>{t('games.title')}</span>} />
        <p className="text-title">{t('games.empty')}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink variant="primary" href="/import">{t('home.hero.import')}</ButtonLink>
          <ButtonLink href="/openings/play">{t('nav.play')}</ButtonLink>
        </div>
        <Joke at="games-empty" className="mt-10" />
      </main>
    );

  const exportAll = async () => {
    const done = rows.filter((r) => r.g.analysis === 'done');
    try {
      const notes = await allNotes();
      const list = await Promise.all(done.map(async (r) => ({ game: r.g, moves: await getMoves(r.g.id), notes: notes.get(r.g.id) })));
      downloadPgn(annotatedPgns(list), 'takeback-games.pgn');
    } catch (e) {
      setError(t('games.exportError', { error: (e as Error).message }));
    }
  };

  const retry = async () => {
    try {
      await retryFailed();
      void queue.start();
    } catch (e) {
      setError(t('games.retryError', { error: (e as Error).message }));
    }
  };

  // the group's next rows stand where its button was; the focus goes on to the first of them
  const showMore = (grp: Group, button: HTMLElement) => {
    const above = button.closest('tr')?.previousElementSibling;
    flushSync(() => setMore((m) => ({ ...m, [grp]: (m[grp] ?? 0) + PAGE })));
    above?.nextElementSibling?.querySelector('a')?.focus({ preventScroll: true });
  };

  // the game being analysed now: how far, in words
  const live = (g: GameRow) => (g.analysis === 'pending' && q?.status === 'running' && q.gameId === g.id && q.total > 0
    ? t(q.phase === 'deep' ? 'games.deep' : 'games.analysing', { done: q.done, total: q.total }) : undefined);

  const shown = newestFirst(filterGames(rows, filter));
  // the profile's structure links filter by `${kind}.${who}`; name it so the filter isn't invisible
  const structureLabel = (s: string) => {
    const [kind, who] = s.split('.');
    const side = who === 'mine' || who === 'theirs' ? t(`profile.struct.who.${who}`) : who === 'w' || who === 'b' ? t(`games.color.${who === 'w' ? 'white' : 'black'}`) : who;
    return t('games.filter.structure', { name: t(`plan.${kind}.title` as MsgKey), side });
  };
  const filtered = Object.values(filter).some(Boolean);
  // '?' is a game with no opening header and no analysed moves yet
  const openings = [...new Set(rows.map((r) => r.opening))].filter((o) => o !== '?').sort((a, b) => named(a).localeCompare(named(b)));
  const events = [...new Set(rows.flatMap((r) => tagValue(r.g.event) ?? []))].sort();
  const select = <K extends keyof GameFilter>(key: K, label: string, any: string, options: readonly string[], name: (v: string) => string) => (
    <select aria-label={label} className={TERM} value={filter[key] ?? ''} onChange={(e) => setTerm(key, e.target.value)}>
      <option value="">{any}</option>
      {options.map((o) => <option key={o} value={o}>{name(o)}</option>)}
    </select>
  );
  const terms = [
    select('speed', t('games.col.speed'), t('games.filter.anySpeed'), SPEED_FILTERS, (s) => t(`import.speed.${s as 'blitz'}`)),
    select('color', t('games.col.colour'), t('games.filter.anyColour'), COLORS, (c) => t(`games.color.${c as 'white'}`)),
    select('result', t('games.col.result'), t('games.filter.anyResult'), RESULTS, (r) => t(`games.filter.${r as 'win'}`)),
    openings.length > 0 && select('opening', t('games.filter.opening'), t('games.filter.anyOpening'), openings, (o) => named(o, openings)),
    events.length > 0 && select('event', t('games.filter.event'), t('games.filter.anyEvent'), events, (e) => (e === BOT_EVENT ? t('games.group.bot') : e)),
  ].filter(Boolean);

  const done = rows.filter((r) => r.g.analysis === 'done');
  // The title is the list's one fact: how many games, and the move the worst of them turned on. A game waiting for
  // your own review keeps its verdict back here too.
  const worst = rows.reduce<Turn | undefined>((w, r) => (!r.held && r.turn && (!w || r.turn.drop > w.drop) ? r.turn : w), undefined);
  const titleKey = worst ? 'games.fact.turned' : 'games.fact.count';
  const titleVars = { count: rows.length, move: worst?.move ?? '' };
  const long = t(titleKey, titleVars).replace(/<\/?b>/g, '').length > 40; // past two lines at 375px, in German or Russian

  return (
    <main className={MAIN}>
      <PageHeader art={ownMove(worst) ?? 'games'} id="games-h" title={<span className={`block ${sheetTitle(long)}`}><T k={titleKey} vars={titleVars} components={SAN} /></span>} />
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <search aria-label={t('games.filter.label')} className="min-w-0">
          <details ref={openWide}>
            <summary className="min-h-11 cursor-pointer py-2.5 font-bold sm:hidden">{t('games.filter.toggle')}</summary>
            <p className="leading-[2.25rem]">
              {t('games.filter.lead')}{' '}
              {terms.map((s, i) => <Fragment key={i}>{i > 0 && ', '}{s}</Fragment>)}
            </p>
          </details>
        </search>
        <div className="flex flex-wrap sm:shrink-0 gap-x-5">
          {fetchNew.button}
          {rows.some((r) => r.g.analysis === 'error') && <Button variant="quiet" onClick={retry}>{t('games.retryFailed')}</Button>}
          <ButtonLink variant="quiet" href="/wall">{t('wall.title')}</ButtonLink>
          <Button variant="quiet" disabled={done.length === 0} onClick={exportAll}>{t('games.exportAll')}</Button>
        </div>
      </div>
      {fetchNew.note}
      {!loading && <div className="max-md:hidden"><AccuracyNote /></div>/* phones have no accuracy column here; the report tells them */}
      {filtered && <div className="mt-2 flex flex-wrap items-center gap-x-4">
        <p role="status" data-testid="games-shown">{t('games.filter.showing', { shown: shown.length, count: rows.length })}</p>
        {filter.structure && <p data-testid="games-structure">{structureLabel(filter.structure)}</p>}
        <Button variant="quiet" onClick={() => setFilter({})}>{t('games.filter.clear')}</Button>
      </div>}
      {filtered && shown.length === 0 ? <p className="mt-8">{t('games.filter.none')}</p> :
      <div className="mt-6" aria-busy={loading}>
        <Sheet aria-labelledby="games-h" className="max-sm:[&_td]:px-1 max-sm:[&_thead_th]:px-1">
          <thead><tr>
            <th scope="col" className={`${COL_HEAD} w-10 text-start max-md:hidden`}>{t('games.col.no')}</th>
            <th scope="col" className={`${COL_HEAD} w-14 text-center`}>{t('games.col.result')}</th>
            <th scope="col" className={`${COL_HEAD} w-6`}><span className="sr-only">{t('games.col.colour')}</span></th>
            <th scope="col" className={`${COL_HEAD} text-start`}>{t('games.col.opponent')}</th>
            <th scope="col" className={`${COL_HEAD} w-56 text-start max-sm:hidden`}>{t('games.col.turned')}</th>
            <th scope="col" className={`${COL_HEAD} w-28 text-end max-md:hidden`}>{t('games.col.accuracy')}</th>
            <th scope="col" className={`${COL_HEAD} w-28 text-end max-sm:w-21`}>{t('games.col.date')}</th>
          </tr></thead>
          {groupRows(shown, more).map(({ group: grp, all: rs, drawn }) => {
            const ended = rs.filter((r) => outcome(r.g)), rest = Math.min(PAGE, rs.length - drawn.length), moreLabel = t('games.more', { n: rest });
            return (
              <tbody key={grp} data-testid="games-group">
                <GroupRow span={COLS} aside={ended.length > 0 && t('games.group.points', { points: score(ended.reduce((n, r) => n + points(r.g), 0)), count: ended.length })}>
                  {t(`games.group.${grp}`)}
                </GroupRow>
                {drawn.map((r, i) => <GameTr key={r.g.id} r={r} no={rs.length - i} imported={grp === 'imported'} live={live(r.g)} />)}
                {rest > 0 && <tr><td colSpan={COLS} className="py-1.5">
                  <Button variant="quiet" data-testid="games-more" aria-label={`${moreLabel}, ${t(`games.group.${grp}`)}`} onClick={(e) => showMore(grp, e.currentTarget)}>{moreLabel}</Button>
                </td></tr>}
              </tbody>
            );
          })}
        </Sheet>
      </div>}
      {rows.some((r) => r.g.analysis === 'pending') && <Joke at="games-analysing" className="mt-6" />}
    </main>
  );
}
