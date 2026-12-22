'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Board from '@/components/Board';
import { San, figurines } from '@/components/chess/San';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import MoveInput from '@/components/play/MoveInput';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { Button, Field, Placeholder } from '@/components/ui';
import { Segmented } from '@/components/ui/Segmented';
import { db } from '@/lib/db';
import { addGames, movesOf } from '@/lib/games';
import { localeHref } from '@/lib/i18n/config';
import { pgnToGame } from '@/lib/import/map';
import { BOT_EVENT, BOT_LEVELS, botName, displayName } from '@/lib/names';
import { openingName } from '@/lib/openings';
import { after, guide, guideFor, GUIDES, loadGuide, numbered, type GuideId, type GuideText } from '@/lib/openings/guides';
import { parsePgn } from '@/lib/pgn/parse';
import { pgn, resign, resultText, toSan, turn, type Side } from '@/lib/play/game';
import { commonStart, onLine, parseGame, PLAY_KEY, stateOf, takeBack, type OpeningGame } from '@/lib/play/openingGame';
import { createOpponent, type Opponent, type OpponentSpec } from '@/lib/play/opponents';
import { pgnPlayerName } from '@/lib/settings';
import { moveWords } from '@/lib/speech/moves';
import { PlanList } from './GuideView';
import { useOpeningNames } from './names';
import { Split } from './parts';

const BOOK_MS = 500; // a main-line reply comes at once: wait, so the move is seen
const OWN_MAX = 8, OWN_SAMPLE = 10, OWN_PLIES = 8, NAME_PLIES = 4;
type Names = Record<GuideId, string>;
/** What the setup offers: a guide's opening, one from the player's games, or none. */
type Choice = { key: string; guide?: GuideId; own?: string; line: string[]; side?: Side };

const keep = (g: OpeningGame | null) => {
  try { if (g) localStorage.setItem(PLAY_KEY, JSON.stringify(g)); else localStorage.removeItem(PLAY_KEY); } catch { /* storage blocked: the game lives while the page is open */ }
};
const kept = () => { try { return parseGame(localStorage.getItem(PLAY_KEY)); } catch { return null; } };
const playing = (g: OpeningGame) => stateOf(g).status === 'playing';
const guideChoice = (id: GuideId): Choice => { const g = guide(id)!; return { key: id, guide: id, line: g.line.slice(0, g.start), side: g.side }; };

/** The openings of the player's games, most played first, each with the moves most of its games start with; `asked` is
 *  among them however rarely it was played. Named as the profile names them (openingStats). */
async function ownChoices(asked: string | null): Promise<Choice[]> {
  const groups = new Map<string, { name: string; side: Side; pgns: string[] }>();
  const games = (await db.games.orderBy('date').reverse().toArray()).filter((g) => !g.pgn.includes('[FEN "')); // a game from a set-up position has no opening
  // no header: the name is the first moves, which the analysis has stored
  const first = new Map<string, string[]>();
  for (const m of await movesOf(games.filter((g) => openingName(g.pgn, []) === '?').map((g) => g.id), NAME_PLIES)) (first.get(m.gameId) ?? first.set(m.gameId, []).get(m.gameId)!).push(m.san);
  for (const g of games) {
    const name = openingName(g.pgn, first.get(g.id) ?? []), side = g.userColor === 'white' ? 'w' : 'b', key = `${side}:${name}`;
    if (name === '?') continue;
    (groups.get(key) ?? groups.set(key, { name, side, pgns: [] }).get(key)!).pgns.push(g.pgn);
  }
  return [...groups].sort((a, b) => b[1].pgns.length - a[1].pgns.length)
    .filter(([, x], i) => i < OWN_MAX || x.name === asked).flatMap(([key, { name, side, pgns }]) => {
    const g = guideFor(name);
    if (g) return [{ ...guideChoice(g.id), key, own: name, side }];
    const lines = pgns.slice(0, OWN_SAMPLE).flatMap((p) => { try { return [parsePgn(p).plies.map((m) => m.san)]; } catch { return []; } });
    const shared = commonStart(lines), line = shared.length ? shared : lines[0]?.slice(0, OWN_PLIES) ?? []; // nothing in common: as the latest game went
    return line.length ? [{ key, own: name, line, side }] : [];
  });
}

export default function PlayOpening({ names }: { names: Names }) {
  const t = useT();
  const q = useSearchParams();
  const asked = guide(q.get('opening'))?.id, askedOwn = q.get('own'), askedSide = q.get('side');
  const [game, setGame] = useState<OpeningGame | null>(null);
  const [other, setOther] = useState<OpeningGame | null>(null); // an unfinished game of another opening than the one asked for
  const [ready, setReady] = useState(false);
  const [spec, setSpec] = useState<OpponentSpec>({ kind: 'bot', level: 1 }); // here, so the next game offers the same opponent
  useEffect(() => {
    const g = kept();
    // one read of what the last visit left; the server cannot know it
    /* eslint-disable react-hooks/set-state-in-effect */
    if (g && !(asked || askedOwn)) setGame(g);
    else if (g && playing(g)) { if (asked && g.guide === asked) setGame(g); else setOther(g); }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [asked, askedOwn]);
  const update = (g: OpeningGame) => { keep(g); setGame(g); setOther(null); };
  // the address asked for an opening; once a game is on, a reload is to show that game, its result included
  const begin = (g: OpeningGame) => { update(g); window.history.replaceState(null, '', window.location.pathname); };
  if (!ready) return <Placeholder label={t('puzzles.loading')} className="h-96" />;
  // an unfinished game stays kept, and offered, until another one starts
  const leave = (g: OpeningGame) => { if (playing(g)) setOther(g); else keep(null); setGame(null); };
  if (game) return <Game game={game} names={names} update={update} leave={() => leave(game)} />;
  return <Setup names={names} asked={asked} askedOwn={askedOwn} askedSide={askedSide === 'w' || askedSide === 'b' ? askedSide : undefined}
    other={other} spec={spec} setSpec={setSpec} onStart={begin} />;
}

const nameOf = (g: Pick<OpeningGame, 'guide' | 'own'>, names: Names, named: (own: string) => string, none: string) => (g.guide ? names[g.guide] : g.own ? named(g.own) : none);
const title = (text: string, ref?: React.Ref<HTMLHeadingElement>) => <h1 ref={ref} tabIndex={-1} className="font-display text-section font-bold text-balance outline-none">{text}</h1>;

function Setup({ names, asked, askedOwn, askedSide, other, spec, setSpec, onStart }: {
  names: Names; asked?: GuideId; askedOwn: string | null; askedSide?: Side; other: OpeningGame | null;
  spec: OpponentSpec; setSpec: (s: OpponentSpec) => void; onStart: (g: OpeningGame) => void;
}) {
  const t = useT();
  const named = useOpeningNames();
  const [read, setOwn] = useState<Choice[]>(); // undefined: still reading
  const guides = useMemo(() => GUIDES.map((g) => guideChoice(g.id)), []);
  const [picked, setPicked] = useState<string>();
  const [sidePicked, setSide] = useState<Side>();
  const [elo, setElo] = useState(spec.kind === 'stockfish' ? spec.elo : 2000);
  useEffect(() => {
    let live = true;
    ownChoices(askedOwn).then((c) => live && setOwn(c), () => live && setOwn([])); // no games to read: the guides are enough
    return () => { live = false; };
  }, [askedOwn]);
  if (askedOwn && !read) return <Placeholder label={t('puzzles.loading')} className="h-96" />;
  const own = read ?? [];
  const none: Choice = { key: '', line: [] };
  const fromQuery = askedOwn ? own.find((c) => c.own === askedOwn && (!askedSide || c.side === askedSide)) : undefined;
  const missing = askedOwn && !fromQuery && picked === undefined;
  const choice = picked === undefined ? fromQuery ?? (missing ? none : guideChoice(asked ?? GUIDES[0].id)) : [...guides, ...own].find((c) => c.key === picked) ?? none;
  const you = sidePicked ?? (picked === undefined ? askedSide : undefined) ?? choice.side ?? 'w';
  const pos = after(choice.line);
  const start = () => {
    onStart({ ...(choice.guide ? { guide: choice.guide } : choice.own && { own: choice.own }), start: choice.line.length, moves: choice.line, you, spec });
  };
  const radio = (label: string, checked: boolean, on: () => void) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-rule-soft py-1.5">
      <input type="radio" name="opponent" checked={checked} onChange={on} className="size-5 shrink-0 accent-[var(--accent)]" />
      <span>{label}</span>
    </label>
  );
  return (
    <Split label={t('openings.play.title')} head={title(t('openings.play.title'))}
      board={<Board fen={pos.fen} lastMove={pos.lastMove} orientation={you === 'w' ? 'white' : 'black'} interactive={false} announce={false} />}>
      {other && (
        <div data-testid="play-kept" className="flex flex-wrap items-center gap-x-5 border-y-[1.5px] border-ink py-1">
          <p>{t('openings.play.kept', { name: nameOf(other, names, named, t('openings.play.none')) })}</p>
          <Button variant="quiet" onClick={() => onStart(other)}>{t('openings.play.continue')}</Button>
        </div>
      )}
      {missing && <p role="status" className="max-w-[40rem]">{t('openings.play.missing', { name: askedOwn })}</p>}
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); start(); }}>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <div className="min-w-0 flex-1 basis-56"><Field label={t('openings.play.which')}>
            <select value={choice.key} onChange={(e) => { setPicked(e.target.value); setSide(undefined); }}>
              <optgroup label={t('openings.guides')}>{guides.map((c) => <option key={c.key} value={c.key}>{names[c.guide!]}</option>)}</optgroup>
              {own.length > 0 && <optgroup label={t('openings.play.fromGames')}>{own.map((c) => <option key={c.key} value={c.key}>{c.guide ? names[c.guide] : named(c.own!, own.map((x) => x.own!))} · {t(`play.colour.${c.side!}`)}</option>)}</optgroup>}
              <option value="">{t('openings.play.none')}</option>
            </select>
          </Field></div>
          <div>
            <p className="mb-1.5 text-sm font-medium">{t('play.yourColour')}</p>
            <Segmented label={t('play.yourColour')} value={you} onChange={setSide} options={(['w', 'b'] as const).map((v) => ({ value: v, label: t(`play.colour.${v}`) }))} />
          </div>
        </div>
        <p className="text-ink-soft">{choice.line.length ? figurines(t('openings.play.after', { moves: choice.line.map((m, i) => (i % 2 ? m : numbered(choice.line, i))).join(' ') })) : t('openings.play.fromStart')}</p>
        <fieldset>
          <legend className="font-bold">{t('play.opponent')}</legend>
          <div className="mt-1 border-t-[1.5px] border-ink">
            {BOT_LEVELS.map((level) => <div key={level}>{radio(`${t(`games.bot.${level}`)}: ${t(`openings.bot.${level}`)}`, spec.kind === 'bot' && spec.level === level, () => setSpec({ kind: 'bot', level }))}</div>)}
            {radio(t('openings.bot.stockfish'), spec.kind === 'stockfish', () => setSpec({ kind: 'stockfish', elo }))}
          </div>
          {spec.kind === 'stockfish' && (
            <div className="mt-2 flex max-w-sm items-center gap-3">
              <input type="range" aria-label={t('play.stockfishElo')} min={1400} max={3000} step={100} value={elo} className="min-h-11 min-w-0 flex-1 accent-[var(--accent)]"
                onChange={(e) => { const n = Number(e.target.value); setElo(n); setSpec({ kind: 'stockfish', elo: n }); }} />
              <span className="font-bold tabular-nums">{t('play.elo', { elo })}</span>
            </div>
          )}
        </fieldset>
        <Button type="submit" variant="primary" className="min-w-32">{t('play.start')}</Button>
      </form>
    </Split>
  );
}

const PGN_DATE = (d: Date) => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;

function Game({ game, names, update, leave }: { game: OpeningGame; names: Names; update: (g: OpeningGame) => void; leave: () => void }) {
  const t = useT();
  const named = useOpeningNames();
  const locale = useLocale();
  const router = useRouter();
  const [text, setText] = useState<GuideText>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [saveError, setSaveError] = useState('');
  const bot = useRef<Opponent | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // the setup it replaces is longer and its button is gone: start at the top, with the focus on the game
  useEffect(() => { window.scrollTo(0, 0); heading.current?.focus({ preventScroll: true }); }, []);
  const latest = useRef(update);
  useEffect(() => { latest.current = update; });
  useEffect(() => () => { bot.current?.dispose(); bot.current = null; }, []);
  useEffect(() => {
    let live = true;
    if (game.guide) loadGuide(locale, game.guide).then((x) => live && setText(x), () => {}); // offline: the game goes on without the words
    return () => { live = false; };
  }, [game.guide, locale]);

  const state = useMemo(() => stateOf(game), [game]);
  const over = state.status !== 'playing';
  const yours = !over && turn(state) === game.you;
  const { next, left } = onLine(game);
  const stored = game.spec.kind === 'stockfish' ? `Stockfish ${game.spec.elo}` : botName(game.spec.level);
  const name = displayName(stored, t); // the words the opponent was picked by
  const result = resultText(state, game.you, t);

  // the bot's move: the main line's while the game follows it, then its own
  useEffect(() => {
    if (over || yours) return;
    let live = true;
    const reply = async () => {
      if (next) { await new Promise((r) => setTimeout(r, BOOK_MS)); return next; }
      const uci = await (bot.current ??= createOpponent(game.spec, t)).move(state.fen);
      const san = uci && toSan(state.fen, uci);
      if (!san) throw new Error(`bad bot move: ${uci}`);
      return san;
    };
    reply().then((san) => { if (live) latest.current({ ...game, moves: [...game.moves, san] }); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [game, state, over, yours, next, t, tries]);

  const play = (san: string | null) => { if (san && yours) update({ ...game, moves: [...game.moves, san] }); };
  const back = takeBack(game);
  const redo = () => { setFailed(false); setTries((n) => n + 1); };
  async function review() {
    try {
      let id = game.saved && (await db.games.get(game.saved)) ? game.saved : undefined; // it may have been deleted from Games since
      if (!id) {
        const me = await pgnPlayerName(), g = guide(game.guide), now = new Date();
        const [white, black] = game.you === 'w' ? [me, stored] : [stored, me];
        const row = await pgnToGame(pgn(state, white, black, { Event: BOT_EVENT, Date: PGN_DATE(now), ...(g && { Opening: g.families[0], ECO: g.eco }) }), game.you === 'w' ? 'white' : 'black', now.getTime());
        await addGames([row!]);
        id = row!.id;
        update({ ...game, saved: id });
        void import('@/lib/analysis/queue').then(({ queue }) => { queue.prioritise(id!); void queue.start(); });
      }
      router.push(localeHref(locale, `/games/${encodeURIComponent(id)}`));
    } catch (e) {
      setSaveError((e as Error).message);
    }
  }

  const n = game.moves.length;
  const lastWasBots = n > game.start && (n % 2 ? 'w' : 'b') !== game.you;
  // the words on the opening: while it is followed, the bot's last move and its idea; then what was usual, for two moves
  const note = left !== undefined
    ? n - left <= 2 && <><San>{t('openings.play.left', { san: numbered(guide(game.guide)!.line, left) })}</San> {text && figurines(text.moves[left][0])}</>
    : next ? (lastWasBots && text ? <><San className="font-bold">{numbered(game.moves, n - 1)}</San> {text.moves[n - 1][0]}</> : t('openings.play.on'))
      : game.guide && n - guide(game.guide)!.line.length <= 2 && t('openings.play.over');
  const plan = !over && !next && text?.plans[game.you];
  const pos = after(game.moves);
  const last = game.moves.at(-1);
  return (
    <Split label={t('play.gameLabel')} head={(
      <>
        {title(nameOf(game, names, named, t('openings.play.title')), heading)}
        <p className="mt-1 text-ink-soft">{t(`play.youPlay.${game.you}`)} {t('play.opponent')}: {name}</p>
      </>
    )} board={(
      <Board fen={state.fen} lastMove={pos.lastMove} orientation={game.you === 'w' ? 'white' : 'black'} interactive={yours} announce={false}
        onMove={(from, to, promo) => play(toSan(state.fen, from + to + (promo ?? '')))} />
    )}>
      <p role="status" data-testid="play-announce" className="sr-only">
        {n > game.start && last ? (lastWasBots ? t('play.theyPlayed', { name, move: moveWords(last, t) }) : t('play.youPlayed', { move: moveWords(last, t) })) : ''}
      </p>
      {over ? (
        <ResultBlock verdict={result} verdictTestid="play-result" actions={(
          <>
            <Button variant="primary" onClick={review}>{t('openings.play.review')}</Button>
            <Button variant="quiet" onClick={() => update({ ...game, moves: game.moves.slice(0, game.start), resigned: undefined, saved: undefined })}>{t('openings.play.again')}</Button>
            <Button variant="quiet" onClick={leave}>{t('play.newGame')}</Button>
          </>
        )}><p className="max-w-[40rem]">{t('openings.play.reviewNote')}</p></ResultBlock>
      ) : (
        <>
          {game.guide && <p aria-live="polite" data-testid="play-note" className="min-h-12 max-w-[40rem]">{note}</p>}
          <MoveInput fen={state.fen} onMove={play} disabled={!yours} />
          <p className="min-h-6 text-ink-soft">{!yours && !failed && t('play.thinking', { name })}</p>
        </>
      )}
      {saveError && <p role="alert" className="text-danger">{t('openings.play.saveFailed', { error: saveError })}</p>}
      {failed && (
        <div role="alert" className="space-y-2">
          <p className="font-bold text-danger">{t('play.botFailed')}</p>
          <Button onClick={redo}>{t('play.tryAgain')}</Button>
        </div>
      )}
      <div className="max-h-40 overflow-y-auto"><LineList moves={game.moves} label={t('play.movesLabel')} /></div>
      {!over && (
        <div className="flex flex-wrap gap-x-5 gap-y-3">
          <Button disabled={back === game} onClick={() => { setFailed(false); update(back); }}>{t('openings.play.takeBack')}</Button>
          <Button onClick={() => { const r = resign(state, game.you); if (r !== state) update({ ...game, resigned: true }); }}>{t('play.resign')}</Button>
          <Button variant="quiet" onClick={leave}>{t('play.newGame')}</Button>
          {game.guide && <Link href={`/openings/${game.guide}`} className="link min-h-11 content-center">{t('openings.play.guide')}</Link>}
        </div>
      )}
      {plan && (
        <div className="max-w-[40rem]">
          <h2 className="font-bold">{t('openings.play.plan')}</h2>
          <PlanList items={plan} />
        </div>
      )}
    </Split>
  );
}

/** The moves as a score sheet's line, the last one marked. */
function LineList({ moves, label }: { moves: string[]; label: string }) {
  return (
    <ol aria-label={label} dir="ltr" className="flex flex-wrap gap-x-2 tabular-nums">
      {moves.map((m, i) => <li key={i} className={i === moves.length - 1 ? 'bg-now px-1 text-on-now' : ''}>{figurines(i % 2 ? m : numbered(moves, i))}</li>)}
    </ol>
  );
}
