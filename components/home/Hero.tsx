'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Chess } from 'chess.js';
import Board, { type Promotion } from '@/components/Board';
import { San } from '@/components/chess/San';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { useReturning } from '@/components/home/ReturningFlag';
import { Button, ButtonLink } from '@/components/ui';
import { RingSquare } from '@/components/ui/Pen';
import type { Engine } from '@/lib/engine/uci';
import { outcome } from '@/lib/games/filter';
import type { FirstMistake } from '@/lib/home/firstMistake';
import { SAFE, SANS, STORY, STRONG, TIMES, TURN } from '@/lib/home/story';
import { validUsername, type Site } from '@/lib/import/check';
import type { MsgKey } from '@/lib/i18n/t';
import { RETURNING_KEY } from '@/lib/theme';
import type { GameRow } from '@/lib/types';

const GAMES = 20;
const SITE = { lichess: 'Lichess', chesscom: 'Chess.com' } as const;
const mark = (g: GameRow) => ({ win: '1', loss: '0', draw: '½' })[outcome(g) ?? 'draw'];
const clock = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

type Tried = { fen: string; last: [string, string]; note: MsgKey };
type Mine =
  | { at: 'fetch'; status: string }
  | { at: 'read'; site: Site; name: string; games: GameRow[]; on?: GameRow; fen?: string; last?: [string, string] }
  | { at: 'ask' | 'found' | 'shown'; site: Site; name: string; games: GameRow[]; m: FirstMistake; took?: number }
  | { at: 'none'; text: string };

/** The first screen for someone new: a game goes wrong by itself, runs back, and the better move is theirs to find.
 *  With a name in the box, the same board shows one of their own mistakes instead. Nothing is stored before they say so. */
export default function Hero() {
  const t = useT();
  const { animation, loaded } = usePrefs();
  const returning = useReturning();
  const [n, setN] = useState(TURN); // half-moves of the story on the board
  const [say, setSay] = useState<MsgKey>('home.story.start');
  const [ring, setRing] = useState<string>();
  const [back, setBack] = useState(false); // the moves were taken back: theirs to find now
  const [won, setWon] = useState<{ san: string; took?: number }>();
  const [tried, setTried] = useState<Tried>();
  const [mine, setMine] = useState<Mine>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [typed, setTyped] = useState(''); // the name looked for last
  const [round, setRound] = useState(0); // the story runs once per round
  const skipped = useRef(false);
  const since = useRef(0);
  const work = useRef<AbortController>(null);
  const says = useRef<HTMLParagraphElement>(null);

  const ready = loaded && !returning && !mine;
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms); });
    const yours = () => { setN(TURN); setRing(undefined); setBack(true); setSay('home.story.find'); since.current = Date.now(); };
    void (async () => {
      if (skipped.current || !animation || still()) return yours();
      const go = async (at: number, ms: number) => { if (alive && !skipped.current) setN(at); await wait(ms); return alive && !skipped.current; };
      await wait(1500);
      if (!alive || skipped.current) return;
      setSay('home.story.took'); setRing('e5');
      if (!await go(TURN + 1, 1900)) return;
      setRing(undefined);
      for (let i = TURN + 2; i <= SANS.length; i++) {
        if (i === TURN + 3) setSay('home.story.then');
        if (!await go(i, i < TURN + 3 ? 850 : 700)) return;
      }
      setSay('home.story.mate'); setRing('e1');
      await wait(2100);
      if (!alive || skipped.current) return;
      setSay('home.story.back'); setRing(undefined);
      await wait(700);
      for (let i = SANS.length - 1; i >= TURN; i--) if (!await go(i, 230)) return;
      yours();
    })();
    return () => { alive = false; };
  }, [ready, animation, round]);

  // a wrong move stays on the board for a moment, then the position comes back
  useEffect(() => {
    if (!tried) return;
    const h = setTimeout(() => setTried(undefined), 1100);
    return () => clearTimeout(h);
  }, [tried]);

  useEffect(() => () => work.current?.abort(), []);

  function skip() {
    skipped.current = true;
    setN(TURN); setRing(undefined); setBack(true); setSay('home.story.find');
    since.current = Date.now();
  }
  function again() {
    skipped.current = false;
    setN(TURN); setBack(false); setWon(undefined); setTried(undefined); setSay('home.story.start');
    setRound((r) => r + 1);
  }

  function onMove(from: string, to: string, promotion?: Promotion) {
    const at = mine && 'm' in mine ? mine.m.fen : STORY[TURN].fen;
    const m = new Chess(at).move({ from, to, promotion });
    const show = (note: MsgKey) => setTried({ fen: m.after, last: [from, to], note });
    if (mine && 'm' in mine) {
      if (m.lan === mine.m.bestUci) return setMine({ ...mine, at: 'found', took: Date.now() - since.current });
      return show(m.lan === mine.m.uci ? 'home.story.same' : 'home.story.wrong');
    }
    if (STRONG.includes(m.san)) { setWon({ san: m.san, took: Date.now() - since.current }); setSay('home.story.found'); return; }
    show(m.lan === 'f3e5' ? 'home.story.same' : SAFE.includes(m.san) ? 'home.story.safe' : 'home.story.wrong');
  }

  async function find(name: string, sites: Site[]) {
    work.current?.abort();
    const stop = work.current = new AbortController();
    const on = () => !stop.signal.aborted;
    setError(''); setTried(undefined);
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
      since.current = Date.now();
      setMine(m ? { at: 'ask', ...base, m } : { at: 'none', text: t('home.mine.none', { count: games.length }) });
    } catch {
      if (on()) setMine({ at: 'none', text: t('home.mine.failed') });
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
      location.reload(); // Today, with the analysis resuming by itself
    } catch (e) {
      setError(e instanceof TypeError ? t('import.unreachable') : (e as Error).message);
      setBusy(false);
    }
  }

  const own = mine && 'm' in mine ? mine : undefined;
  const reading = mine?.at === 'read' ? mine : undefined;
  const asking = own ? own.at === 'ask' : !mine && back && !won;
  const black = own ? own.m.game.userColor === 'black' : reading?.on?.userColor === 'black';
  // the position on the board, the last move in it, and the answer once it is given
  const answer = own && own.at !== 'ask' ? new Chess(own.m.fen).move({ from: own.m.bestUci.slice(0, 2), to: own.m.bestUci.slice(2, 4), promotion: own.m.bestUci[4] })
    : won ? new Chess(STORY[TURN].fen).move(won.san) : undefined;
  const pos: { fen: string; last?: [string, string] } = tried ?? (answer ? { fen: answer.after, last: [answer.from, answer.to] }
    : own ? { fen: own.m.fen, last: [own.m.prevUci.slice(0, 2), own.m.prevUci.slice(2, 4)] }
    : reading?.fen ? { fen: reading.fen, last: reading.last } : STORY[mine ? TURN : n]);

  const gameNo = own ? own.games.indexOf(own.m.game) : reading?.on ? reading.games.indexOf(reading.on) : -1;
  const games = own?.games ?? reading?.games;
  const line = tried ? t(tried.note)
    : !mine ? t(say)
    : mine.at === 'fetch' ? mine.status
    : mine.at === 'none' ? mine.text
    : mine.at === 'read' ? t('home.mine.reading', { count: mine.games.length })
    : mine.at === 'ask' ? t(own!.m.spentMs === undefined ? 'home.mine.ask' : 'home.mine.askTime', { move: own!.m.san, time: clock(own!.m.spentMs ?? 0) })
    : mine.at === 'found' ? t('home.story.found') : t('home.mine.shown', { move: answer!.san });

  const then = own ? own.m.spentMs && clock(own.m.spentMs) : TIMES[3];
  const took = own ? own.took : won?.took;
  const compare = (own?.at === 'found' || won?.took !== undefined) && took !== undefined && (
    <div className="flex" data-testid="hero-compare">
      {([['0', 'home.story.thenTime', then], ['1', 'home.story.nowTime', clock(took)]] as const).map(([r, k, time]) => (
        <p key={r} className="-me-0.5 grid h-24 w-28 place-content-center border-2 border-ink bg-surface text-center">
          <span className={`font-num text-[2.75rem] font-bold leading-none ${r === '0' ? 'text-danger' : ''}`}>{r}</span>
          <span className="mt-1 text-sm text-ink-soft">{time ? t(k, { time }) : t(k === 'home.story.thenTime' ? 'home.story.then0' : 'home.story.now0')}</span>
        </p>
      ))}
    </div>
  );

  return (
    <section aria-labelledby="hero-h" className="home-hero returning-hide">
      <div className={`hero-words ${mine ? '' : 'max-lg:order-1'}`}>
        {!returning && <h1 id="hero-h" className={mine ? 'sr-only' : 'hero-title font-display font-extrabold text-balance'}>{t('home.hero.title')}</h1>}
        {!mine && <p className="hero-lead max-w-[30em] text-ink-soft">{t('home.hero.lead')}</p>}

        {mine && (
          <div className="grid gap-5">
            {games && (
              <ol aria-label={t('home.mine.games', { count: games.length })} className="grid grid-cols-10 border-2 border-ink bg-surface sm:grid-cols-[repeat(20,minmax(0,1fr))]">
                {games.map((g, i) => (
                  <li key={g.id} aria-current={i === gameNo || undefined}
                    className={`grid h-12 place-content-center border-rule font-num text-title font-bold not-first:border-s max-sm:nth-[11]:border-s-0 ${i === gameNo ? 'bg-now text-on-now' : ''}`}>
                    {own?.at === 'found' && i === gameNo ? '1' : mark(g)}
                  </li>
                ))}
              </ol>
            )}
            <p ref={says} tabIndex={-1} role="status" data-testid="hero-says" className="hero-says font-display font-bold text-balance outline-none"><San>{line}</San></p>
            {own && <p className="hero-lead max-w-[30em] text-ink-soft">
              {own.at === 'ask' ? t(black ? 'home.mine.askBlack' : 'home.mine.askWhite') : <San>{t('home.mine.why', { played: own.m.san, best: answer!.san })}</San>}
            </p>}
            {reading && <p className="hero-lead max-w-[30em] text-ink-soft">{t('home.mine.readingNote')}</p>}
            {compare}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              {own?.at === 'ask' && <Button variant="quiet" onClick={() => { setTried(undefined); setMine({ ...own, at: 'shown' }); }}>{t('home.demo.show')}</Button>}
              {own && own.at !== 'ask' && <Button variant="primary" disabled={busy} onClick={() => void keep(own)}>{busy ? t('import.importing') : t('home.mine.keep', { count: own.games.length })}</Button>}
              {mine.at === 'none' && <ButtonLink variant="primary" href="/import">{t('home.hero.import')}</ButtonLink>}
              {(own || reading) && validUsername(other((own ?? reading)!.site), (own ?? reading)!.name) &&
                <Button variant="quiet" onClick={() => void find((own ?? reading)!.name, [other((own ?? reading)!.site)])}>{t('home.mine.otherSite', { site: SITE[other((own ?? reading)!.site)] })}</Button>}
              <Button variant="quiet" onClick={() => { work.current?.abort(); setMine(undefined); setError(''); again(); }}>{t('home.mine.back')}</Button>
            </div>
          </div>
        )}

        {!mine && (
          <form onSubmit={submit} className="flex max-w-[35rem] flex-wrap gap-2.5">
            <input name="name" required defaultValue={typed} autoFocus={!!error} aria-label={t('home.hero.name')} aria-describedby={error ? 'hero-error' : undefined} aria-invalid={!!error || undefined} placeholder={t('home.hero.name')}
              autoComplete="off" autoCapitalize="none" spellCheck={false} dir="ltr"
              className="h-14 min-w-0 flex-[1_1_16rem] rounded-sm border-2 border-ink bg-surface px-4 text-title font-normal placeholder:text-base placeholder:text-ink-soft" />
            <Button type="submit" variant="primary" className="h-14 flex-auto px-6 sm:flex-none">{t('home.hero.find')}</Button>
          </form>
        )}
        {error && <p id="hero-error" role="alert" className="font-medium">{error}</p>}
        {!mine && won && <div className="flex flex-wrap items-center gap-5">{compare}<p className="max-w-[24rem]"><San>{t(won.san === 'O-O' ? 'home.story.castled' : 'home.story.bait')}</San></p></div>}
        {!mine && !won && <>
          <StartLink />
          <p className="text-sm text-ink-soft">{t('home.hero.free')}</p>
        </>}
      </div>

      <div className="hero-board">
        {!mine && (
          <div className="mb-2 flex min-h-11 items-end justify-between gap-4">
            <p role="status" data-testid="hero-says" className="font-display text-section font-bold leading-none">{line}</p>
            <span className="flex shrink-0 gap-4">
              {asking && <Button variant="quiet" onClick={() => { setTried(undefined); setWon({ san: 'Nxd4' }); setSay('home.story.shown'); }}>{t('home.demo.show')}</Button>}
              <Button variant="quiet" onClick={back ? again : skip}>{t(back ? 'home.story.again' : 'home.story.skip')}</Button>
            </span>
          </div>
        )}
        <div className="relative">
          <Board fen={pos.fen} lastMove={pos.last} orientation={black ? 'black' : 'white'} interactive={asking && !tried} silent={!asking && !tried && !answer} announce={false} onMove={onMove} />
          {ring && !mine && <RingSquare square={ring} />}
        </div>
        {!mine && <Strip n={n} back={back} />}
      </div>
    </section>
  );
}

const other = (s: Site): Site => (s === 'lichess' ? 'chesscom' : 'lichess');

/** For someone who has never played online: an easy puzzle at once. */
function StartLink() {
  const t = useT();
  const { chosen, setLevel } = usePrefs();
  return <ButtonLink className="h-14 px-6 sm:justify-self-start" href="/puzzles/rated" onClick={() => { if (!chosen) setLevel('new', true).catch(() => {}); }}>{t('home.hero.start')}</ButtonLink>;
}

/** The game's moves under the board, a cell each; taken back, they are struck out. */
function Strip({ n, back }: { n: number; back: boolean }) {
  const t = useT();
  return (
    <ol aria-label={t('play.movesLabel')} data-testid="hero-moves" className="hero-moves grid grid-cols-7 border-2 border-t-0 border-ink bg-surface">
      {Array.from({ length: SANS.length / 2 }, (_, i) => {
        const on = back ? i === TURN / 2 : Math.floor((n - 1) / 2) === i, gone = back && i >= TURN / 2, bad = i === TURN / 2;
        const cell = (j: number) => ((j < n || gone) && <span className={`block ${gone ? 'line-through' : ''} ${bad && j % 2 === 0 ? 'text-danger' : ''}`}><San>{SANS[j]}</San></span>);
        return (
          <li key={i} className={`relative overflow-hidden px-1.5 pt-1 text-sm font-semibold not-first:border-s not-first:border-rule sm:px-2.5 ${on ? 'bg-now text-on-now' : gone ? 'text-ink-soft' : ''}`}>
            {cell(2 * i)}{cell(2 * i + 1)}
            {(2 * i < n || gone) && TIMES[i] && <span className="block text-xs font-normal">{TIMES[i]}</span>}
          </li>
        );
      })}
    </ol>
  );
}
