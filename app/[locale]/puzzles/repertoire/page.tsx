'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from '@/components/LocaleLink';
import DrillHeader from '@/components/puzzle/DrillHeader';
import PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import { repertoireCard } from '@/components/puzzle/repertoireCard';
import { DaySet } from '@/lib/plan/day';
import { currentCards, FEW_LINES, lineGroups, loadRepertoire, NEW_MAX, NEW_MIN, numberedPath, repertoirePgn, reviewLine, setNewPerDay, type RepLine, loadCards } from '@/lib/openings/repertoire';
import { disposeRefuteEngine } from '@/lib/puzzles/refute';
import { loadRepairs, repairPlayOut, type Saved } from '@/lib/openings/repair';
import { downloadPgn } from '@/lib/pgn/export';
import { Chess } from 'chess.js';
import ForLine from '@/components/puzzle/ForLine';
import { Button, ButtonLink, PageHeader, SectionHead, Segmented } from '@/components/ui';
import type { Side } from '@/lib/prep';
import { TabPanel, Tabs } from '@/components/ui/Tabs';
import { useT } from '@/components/i18n/I18nProvider';
import Books from './Books';
import Departures from './Departures';
import Repairs from './Repairs';
import Explore from './Explore';
import { ChapterList, LineDrill, type Playing } from './Lines';
import { figurines } from '@/components/chess/San';
import { errorLine } from '@/lib/saving';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
type Data = Awaited<ReturnType<typeof loadRepertoire>>;
type Tab = 'drill' | 'lines' | 'board' | 'files';
const SIDE_KEY = 'blindspot:repSide'; // this viewer's White / Black choice
const storedSide = (): Side | null => {
  let v: string | null = null;
  try { v = localStorage.getItem(SIDE_KEY); } catch {} // private mode: the colour with more lines
  return v === 'white' || v === 'black' ? v : null;
};
const isSide = (v: string | undefined): v is Side => v === 'white' || v === 'black';

const sanOf = (fen: string, uci: string) => { try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return uci; } };

export default function RepertoirePage() {
  const t = useT();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const [skip, setSkip] = useState<ReadonlySet<string>>(new Set()); // drilled here today: what `drilled` held at the last read
  const drilled = useRef(new DaySet());
  const [playing, setPlaying] = useState<Playing | null>(null); // line mode
  const [picked, setTab] = useState<Tab | null>(null);
  const [repairs, setRepairs] = useState<Saved[]>([]);
  const [focus, setFocus] = useState<string | null>(null); // ?line=: the line to drill first (opening repair)
  const arrived = useRef<string | null>(null); // the address already acted on: a reload must not move the tab again
  const [chosen, setChosen] = useState<Side | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([loadRepertoire(), loadRepairs()]).then(([d, r]) => {
      if (!alive) return;
      const q = new URLSearchParams(window.location.search);
      setFocus(q.get('line'));
      // this page waits in a hidden <Activity> with the tab you left it on, so a new address picks the tab itself
      const fresh = arrived.current !== window.location.search;
      if (fresh) setTab((p) => (q.get('line') ? 'drill' : q.get('tab') === 'lines' ? 'lines' : p));
      // a line's id starts with its colour: ?line= shows that colour
      const side = q.get('line')?.split(':')[0];
      setChosen((c) => (fresh && isSide(side) ? side : c ?? storedSide()));
      arrived.current = window.location.search;
      setRepairs(r);
      setSkip(new Set(drilled.current.today()));
      setData(d);
    }, (e) => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [tick]);

  useEffect(() => disposeRefuteEngine, []); // free the Stockfish worker a move off your line may have started

  // one colour at a time (the choice above the tabs), when both have lines; the default is the one with more
  const count = (c: Side) => data?.lines.filter((l) => l.color === c).length ?? 0;
  const both = count('white') > 0 && count('black') > 0;
  const color: Side = both && chosen ? chosen : count('white') >= count('black') ? 'white' : 'black';
  const view = useMemo(() => {
    if (!data || !both) return data;
    const mine = (l: { color: Side }) => l.color === color;
    return { ...data, lines: data.lines.filter(mine), due: data.due.filter(mine), fileLines: data.fileLines.filter(mine),
      books: data.books.filter(mine), games: data.games.filter((g) => g.userColor === color) };
  }, [data, both, color]);
  const pickSide = (c: Side) => {
    setChosen(c);
    try { localStorage.setItem(SIDE_KEY, c); } catch {} // private mode: kept for this visit
  };

  if (error) return <main className={MAIN} role="alert">{t('puzzles.loadFailedDetail', { error })}</main>;
  if (!data || !view) return <main className={MAIN}>{t('puzzles.loading')}</main>;

  const { lines, due, books } = view;
  const all = data.lines;
  const inferred = all.filter((l) => !l.book); // imported lines are listed by repertoire, in Books
  // past a book's depth a repaired line is no card: the files' lines have it
  const line = (focus && !skip.has(focus) ? [...lines, ...view.fileLines].find((l) => l.id === focus) : undefined) ?? due.find((l) => !skip.has(l.id));
  const fix = line && repairs.find((r) => r.id === line.id && !r.playedOut);
  const playOut = fix && repairPlayOut(fix); // a repaired line's step after the drill
  // the title's fact and the strayed count are the chosen colour's, from your games
  const holes = lines.filter((l) => !l.book && l.weak).length;
  const devs = lines.filter((l) => !l.book && l.deviation).length;
  // the cards are read again so the Lines tab (and a repaired line's next step) is not a visit behind
  const onDone = (r: { solved: boolean; timeMs: number }) => {
    if (line) void reviewLine(line, r.solved, r.timeMs).then(
      () => loadCards().then((cards) => setData((d) => d && { ...d, cards: currentCards(d.lines, cards) }), () => {}), // saved; the Lines tab stays a visit behind
      () => {}); // <SaveFailed> says it
  };
  // with the moves past a book's depth: no cards, but lines of yours all the same
  const whole = [...all, ...data.fileLines.filter((l) => !all.some((x) => x.id === l.id))];
  const exportPgn = () => downloadPgn((['white', 'black'] as const).map((c) => repertoirePgn(whole, c, t(c === 'white' ? 'puzzles.rep.pgnWhite' : 'puzzles.rep.pgnBlack'), (san) => t('puzzles.rep.pgnHole', { san }))).join('\n'), 'takeback-repertoire.pgn');
  const next = () => { if (line) setSkip(new Set(drilled.current.today().add(line.id))); setTick((n) => n + 1); };
  const pace = (v: string) => void setNewPerDay(Number(v)).then(() => setTick((n) => n + 1), (e) => setError(errorLine(e)));
  // with nothing to drill only the files tab, to import one; Books keeps its place in the tree, so its status stays
  const tab: Tab = all.length ? picked ?? 'drill' : 'files';
  const toFiles = () => { setTab('files'); requestAnimationFrame(() => document.getElementById('book-import-h')?.scrollIntoView()); };
  const groups = lineGroups(lines);
  const paces = Array.from({ length: (NEW_MAX - NEW_MIN) / 5 + 1 }, (_, i) => NEW_MIN + i * 5);

  const links = (
    <>
      <ButtonLink variant="quiet" href="/puzzles/repertoire/gaps">{t('puzzles.rep.gaps')}</ButtonLink>
      <Button variant="quiet" onClick={exportPgn}>{t('puzzles.rep.export')}</Button>
    </>
  );

  return (
    <main className={`${MAIN} overflow-x-clip`}>
      {/* the low head and one row of tabs, so the board and its move box fit the first screen (--board-above below) */}
      {all.length ? (
        <DrillHeader title={`${t(color === 'white' ? 'puzzles.rep.fact.white' : 'puzzles.rep.fact.black', { count: lines.length })} ${holes ? t('puzzles.rep.fact.holes', { count: holes }) : t('puzzles.rep.fact.noHoles')}`}
          actions={<>
            <span className="contents max-sm:hidden">{links}</span>
            {both && <Segmented className="max-sm:mb-1.5 max-sm:mt-2" label={t('puzzles.rep.youPlay')} value={color} onChange={pickSide}
              options={[{ value: 'white', label: t('puzzles.rep.side.white') }, { value: 'black', label: t('puzzles.rep.side.black') }]} />}
          </>} />
      ) : <PageHeader title={t('puzzles.rep.title')} />}
      <ForLine />
      {/* V9: the empty state only with nothing at all; with a file, a quiet note (under the tabs) that your games add lines too */}
      {!inferred.length && !data.books.length && (
        <div className="space-y-4">
          <p className="max-w-[40rem] text-title">{t('puzzles.rep.empty')}</p>
          <ButtonLink href="/import" variant="primary">{t('home.hero.import')}</ButtonLink>
        </div>
      )}
      {all.length > 0 && (
        <Tabs id="rep-view" label={t('puzzles.rep.view')} value={tab} onChange={setTab} tabs={[
          { value: 'drill', label: t('puzzles.rep.drill') }, { value: 'lines', label: t('puzzles.rep.lines') },
          { value: 'board', label: t('puzzles.rep.tab.board') }, { value: 'files', label: t('puzzles.rep.tab.files') }]}>
          <div className="flex flex-wrap items-center gap-x-6 text-sm">
            {devs > 0 && <span data-testid="rep-strayed" className="text-ink-soft">{t('puzzles.rep.deviations')}: <span className="font-num font-bold text-ink">{devs}</span></span>}
            <p data-testid="rep-due" className="tabular-nums">{t('puzzles.rep.due', { count: due.filter((l) => !skip.has(l.id)).length })}</p>
          </div>
        </Tabs>
      )}
      <TabPanel id="rep-view" value={tab} bare={!all.length}>
      {tab === 'drill' && (
        <section aria-label={t('puzzles.rep.drill')} className={`mt-4 ${playing ? '[--board-above:18rem]' : '[--board-above:15.5rem]'} [main:has([data-testid=puzzle-for])_&]:[--board-above:18.5rem]`}>
          <div className="space-y-3">
            {playing ? (
              <LineDrill key={playing.ch.key} playing={playing} lines={view.fileLines} cards={lines}
                onNext={() => setPlaying((p) => p && { ...p, i: (p.i + 1) % p.ch.paths.length, n: p.n + 1 })} onStop={() => { setPlaying(null); setTick((n) => n + 1); }} />
            ) : line ? (
              <>
                <PuzzleBoard {...repertoireCard(line, t)} key={`${line.id}:${tick}`} themes={[]} onDone={onDone} onNext={next}
                  review={(line.comment || playOut) && <>
                    {line.comment && <p data-testid="rep-note" className="max-w-[40rem] break-words"><span className="font-medium">{t('puzzles.rep.note')}</span> {line.comment}</p>}
                    {playOut && <ButtonLink data-testid="rep-fix-playout" href={playOut}>{t('puzzles.rep.fix.playOut')}</ButtonLink>}
                  </>} />
              </>
            ) : (
              <p>{t('puzzles.rep.allDone')}</p>
            )}
            <label className="flex items-center gap-2 pt-3 text-sm">
              {t('puzzles.rep.perDay')}
              <select data-testid="rep-per-day" value={data.perDay} onChange={(e) => pace(e.target.value)} className="!w-auto min-h-11">
                {paces.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            {!playing && <ChapterList data={view} onPlay={setPlaying} onChange={() => setTick((n) => n + 1)} />}
          </div>
        </section>
      )}

      {tab === 'board' && <section aria-label={t('puzzles.rep.tab.board')} className="mt-4 [--board-above:15.5rem] [main:has([data-testid=puzzle-for])_&]:[--board-above:18.5rem]"><Explore key={color} data={view} side={color} /></section>}

      {/* first in the tab: the play-out's end links here */}
      {tab === 'lines' && <Repairs repairs={both ? repairs.filter((r) => r.id.startsWith(`${color}:`)) : repairs} data={view} onPractise={(id) => { setFocus(id); setTab('drill'); }} />}
      {tab === 'lines' && (
        <section aria-labelledby="lines-h" className="mt-6 space-y-4">
          <SectionHead id="lines-h" className="border-t-0 pt-0">{t('puzzles.rep.all.title', { count: lines.length })}</SectionHead>
          {(['white', 'black'] as const).map((c) => {
            const gs = groups.filter((g) => g.color === c);
            return gs.length > 0 && (
              <div key={c} className="space-y-2">
                <h3 className={both ? 'sr-only' : 'font-semibold'}>{t(c === 'white' ? 'puzzles.rep.white' : 'puzzles.rep.black')}</h3>
                {/* a ruled sheet: each group opens on an ink rule, its lines on soft ones */}
                <div className="border-b-[1.5px] border-ink">
                {gs.map((g, i) => (
                  <details key={`${g.from ?? ''}${g.head.join(' ')}`} open={i === 0} data-testid="rep-group" className="border-t-[1.5px] border-ink">
                    <summary className="min-h-11 cursor-pointer content-center py-2">
                      <span className="font-semibold tabular-nums">{figurines(c === 'black' ? t('puzzles.rep.all.against', { moves: numberedPath(g.head, g.from) }) : numberedPath(g.head, g.from))}</span>
                      <span className="ms-3 inline-block text-sm text-ink-soft tabular-nums">
                        {t('puzzles.rep.all.lines', { count: g.lines.length })}
                        {g.lines.some((l) => l.weak) && <span className="font-medium text-danger"> · {t('puzzles.rep.all.holes', { count: g.lines.filter((l) => l.weak).length })}</span>}
                      </span>
                    </summary>
                    <ul role="list" className="divide-y divide-rule-soft border-t border-rule-soft">
                      {g.lines.map((l: RepLine) => (
                        <li key={l.id} data-testid="rep-line" className="grid gap-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline sm:gap-x-6">
                          <p className="min-w-0 break-words tabular-nums">
                            <span dir="ltr">{figurines(l.path.length ? numberedPath(l.path, l.from) : t('puzzles.rep.start'))}</span> <span className="font-semibold"><span className="inline-block rtl:-scale-x-100">→</span> {figurines(l.san)}</span>
                            <span className="text-sm text-ink-soft"> {l.bookName !== undefined ? t('puzzles.rep.all.file', { name: l.bookName }) : l.reached === 1 ? t('puzzles.rep.once') : t('puzzles.rep.times', { count: l.count, reached: l.reached })}</span>
                          </p>
                          <p className="text-sm">
                            {l.weak
                              ? <span className="font-semibold text-danger">{figurines(t('puzzles.rep.hole', { best: sanOf(l.fen, l.answer) }))}</span>
                              : l.deviation
                                ? <Link className="link" href={`/games/${encodeURIComponent(l.deviation.gameId)}?ply=${l.deviation.ply}`}>{figurines(t('puzzles.rep.strayed', { san: l.deviation.san }))}</Link>
                                : <span data-testid={l.prefers ? 'rep-prefers' : undefined} className="text-ink-soft">{figurines(l.prefers && l.bestUci ? t('puzzles.rep.prefers', { best: sanOf(l.fen, l.bestUci) }) : t('puzzles.rep.sound'))}</span>}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {tab === 'lines' && <Departures data={view} onChange={() => setTick((n) => n + 1)} />}

      {tab === 'files' && <Books books={books} side={both ? color : undefined} onChange={(c) => { if (c) setChosen(c); setTab('files'); setTick((n) => n + 1); }} />}
      </TabPanel>
      {/* a phone keeps its first screen for the board and the move box */}
      {all.length > 0 && <p className="mt-8 flex flex-wrap gap-x-5 border-t border-rule pt-3 sm:hidden">{links}</p>}
      {all.length > 0 && !inferred.length && <p data-testid="rep-no-games" className="note mt-8 max-w-[40rem] text-ink-soft">{t('puzzles.rep.noGameLines')}</p>}
      {/* few lines from your games (V9 counts a long game's position reached once): a file is the way to more */}
      {inferred.length > 0 && inferred.length < FEW_LINES && !data.books.length && (
        <p data-testid="rep-few" className="note mt-8 max-w-[40rem] text-ink-soft">{t('puzzles.rep.fewLines')} <a className="underline underline-offset-4" href="#book-import-h" onClick={(e) => { e.preventDefault(); toFiles(); }}>{t('puzzles.rep.book.importH')}</a></p>
      )}
    </main>
  );
}
