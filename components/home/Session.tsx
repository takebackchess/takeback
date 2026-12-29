'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { liveQuery } from 'dexie';
import FirstWeek, { useWeekOpen } from '@/components/guide/FirstWeek';
import DaySheet, { type DayPanel, type Origin } from '@/components/comic/DaySheet';
import QueueItem, { type Result } from '@/components/puzzle/QueueItem';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { T } from '@/components/i18n/T';
import { San } from '@/components/chess/San';
import { Button, ButtonLink, PageHeader } from '@/components/ui';
import { useReturning } from './ReturningFlag';
import { ROW_CELLS, Sheet } from '@/components/ui/Sheet';
import { Circled, Corrected, Twice } from '@/components/ui/Pen';
import { moveNo } from '@/lib/puzzles/line';
import { TAGS, mainTag, type Tag } from '@/lib/analysis/tags';
import { db } from '@/lib/db';
import { ottoSkipped } from '@/lib/settings';
import { listGames } from '@/lib/games';
import { againstBot, displayName } from '@/lib/names';
import { reviewLine } from '@/lib/openings/repertoire';
import { loadQueue, type DueItem } from '@/lib/plan/due';
import { settleMissed } from '@/lib/puzzles/missed';
import { addJudging, settleCritical, settleMistake } from '@/lib/puzzles/play';
import { disposeRefuteEngine } from '@/lib/puzzles/refute';
import { trainHref } from '@/lib/puzzles/targets';
import type { Rate } from '@/lib/rates';
import { loadTrainingForm } from '@/lib/skillRecord';
import { tagsOf } from '@/lib/skills';
import { OVERLOOKED, RULE_KEY, RUSHED_MS, SESSION_KEY, SESSION_SIZE, clock, itemKey, mergeDone, missedMost, owedOf, paceOf, parseSession, resumeSession, ruleOf, saveSession, triedKey, type Done, type Overlooked, type Saved } from '@/lib/session';
import { WEEK_KEY, dayKey, parseWeek, points, roundsOf, scoreOf, withDay, type DayRow, type Round } from '@/lib/session';
import { toSan } from '@/lib/play/game';

// D12 (docs/design/d12-one-position.md): the home page of a returning player is today's session, one position at a
// time. D13 draws it as a wall chart: the session is a row of rounds over the board (1 found, ½ found on the second
// try, 0 missed, the time under each; the round on the board is yellow), and beside the board one sentence says what
// happened in the game, over the clock with its rush line. A miss comes back once at the end (successive relearning),
// gets the coach's red pen on the game move, says what was overlooked in one tap, and the session ends on its score,
// a rule for the next game and the week's crosstable.

type Entry = { item: DueItem; retry?: true };
type About = { key: string; move?: string; name?: string; gameMs?: number; found: boolean };
type Form = Partial<Record<Tag, Rate>>;
const keyOf = (e: Entry) => `${itemKey(e.item)}${e.retry ? ':again' : ''}`;
const tagOf = (tag: string | undefined) => TAGS.find((x) => x === tag);
const RULES = [...OVERLOOKED, 'rushed'] as const;
const SAN = { b: (x: string) => <span className="whitespace-nowrap"><San>{x}</San></span> }; // a move never breaks after its number
const FIGURE = 'font-num font-bold leading-none';
// how training is going per pattern (lib/skillRecord.ts): shown beside a result, never needed to play
const loadForm = () => db.puzzleAttempts.toArray().then(loadTrainingForm);
// a phone sets it smaller, so the clock and the move box come up nearer the first screen
const HEAD = 'text-headline font-bold text-balance max-sm:text-[2.25rem] max-sm:leading-[2.25rem] lg:text-[4rem] lg:leading-[0.95] xl:text-display lg:[@media(max-height:46rem)]:text-[3rem]';

const storedDone = (today: number) => { try { return parseSession(localStorage.getItem(SESSION_KEY), today).done; } catch { return []; } };
const weekWith = (done: Done[], today: number) => JSON.stringify(withDay(parseWeek(localStorage.getItem(WEEK_KEY)), { day: dayKey(today), rounds: roundsOf(done) }));

export default function Session() {
  const t = useT();
  const locale = useLocale();
  const [queue, setQueue] = useState<Entry[] | null>(null);
  const [done, setDone] = useState<Done[]>([]);
  const [more, setMore] = useState(0); // due beyond this session, hand-offs included
  const [failed, setFailed] = useState(false);
  // the head's first try, which is its result
  const [judged, setJudged] = useState<{ key: string; solved: boolean } | null>(null);
  const [about, setAbout] = useState<About>();
  const [focus, setFocus] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [form, setForm] = useState<Form>({});
  const [lastRule, setLastRule] = useState<(typeof RULES)[number]>();
  const [reading, setReading] = useState(false); // games are here, none analysed yet
  const weekOpen = useWeekOpen(), returning = useReturning(), { level } = usePrefs();
  const [reads, setReads] = useState(0);
  const [tried, setTried] = useState<{ n: number; solved: number }>(); // puzzles done with no game here yet
  const [ledBy, setLedBy] = useState(false); // Otto skipped and no game brought in: puzzles lead, not the week and its lesson (393, 395)
  const [lastGame, setLastGame] = useState<string>();
  const [open, setOpen] = useState(false); // a position is on the board; closed: the day's page
  const [origins, setOrigins] = useState<Record<string, Origin>>(); // unknown until read: a panel must not jump from one view to another
  const [shown, setShown] = useState<string>(); // the position whose answer is out
  const [today, setToday] = useState(0);
  const [week, setWeek] = useState<DayRow[]>([]);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const atTop = useRef(false);

  useEffect(() => {
    let alive = true;
    const now = Date.now();
    Promise.all([loadQueue(now), listGames(), loadForm().catch((): Form => ({}))]).then(async ([q, games, f]) => {
      const [all, skipped] = await Promise.all([games.length ? undefined : db.puzzleAttempts.toArray().catch(() => undefined), ottoSkipped().catch(() => false)]); // before anything shows: the page must not jump
      if (!alive) return;
      let saved: Saved = { done: [] }, rule: string | null = null;
      try { saved = parseSession(localStorage.getItem(SESSION_KEY), now); rule = localStorage.getItem(RULE_KEY); setWeek(parseWeek(localStorage.getItem(WEEK_KEY))); } catch { /* storage blocked: a fresh session */ }
      setToday(now);
      // a session that ended today stays ended: what came due since waits behind "Keep going"
      const { entries, more } = saved.ended ? { entries: [], more: q.length } : resumeSession(saved.done, q);
      setDone(saved.done);
      setQueue(entries);
      setMore(more);
      const from = [...entries.map((e) => e.item), ...saved.done.flatMap((d) => d.item ?? [])]
        .flatMap((it) => { const m = it.kind === 'cards' ? it.mistake : it.kind === 'critical' ? it.critical : undefined; return m ? [{ key: itemKey(it), m, g: games.find((g) => g.id === m.gameId) }] : []; });
      void Promise.all([db.moves.bulkGet(from.map(({ m }) => [m.gameId, m.ply - 1])), db.opportunities.bulkGet(from.map(({ m }) => [m.gameId, m.ply]))])
        .then(([prev, o]) => { if (alive) setOrigins(Object.fromEntries(from.map(({ key, m, g }, i) => [key, { prev: prev[i]?.uci, ms: o[i]?.spentMs, n: parseInt(moveNo(m.fen)), name: g && (g.userColor === 'white' ? g.black : g.white) }]))); }, () => { if (alive) setOrigins({}); }); // the page is drawn without them
      setForm(f);
      setLastRule(RULES.find((r) => r === rule));
      setLastGame(games.find((g) => g.analysis === 'done')?.id);
      setLedBy(skipped && games.every(againstBot));
      setTried(all && { n: all.length, solved: all.filter((a) => a.solved).length });
      setReading(games.some((g) => g.analysis === 'pending') && !games.some((g) => g.analysis === 'done'));
    }, (e) => { console.error('Session:', e); if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [reads]);
  // the first game is through: its positions come up without a reload
  useEffect(() => {
    if (!reading) return;
    const sub = liveQuery(() => db.games.where('analysis').equals('done').count()).subscribe({ next: (n) => { if (n) setReads((x) => x + 1); }, error: () => {} });
    return () => sub.unsubscribe();
  }, [reading]);
  useEffect(() => disposeRefuteEngine, []); // free the Stockfish worker a mistake card may have started

  // while a position is being solved, everything but the board, the prompt and the clock steps back (globals.css [data-focus])
  useEffect(() => {
    const root = document.documentElement;
    if (focus) root.dataset.focus = ''; else delete root.dataset.focus;
    return () => { delete root.dataset.focus; };
  }, [focus]);

  const head = queue?.[0];
  const headKey = head && keyOf(head);
  // the game the position came from: the move you played there, and how long you gave it
  useEffect(() => {
    if (!head) return;
    const it = head.item;
    const at = it.kind === 'cards' ? it.mistake : it.kind === 'critical' ? it.critical : undefined;
    if (!at) return;
    let alive = true;
    Promise.all([db.games.get(at.gameId), db.moves.get([at.gameId, at.ply]), db.opportunities.get([at.gameId, at.ply])]).then(([g, m, o]) => alive && setAbout({
      key: keyOf(head),
      move: m && `${moveNo(m.fen)}${m.san}`,
      name: g && displayName(g.userColor === 'white' ? g.black : g.white, t),
      gameMs: o?.spentMs,
      found: it.kind === 'critical' && it.critical.found,
    }), () => {});
    return () => { alive = false; };
  }, [head, t]);

  // the top bar's clock: the time this position has had, from the moment it is shown (thinking starts before the first touch)
  const waiting = open && !!headKey && judged?.key !== headKey;
  useEffect(() => {
    if (!waiting) return;
    const t0 = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - t0), 1000);
    return () => clearInterval(timer);
  }, [waiting, headKey]);

  const over = queue !== null && !head;
  const rule = ruleOf(done);
  // finished in front of you: the score and the page being inked in are at the top, and a phone stood further down.
  // Once only: a page you come back to keeps its place
  useEffect(() => { if (over && open && !atTop.current) { atTop.current = true; scrollTo(0, 0); } }, [over, open]);
  // `today`: when the session was loaded. A page left open past midnight must not finish the new day.
  // the end screen stays for the day, and the rule greets the next session
  useEffect(() => {
    if (!over || !done.length) return;
    try {
      localStorage.setItem(SESSION_KEY, saveSession({ done: mergeDone(storedDone(today), done), ended: true }, today));
      if (rule) localStorage.setItem(RULE_KEY, rule);
      localStorage.setItem(WEEK_KEY, weekWith(done, today));
    } catch { /* shown this visit only */ }
  }, [over, done, rule, today]);

  // another tab plays the same day: what it finished counts here and leaves this queue, but never the board in use
  useEffect(() => {
    const heard = (e: StorageEvent) => {
      if (e.key !== SESSION_KEY || !e.newValue || !today) return;
      const theirs = parseSession(e.newValue, today).done;
      if (!theirs.length) return;
      const tried = new Set(theirs.map(triedKey));
      setDone((d) => mergeDone(theirs, d));
      setQueue((q) => {
        if (!q) return q;
        const left = q.filter((x, i) => (open && !i) || !tried.has(keyOf(x))), here = new Set(left.map(keyOf));
        return [...left, ...owedOf(theirs).filter((o) => !here.has(keyOf(o)))];
      });
    };
    window.addEventListener('storage', heard);
    return () => window.removeEventListener('storage', heard);
  }, [today, open]);

  if (failed) return <p className="text-ink-soft">{t('home.loadFailed')}</p>;
  if (!queue || !returning) return <div aria-hidden="true" className="min-h-64" />;

  const store = (change: (done: Done[]) => Done[]) => {
    const next = change(mergeDone(storedDone(today), done));
    setDone(next);
    try {
      localStorage.setItem(SESSION_KEY, saveSession({ done: next }, today));
      localStorage.setItem(WEEK_KEY, weekWith(next, today)); // a session left halfway still counts for the week
    } catch { /* kept for this visit only */ }
  };
  const fail = () => {}; // <SaveFailed> says it
  function onDone(r: Result) {
    if (!head || judged?.key === headKey) return;
    const it = head.item;
    if (!head.retry) {
      if (it.kind === 'cards') saving.current = settleMistake(it.id, r).catch(fail);
      else if (it.kind === 'critical') saving.current = settleCritical(it.id, r).catch(fail);
      else if (it.kind === 'missed') saving.current = settleMissed(it.missed, r).catch(fail);
      else if (it.kind === 'lines') saving.current = reviewLine(it.line, r.solved, r.timeMs).catch(fail);
      if (!r.solved) setQueue((q) => q && [...q, { item: it, retry: true }]);
      void saving.current.then(loadForm).then(setForm, () => {}); // the line beside the result counts this try, not a stale read
    }
    const gameMs = about && about.key === headKey ? about.gameMs : undefined;
    const tag = it.kind === 'cards' ? mainTag(it.mistake.tags) : it.kind === 'missed' ? tagsOf(it.missed.puzzle.themes)[0] : undefined;
    setJudged({ key: headKey!, solved: r.solved });
    store((d) => mergeDone(d, [{ ms: r.timeMs, solved: r.solved, key: itemKey(it), ...(gameMs !== undefined && { gameMs }), ...(tag && { tag }), ...(r.art && { art: r.art }), ...(head.retry ? { retry: true as const } : !r.solved && { item: it }) }]));
    setElapsed(r.timeMs);
    setFocus(false);
  }
  const onJudged = (id: string, j: { bestListed: boolean; missedKinds: string[] }) => void saving.current.then(() => addJudging(id, j)).catch(() => {});
  // a page left open overnight: the position about to open belongs to the new day's session, so that is read first (114)
  const newDay = () => {
    if (dayKey(Date.now()) === dayKey(today)) return false;
    setQueue(null);
    setReads((x) => x + 1);
    return true;
  };
  const next = () => { if (queue.length < 2 || !newDay()) setQueue((q) => q && q.slice(1)); setJudged(null); setElapsed(0); };
  const start = () => { newDay(); setOpen(true); };
  const close = () => { setOpen(false); setElapsed(0); setFocus(false); };
  const why = (w: Overlooked) => { if (judged) store((all) => all.map((d) => (triedKey(d) === judged.key ? { ...d, why: w } : d))); };

  const rounds = roundsOf(done);
  // the session's row over the board: what it is, the rounds, the score so far
  const row = (label: string, size: number, current: number | undefined) => (
    <div className="grid grid-cols-[1fr_auto] items-center gap-x-7 gap-y-2 sm:flex sm:flex-wrap">
      <div className="focus-dim sm:w-44">
        {judged ? <p className="font-bold">{t('home.session.title')}</p> : <Button variant="quiet" onClick={close}>{t('comic.day.back')}</Button>}
        <p className="text-sm text-balance text-ink-soft max-sm:hidden">{new Date(today).toLocaleDateString(locale, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      </div>
      <div className={`focus-dim sm:order-last ${rounds.length ? '' : 'invisible'}`}>
        <p data-testid="session-score" className="flex items-baseline gap-2.5">
          <span className={`${FIGURE} text-[1.75rem] sm:text-[2.75rem]`}>{points(scoreOf(rounds))}</span>
          <span className="text-sm text-ink-soft sm:text-base">{t('home.session.score', { total: rounds.length })}</span>
        </p>
        {rounds.some((r) => r.pts === 0.5) && <p className="text-sm text-ink-soft max-sm:hidden">{t('home.session.half')}</p>}
      </div>
      <div className="col-span-2 min-w-0"><Rounds rounds={rounds} size={size} current={current} label={label} /></div>
    </div>
  );
  const training = (tag: Tag) => form[tag] && t('profile.ledger.form', { solved: form[tag].available - form[tag].missed, of: form[tag].available });

  const first = done.filter((d) => !d.retry);
  // the day's page: a panel a position, in the order played
  const panels: DayPanel[] = [
    ...first.map((d, i): DayPanel => {
      const art = d.art ?? done.find((r) => r.retry && r.solved && r.key === d.key)?.art, solved = d.solved || rounds[i].pts > 0;
      return { key: d.key ?? `round:${i}`, state: head?.retry && d.key === itemKey(head.item) ? 'now' : solved ? 'found' : 'missed', item: d.item, art: solved ? art : undefined };
    }),
    ...queue.filter((e) => !e.retry).map((e, i): DayPanel => ({ key: itemKey(e.item), state: i || head?.retry ? 'wait' : 'now', item: e.item })),
  ];
  const drawnCount = panels.filter((p) => p.state === 'found').length;
  const moreDue = (className: string) => more > 0 && (
    <Sheet className={className}>
      <tbody>
        <tr className={ROW_CELLS}>
          <td>{t('home.session.more', { count: more })}</td>
          <td className="text-end"><ButtonLink variant="quiet" href="/due">{t('home.session.keep')}</ButtonLink></td>
        </tr>
      </tbody>
    </Sheet>
  );

  const puzzlesFirst = ledBy || tried?.n === 0;
  const week1 = !puzzlesFirst && <FirstWeek />;
  const toPuzzles = <ButtonLink variant="primary" href="/puzzles/rated">{t('home.hero.puzzles')}</ButtonLink>;

  if (!head && !done.length) {
    const step = weekOpen && !puzzlesFirst;
    return (
      <section aria-labelledby="session-h">
        <PageHeader id="session-h" title={t(reading ? 'home.session.reading' : tried?.n === 0 && level === 'new' ? 'otto.after' : tried && step ? 'home.session.firstWeek' : 'home.session.none')} lead={reading ? t('home.session.reading.text') : tried?.n ? t('home.session.tried', tried) : undefined} />
        {moreDue('mb-7')}
        {/* with a first-week step open, that is the one thing to do */}
        {!puzzlesFirst && <FirstWeek lead />}
        <div className={`flex flex-wrap gap-3 ${step ? 'mt-8' : ''}`}>
          {puzzlesFirst ? toPuzzles : tried && <ButtonLink variant={step ? 'secondary' : 'primary'} href="/puzzles">{t('nav.puzzles')}</ButtonLink>}
          <ButtonLink variant={step || tried || puzzlesFirst ? 'secondary' : 'primary'} href="/plan">{t('nav.plan')}</ButtonLink>
          <ButtonLink href="/overview">{t('nav.overview')}</ButtonLink>
        </div>
      </section>
    );
  }

  if (!head) {
    const found = first.filter((d) => d.solved).length;
    const worst = tagOf(missedMost(done));
    const day = dayKey(today);
    // how training is going on each pattern, the weakest first
    const table = TAGS.flatMap((tag) => (form[tag]?.available ? [{ tag, found: form[tag].available - form[tag].missed, of: form[tag].available }] : []))
      .sort((x, y) => x.found / x.of - y.found / y.of).slice(0, 5);
    return (
      <section aria-labelledby="session-h" className="space-y-8">
        <DaySheet panels={panels} origins={origins} ink={open}>
          <h1 id="session-h" data-testid="session-total">{t('home.session.total', { points: points(scoreOf(rounds)), total: rounds.length })}</h1>
          <div>
            <p role="status" className="text-title">{t('home.session.done')} {t('home.session.summary', { found, total: first.length, time: clock(done.reduce((a, d) => a + d.ms, 0)) })}</p>
            {found < first.length && <p className="mt-1 text-ink-soft">{t('home.session.back', { count: first.length - found })}</p>}
          </div>
          {rule && (
            <div data-testid="session-rule" className="w-full border-y-2 border-ink py-3">
              <h2 className="!text-title">{t('home.session.rule.title')}</h2>
              <p className="mt-1 text-title font-bold">{t(`home.session.rule.${rule}`)}</p>
            </div>
          )}
          {lastGame && <ButtonLink variant="primary" href={`/games/${encodeURIComponent(lastGame)}`}>{t('home.session.lastGame')}</ButtonLink>}
          {!lastGame && puzzlesFirst && toPuzzles}
        </DaySheet>
        <Crosstable rows={withDay(week, { day, rounds })} today={day} />
        <div className="grid gap-x-14 gap-y-8 lg:grid-cols-2">
          {(worst || table.length > 0) && (
            <div>
              {table.length > 0 && <h2 className="font-bold">{t('home.session.patterns')}</h2>}
              {worst && (
                <p data-testid="session-pattern" className="flex flex-wrap items-center justify-between gap-x-4 py-1">
                  <span><span className="font-semibold">{t('home.session.pattern', { tag: t(`tag.${worst}`) })}</span>{training(worst) && <span className="block text-sm text-ink-soft">{training(worst)}</span>}</span>
                  {trainHref(worst) && <ButtonLink href={trainHref(worst)!}>{t('review.practise')}</ButtonLink>}
                </p>
              )}
              {table.length > 0 && (
                <ul data-testid="session-standings" className="mt-2 border-t-[1.5px] border-ink">
                  {table.map((x) => (
                    <li key={x.tag} className="flex min-h-12 items-center gap-4 border-b border-rule">
                      <span className="min-w-0 flex-1 font-semibold">{t(`tag.${x.tag}`)}</span>
                      <span aria-hidden="true" className="flex h-3 w-28 bg-danger max-sm:hidden"><span className="bg-accent" style={{ width: `${(x.found / x.of) * 100}%` }} /></span>
                      <span className={`${FIGURE} w-14 text-end text-[1.625rem]`}>{x.found}<span className="text-ink-soft">/{x.of}</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="space-y-4">
            {moreDue('')}
            <ButtonLink href="/overview">{t('nav.overview')}</ButtonLink>
          </div>
        </div>
        {week1}
      </section>
    );
  }

  if (!open) {
    const n = panels.findIndex((p) => p.state === 'now') + 1, rushed = panels.filter((p) => p.state !== 'found' && p.state !== 'missed' && (origins?.[p.key]?.ms ?? RUSHED_MS) < RUSHED_MS).length;
    const timed = panels.map((p, i) => ({ n: i + 1, game: origins?.[p.key]?.ms, now: rounds[i]?.ms })).filter((x) => x.game !== undefined || x.now !== undefined);
    return (
      <section aria-labelledby="session-h" className="space-y-8">
        <DaySheet panels={panels} origins={origins} onOpen={start}>
          <h1 id="session-h">{drawnCount ? t('comic.day.title', { done: drawnCount, total: panels.length }) : done.length ? t('comic.day.none') : t('comic.day.start', { count: panels.length })}</h1>
          <p>{t('comic.day.lead')}</p>
          <Button variant="primary" onClick={start}>{t(head.retry ? 'comic.day.again' : 'comic.day.draw', { n })}</Button>
          {rushed > 0 && <p>{t('comic.day.fast', { n: rushed })}</p>}
          {!done.length && lastRule && <p data-testid="session-last-rule">{t('home.session.rule.last', { rule: t(`home.session.rule.${lastRule}`) })}</p>}
          {timed.length > 0 && (
            <details className="w-full border-t-2 border-ink pt-3">
              <summary className="min-h-11 cursor-pointer content-center">{t('comic.day.times')}</summary>
              <table className="w-full text-start">
                <thead><tr><td /><th scope="col" className="text-start">{t('home.session.strip.game')}</th><th scope="col" className="text-start">{t('home.session.strip.now')}</th></tr></thead>
                <tbody>{timed.map((x) => <tr key={x.n} className="border-t border-ink"><th scope="row" className="py-1 text-start font-normal">{t('comic.day.panel', { n: x.n })}</th><td>{x.game !== undefined && clock(x.game)}</td><td>{x.now !== undefined && clock(x.now)}</td></tr>)}</tbody>
              </table>
            </details>
          )}
        </DaySheet>
        {week1}
      </section>
    );
  }

  const settled = !!judged && !head.retry; // the head already counts in `done`
  const total = first.length + queue.filter((e) => !e.retry).length - (settled ? 1 : 0);
  const count = head.retry ? t('home.session.again') : t('home.session.count', { n: Math.min(total, first.length + (judged ? 0 : 1)), total });
  // the yellow cell: the round on the board; a miss that came back lights its own round again
  const at = first.findIndex((d) => d.key === itemKey(head.item)), current = at < 0 ? first.length : at;
  const a = about?.key === headKey ? about : undefined;
  const pace = paceOf(a?.gameMs);
  const result = judged ? done.find((d) => triedKey(d) === judged.key) : undefined;
  const tag = tagOf(result?.tag);

  let lead: ReactNode;
  if (judged && result) {
    const it = head.item;
    const best = !judged.solved && it.kind === 'cards' && it.mistake.bestUci ? toSan(it.mistake.fen, it.mistake.bestUci) : null;
    lead = (
      <>
        <p className={`text-title font-bold ${judged.solved ? 'text-accent' : 'text-danger'}`}>{t(judged.solved ? 'home.session.verdict.found' : 'home.session.verdict.missed')}</p>
        {/* the red pen: the game move ringed, its time underlined twice, the move that was there */}
        {!judged.solved && a?.move && (
          <p data-testid="session-pen" className="flex flex-wrap items-center gap-x-7 gap-y-3 py-1 ps-3 text-title font-semibold">
            <Circled><San>{a.move}</San></Circled>
            {paceOf(result.gameMs) === 'rushed' && <Twice>{clock(result.gameMs!)}</Twice>}
            {/* not while a retry is offered: it is the answer */}
            {best && shown === headKey && <Corrected><span className="sr-only">{t('home.session.best')} </span><San>{best}</San></Corrected>}
          </p>
        )}
        <h1 id="session-h" data-testid="session-result" className="text-[1.5rem] text-balance lg:text-[1.75rem]">
          {result.gameMs !== undefined ? t('home.session.now.game', { now: clock(result.ms), game: clock(result.gameMs) }) : t('home.session.now', { now: clock(result.ms) })}
        </h1>
        {/* the pattern waits for the result: before it, its name would give the move away */}
        {tag && (
          <p data-testid="session-pattern" className="flex flex-wrap items-center gap-x-3 text-ink-soft">
            <span className="min-w-0 flex-1"><span className="font-bold text-ink">{t(`tag.${tag}`)}.</span> {training(tag)}</span>
            {trainHref(tag) && <ButtonLink variant="quiet" href={trainHref(tag)!}>{t('review.practise')}</ButtonLink>}
          </p>
        )}
        {!judged.solved && (result.why
          ? <p role="status" className="text-ink-soft">{t('home.session.why.noted')}</p>
          : (
            <fieldset data-testid="session-why">
              <legend className="font-bold">{t('home.session.why')}</legend>
              <div className="mt-2 flex flex-wrap gap-2">
                {OVERLOOKED.map((w) => <Button key={w} className="!min-h-11 !border-2 !px-3 !font-semibold !shadow-none" onClick={() => why(w)}>{t(`home.session.why.${w}`)}</Button>)}
              </div>
            </fieldset>
          ))}
      </>
    );
  } else {
    // the prompt keeps its full contrast in focus mode (AA): only the chrome around it steps back
    lead = (
      <div className="space-y-4">
        {head.retry ? <p className="text-ink-soft">{t('home.session.again')}</p>
          : a?.name && <p className="text-ink-soft"><T k="home.puzzle.from" vars={{ name: a.name }} components={{ name: (s) => <bdi>{s}</bdi> }} /></p>}
        <h1 id="session-h" data-testid="session-played" className={HEAD}>
          {head.item.kind === 'lines' ? t('home.session.line') : head.item.kind === 'missed' ? t(head.item.missed.fresh ? 'home.session.fresh' : 'home.session.missed')
            : a?.found ? t('home.session.found')
              : a?.move ? (pace ? <T k={`home.session.${pace}`} vars={{ move: a.move, time: clock(a.gameMs!) }} components={SAN} /> : <T k="home.session.played" vars={{ move: a.move }} components={SAN} />)
                : count}
        </h1>
        {a && !a.found && pace && <p className="text-ink-soft">{t(`home.session.${pace}.hint`)}</p>}
      </div>
    );
  }

  return (
    <section aria-labelledby="session-h" className="[--board-above:15.5rem] lg:[@media(max-height:46rem)]:[--board-above:13.25rem]">
      {row(count, total, current)}
      {/* phones: the move box, then the result with its button, straight under the board; the sentence, the times and the pattern after it (351) */}
      <div className="mt-6 stack:[&_[data-puzzle-id]>:has(>[data-session-lead])]:order-4" onPointerDownCapture={() => { if (!judged) setFocus(true); }} onKeyDownCapture={() => { if (!judged) setFocus(true); }}>
        <QueueItem key={headKey} item={head.item} onDone={onDone} onJudged={onJudged} onNext={next} onHandOff={() => {}} onShown={() => setShown(headKey)}
          retryText={t(head.retry ? 'home.session.retry.last' : 'home.session.retry.first')}
          lead={(
            <div data-session-lead className="space-y-4 pb-1">
              {lead}
              {!judged && (
                // a plain clock with the rush line as words (D13: no bars); past the line it has said what it had to say,
                // and steps back
                <div className="flex items-end gap-5 pt-1">
                  <span data-testid="session-clock" className={`${FIGURE} text-[3.5rem] transition-colors duration-300 sm:text-display lg:text-poster ${elapsed >= RUSHED_MS ? 'text-ink-soft' : ''}`}>{clock(elapsed)}</span>
                  <div className="min-w-0 flex-1 pb-1">
                    <p className="text-sm text-ink-soft">{t('home.session.clock')}</p>
                    <p className="mt-1 text-sm text-danger">{t('home.session.rushLine', { time: clock(RUSHED_MS) })}</p>
                  </div>
                </div>
              )}
            </div>
          )}
          under={(
            <p className="focus-dim flex flex-wrap max-sm:hidden items-center gap-x-5 gap-y-1 text-sm text-ink-soft">
              <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="size-3 border border-ink bg-now" />{t('home.session.key.now')}</span>
              <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="size-3 bg-danger" />{t('home.session.key.missed')}</span>
            </p>
          )} />
      </div>
      {week1}
    </section>
  );
}

const verdict = (r: Round) => `home.session.verdict.${r.pts === 1 ? 'found' : r.pts ? 'half' : 'missed'}` as const;

/** The session as a wall chart's row: one cell a round, the result over the time it took. The yellow cell is the round
 *  on the board; a red 0 is a miss, a red time one under the rush line. */
export function Rounds({ rounds, size, current, label, testid = 'session-rounds' }: { rounds: Round[]; size: number; current?: number; label: string; testid?: string }) {
  const t = useT();
  return (
    <ol data-testid={testid} aria-label={label} className="flex ps-[1.5px]">
      {Array.from({ length: Math.max(size, rounds.length) }, (_, i) => {
        const r = rounds[i], on = i === current;
        const red = 'text-danger';
        return (
          <li key={i} aria-current={on ? 'step' : undefined}
            className={`relative -ms-[1.5px] flex h-[3.125rem] min-w-0 flex-1 flex-col items-center justify-center border-[1.5px] border-ink sm:h-[4.5rem] sm:w-[4.75rem] sm:flex-none ${on ? 'bg-now text-on-now' : 'bg-surface'}`}>
            <span aria-hidden="true" className={`absolute start-1 top-1 text-[0.6875rem] leading-none max-sm:hidden ${on ? '' : 'text-ink-soft'}`}>{i + 1}</span>
            {r && (
              <>
                <span className="sr-only">{t(verdict(r))}, </span>
                <span aria-hidden="true" className={`${FIGURE} text-[1.75rem] sm:text-[2.5rem] ${r.pts ? '' : red}`}>{points(r.pts)}</span>
                <span className={`text-xs leading-none max-sm:sr-only sm:mt-1 ${r.ms < RUSHED_MS ? `font-bold ${red}` : on ? '' : 'text-ink-soft'}`}>{clock(r.ms)}</span>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** The end screen's crosstable: a row a day, a column a round, the points at the end. Today's row is yellow.
 *  `label` names a row that is not a date (the landing page's invented week). */
export function Crosstable({ rows, today, label, testid = 'session-week' }: { rows: DayRow[]; today: string; label?: (day: string) => string | undefined; testid?: string }) {
  const t = useT();
  const locale = useLocale();
  const cols = Math.max(SESSION_SIZE, ...rows.map((r) => r.rounds.length));
  return (
    <div className="relative overflow-x-auto">
      <table data-testid={testid} className="w-full sm:min-w-[36rem] border-collapse border-b-[1.5px] border-ink text-center">
        {/* a phone's day column is too narrow for the label: it stands over the table instead */}
        <caption className="sr-only text-start text-sm text-ink-soft max-sm:not-sr-only max-sm:pb-1 max-sm:ps-3">{t('home.session.week')}</caption>
        <thead>
          <tr className="text-sm text-ink-soft">
            <th scope="col" className="py-1.5 ps-3 text-start font-normal"><span className="max-sm:sr-only">{t('home.session.week')}</span></th>
            {Array.from({ length: cols }, (_, i) => <th key={i} scope="col" className="w-[9%] font-normal">{i + 1}</th>)}
            <th scope="col" className="sticky end-0 w-[9%] bg-paper px-1 sm:px-2 font-bold text-ink">{t('home.session.pts')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const on = row.day === today;
            const red = 'text-danger';
            return (
              <tr key={row.day} className={`border-t-[1.5px] border-ink ${on ? 'bg-now text-on-now' : 'bg-surface'}`}>
                <th scope="row" className="whitespace-nowrap py-2 ps-3 pe-2 text-start font-bold">
                  {on ? t('home.session.today') : label?.(row.day) ?? new Date(`${row.day}T12:00`).toLocaleDateString(locale, { weekday: 'short', day: 'numeric' })}
                </th>
                {Array.from({ length: cols }, (_, i) => {
                  const r = row.rounds[i];
                  return (
                    <td key={i} className={`border-s py-1.5 ${on ? 'border-ink' : 'border-rule'}`}>
                      {r && (
                        <>
                          <span className="sr-only">{t(verdict(r))}, </span>
                          <span aria-hidden="true" className={`${FIGURE} block text-[1.375rem] sm:text-[1.75rem] ${r.pts ? '' : red}`}>{points(r.pts)}</span>
                          <span className={`text-xs ${r.ms < RUSHED_MS ? `font-bold ${red}` : on ? '' : 'text-ink-soft'}`}>{clock(r.ms)}</span>
                        </>
                      )}
                    </td>
                  );
                })}
                <td className={`${FIGURE} sticky end-0 border-s-[1.5px] border-ink bg-inherit px-1 text-[1.375rem] sm:px-2 sm:text-[1.75rem]`}>{points(scoreOf(row.rounds))}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
