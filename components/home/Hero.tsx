'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Board from '@/components/Board';
import { San } from '@/components/chess/San';
import LastPanel from '@/components/comic/LastPanel';
import Send from '@/components/comic/Send';
import Strip from '@/components/comic/Strip';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { Button, ButtonLink } from '@/components/ui';
import { sentEarly } from '@/lib/earlySubmit';
import { judgeWith } from '@/lib/comic/judge';
import { Chess } from 'chess.js';
import { localeHref } from '@/lib/i18n/config';
import type { MsgKey } from '@/lib/i18n/t';
import { mistakeStrip, timeWords, type Panel } from '@/lib/comic/story';
import type { Engine } from '@/lib/engine/uci';
import { outcome } from '@/lib/games/filter';
import type { FirstMistake } from '@/lib/home/firstMistake';
import { judge, STORIES } from '@/lib/home/story';
import { validUsername, type Site } from '@/lib/import/check';
import { getOtto } from '@/lib/otto/book';
import { ottoSkipped } from '@/lib/settings';
import { waiting } from '@/lib/otto/play';
import { dayKey } from '@/lib/plan/day';
import { clock } from '@/lib/session';
import { RETURNING_KEY } from '@/lib/theme';
import type { GameRow } from '@/lib/types';
import { errorLine } from '@/lib/saving';

const GAMES = 20;
const SITE = { lichess: 'Lichess', chesscom: 'Chess.com' } as const;
const mark = (g: GameRow) => ({ win: '1', loss: '0', draw: '½' })[outcome(g) ?? 'draw'];

type Mine =
  | { at: 'fetch'; status: string }
  | { at: 'read'; site: Site; name: string; games: GameRow[]; on?: GameRow; fen?: string; last?: [string, string] }
  | { at: 'found'; site: Site; name: string; games: GameRow[]; m: FirstMistake }
  | { at: 'none'; text: string; again?: () => void };

/** /more, the first thing on it: a lost game as a comic whose last panel is theirs to play. With a name in the box,
 *  the comic is drawn from one of their own games instead. Nothing is stored before they say so. */
export default function Hero() {
  const t = useT();
  const locale = useLocale();
  const [i, setI] = useState(0); // the story on show
  const [end, setEnd] = useState<Panel>();
  const [mine, setMine] = useState<Mine>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState(''); // the name looked for last
  const work = useRef<AbortController>(null);
  const says = useRef<HTMLParagraphElement>(null);
  useEffect(() => () => work.current?.abort(), []);

  async function find(name: string, sites: Site[]) {
    work.current?.abort();
    const stop = work.current = new AbortController();
    const on = () => !stop.signal.aborted;
    setError(''); setEnd(undefined);
    setTyped(name);
    setMine({ at: 'fetch', status: t('home.mine.fetch') });
    requestAnimationFrame(() => says.current?.focus({ preventScroll: true }));
    let engine: Engine | undefined;
    stop.signal.addEventListener('abort', () => engine?.terminate());
    try {
      const { fetchLichess, fetchChesscom, playableRows } = await import('@/lib/import/fetch');
      const status = (s: string) => { if (on()) setMine({ at: 'fetch', status: s }); };
      let games: GameRow[] = [], site = sites[0], down = '';
      for (site of sites) {
        try {
          games = playableRows(await (site === 'lichess' ? fetchLichess : fetchChesscom)({ username: name, max: GAMES }, status, t));
        } catch (e) {
          const text = e instanceof TypeError ? t('import.unreachable') : (e as Error).message;
          if (text !== t('import.notFound', { name })) down ||= text;
        }
        if (games.length || !on()) break;
      }
      if (!on()) return;
      if (!games.length) { // most often a slip in the name: the box comes back with it, to correct
        setMine(undefined);
        return setError(down || t(sites.length > 1 ? 'home.mine.nobody' : 'home.mine.nobodySite', { name, site: SITE[site] }));
      }
      games.sort((a, b) => b.date - a.date);
      const base = { site, name, games };
      setMine({ at: 'read', ...base });
      const [{ Engine, pickEngineFile }, { firstMistake }] = await Promise.all([import('@/lib/engine/uci'), import('@/lib/home/firstMistake')]);
      if (!on()) return;
      engine = new Engine(new Worker(pickEngineFile(crossOriginIsolated)));
      const m = await firstMistake(games, engine, { signal: stop.signal,
        onRead: (r) => { if (on()) setMine({ at: 'read', ...base, on: r.game, fen: r.fen, last: [r.uci.slice(0, 2), r.uci.slice(2, 4)] }); } });
      if (!on()) return;
      setMine(m ? { at: 'found', ...base, m } : { at: 'none', text: t('home.mine.none', { count: games.length }) });
    } catch {
      if (on()) setMine({ at: 'none', text: t('home.mine.failed'), again: () => void find(name, sites) });
    } finally {
      engine?.terminate();
    }
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = String(new FormData(e.currentTarget).get('name') ?? '').trim();
    const sites = (['lichess', 'chesscom'] as const).filter((s) => validUsername(s, name));
    if (!sites.length) return setError(t('home.mine.badName'));
    void find(name, sites);
  }

  /** Keeps the games just read, so Today opens with them. */
  async function keep({ site, name }: { site: Site; name: string }) {
    setBusy(true); setError('');
    try {
      const [{ importLichess, importChesscom }, { adoptLichessName }, { keepStorage }] =
        await Promise.all([import('@/lib/import/fetch'), import('@/lib/settings'), import('@/lib/backup')]);
      await (site === 'lichess' ? importLichess : importChesscom)({ username: name, max: GAMES }, () => {}, t);
      await adoptLichessName(name, site).catch(() => {});
      void keepStorage().catch(() => {});
      try { localStorage.setItem(RETURNING_KEY, '1'); } catch { /* storage blocked: the flag is set again on load */ }
      location.assign(localeHref(locale, '/')); // Today, with the analysis resuming by itself
    } catch (e) {
      setError(e instanceof TypeError ? t('import.unreachable') : errorLine(e));
      setBusy(false);
    }
  }

  const own = mine?.at === 'found' ? mine : undefined;
  const reading = mine?.at === 'read' ? mine : undefined;
  const known = own ?? reading;
  const story = STORIES[i], secs = own?.m.spentMs === undefined ? undefined : Math.round(own.m.spentMs / 1000);
  const { fen, uci, line } = own?.m ?? story, best = own ? own.m.bestUci : story.best;
  const mineOwn = !!own;
  const panels = useMemo(() => {
    const [first, ...rest] = mistakeStrip({ fen, uci, line, time: secs === undefined ? undefined : timeWords(secs, locale) });
    // a built-in story is nobody's game here: its side plays the move, not "you"
    return [mineOwn ? first : { ...first, cap: { key: `comic.cap.story.${fen.split(' ')[1]}` as MsgKey, vars: { move: new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4) }).san } } }, ...rest];
  }, [fen, uci, line, secs, locale, mineOwn]);
  const key = own ? `${own.m.game.id}:${own.m.ply}` : story.id;
  const send = <Send comic={{ fen, uci, best, line, secs }} />;
  const other: Site | undefined = known && (known.site === 'lichess' ? 'chesscom' : 'lichess');
  const gameNo = own ? own.games.indexOf(own.m.game) : reading?.on ? reading.games.indexOf(reading.on) : -1;

  return (
    <section aria-labelledby="hero-h" className="c-stage">
      <div className="c-box c-title">
        <h1 id="hero-h" className={mine ? 'sr-only' : ''}>{t('home.hero.title')}</h1>
        {!mine ? (
          <>
            <p>{t('home.hero.lead')}</p>
            <form ref={sentEarly} onSubmit={submit} className="flex flex-wrap gap-3">
              <input name="name" required defaultValue={typed} autoFocus={!!error} aria-label={t('home.hero.name')} aria-describedby={error ? 'hero-error' : undefined} aria-invalid={!!error || undefined} placeholder={t('home.hero.name')}
                autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr"
                className="min-h-12 min-w-0 flex-[1_1_16rem] border-[length:var(--line)] border-ink bg-surface px-4 placeholder:text-ink-soft md:max-w-[26rem]" />
              <Button type="submit" variant="primary" className="px-6 max-sm:w-full">{t('home.hero.find')}</Button>
              <StartLink />
              <ButtonLink variant="quiet" href="/puzzles/rated">{t('home.hero.noName')}</ButtonLink>
            </form>
            {error && <p id="hero-error" role="alert" className="font-bold">{error}</p>}
            <p className="!text-sm text-ink-soft">{t('home.hero.free')}</p>
          </>
        ) : (
          <>
            <p ref={says} tabIndex={-1} role="status" data-testid="hero-says" className="c-ask text-balance outline-none"><San>
              {mine.at === 'fetch' ? mine.status : mine.at === 'none' ? mine.text : mine.at === 'read' ? t('home.mine.reading', { count: mine.games.length })
                : t(mine.m.spentMs === undefined ? 'home.mine.ask' : 'home.mine.askTime', { move: mine.m.san, time: clock(mine.m.spentMs ?? 0) })}
            </San></p>
            {reading && <p className="text-ink-soft">{t('home.mine.readingNote')}</p>}
            {known && (
              <ol aria-label={t('home.mine.games', { count: known.games.length })} className="grid grid-cols-10 border-2 border-ink bg-surface xl:grid-cols-[repeat(20,minmax(0,1fr))]">
                {known.games.map((g, n) => (
                  <li key={g.id} aria-current={n === gameNo || undefined} className={`grid h-10 place-content-center font-extrabold ${n === gameNo ? 'bg-now text-on-now' : ''}`}>{mark(g)}</li>
                ))}
              </ol>
            )}
            {error && <p role="alert" className="font-bold">{error}</p>}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {mine.at === 'none' && mine.again && <Button variant="primary" onClick={mine.again}>{t('puzzles.tryAgain')}</Button>}
              {mine.at === 'none' && <ButtonLink variant={mine.again ? 'secondary' : 'primary'} href="/import">{t('home.hero.import')}</ButtonLink>}
              {known && other && validUsername(other, known.name) && <Button variant="quiet" onClick={() => void find(known.name, [other])}>{t('home.mine.otherSite', { site: SITE[other] })}</Button>}
              <Button variant="quiet" onClick={() => { work.current?.abort(); setMine(undefined); setError(''); setEnd(undefined); }}>{t('home.mine.back')}</Button>
            </div>
          </>
        )}
      </div>
      {!mine || own ? (
        <>
          <Strip key={key} panels={panels} end={end} />
          <LastPanel key={`last:${key}`} fen={fen} uci={uci} best={best} worry={panels[1]?.on} whose={own ? undefined : 'story'} judge={own ? judgeWith(fen, best) : (u) => judge(story, u)} onEnd={setEnd}
            after={({ solved, took }) => own ? (
              <>
                {solved && own.m.spentMs !== undefined && <p className="basis-full">{t('home.session.now.game', { now: clock(took), game: clock(own.m.spentMs) })}</p>}
                <Button variant="primary" disabled={busy} onClick={() => void keep(own)}>{busy ? t('import.importing') : t('home.mine.keep', { count: own.games.length })}</Button>{send}
              </>
            ) : (
              // the third comic is the last one: from there the way on is the puzzles
              <>
                {i === STORIES.length - 1 && <ButtonLink variant="primary" href="/puzzles/rated">{t('home.hero.puzzles')}</ButtonLink>}
                <Button variant={i === STORIES.length - 1 ? 'secondary' : 'primary'} onClick={() => { setEnd(undefined); setI((i + 1) % STORIES.length); }}>{t('comic.next')}</Button>
                {i < STORIES.length - 1 && <ButtonLink variant="secondary" href="/puzzles/rated">{t('home.hero.puzzles')}</ButtonLink>}
                {send}
              </>
            )} />
        </>
      ) : (
        <>
          <div aria-hidden="true" className="c-strip" data-n="3"><div className="c-panel" /><div className="c-panel" /><div className="c-panel" /></div>
          <div className="c-box c-play">
            <div className="c-board"><Board fen={reading?.fen ?? fen} lastMove={reading?.last} orientation={reading?.on?.userColor === 'black' ? 'black' : 'white'} interactive={false} silent announce={false} /></div>
          </div>
        </>
      )}
    </section>
  );
}

/** For someone who has never played online: Otto's comic, or the puzzles once today's page is drawn (348) or Otto was skipped. */
function StartLink() {
  const t = useT();
  const { chosen, setLevel } = usePrefs();
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([getOtto(), ottoSkipped()]).then(([b, skipped]) => { if (live) setDrawn(skipped || !b.now && !waiting(b, dayKey(Date.now())).length); }, () => {});
    return () => { live = false; };
  }, []);
  return <ButtonLink className="px-6 max-sm:w-full" href={drawn ? '/puzzles/rated' : '/otto'} onClick={() => { if (!chosen) setLevel('new', true).catch(() => {}); }}>{t('home.hero.start')}</ButtonLink>;
}
