'use client';

import { readPgnFile } from '@/lib/pgn/parse';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { fetchChesscom, fetchLichess, playableRows } from '@/lib/import/fetch';
import { useOpeningNames } from '@/components/openings/names';
import { loadRepertoire, type RepLine } from '@/lib/openings/repertoire';
import { markPrepSeen } from '@/lib/plan/tournament';
import { keepPrepLocal, setKeepPrepLocal } from '@/lib/sync';
import { downloadPgn } from '@/lib/pgn/export';
import {
  DEFAULT_GAMES, EDGE_MIN, MAX_GAMES, PGN_BRANCHES, PGN_GAMES, PGN_MAX_BYTES, PREP_PLIES, REACH_SHARE, deleteSheet, edges, movesText, opponentBranches, pgnGames, playedOnce, prepPgn, prepRows, saveSheet, savedSheets, sheetFromParam, sheetId, theirOpenings, withAnswers, yourOpenings, yourScores,
  type Branch, type SavedSheet, type Side, type Tally,
} from '@/lib/prep';
import { Button, ButtonLink, Field, PageHeader, Segmented, SectionHead } from '@/components/ui';
import { TabPanel, Tabs } from '@/components/ui/Tabs';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { figurines } from '@/components/chess/San';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
type Site = 'lichess' | 'chesscom' | 'pgn';
// pgn: the opponent's games pasted or uploaded, `name` then being theirs as the PGN writes it
type Ask = { site: Site; name: string; max: number; you: Side | 'both'; pgn: string; event: string };
type Opening = Tally & { name: string };
type Sheet = { name: string; event?: string; lines: RepLine[]; sides: {
  you: Side; branches: Branch[]; openings?: Opening[];
  edges: ReturnType<typeof edges>; mine: Map<string, Tally> /* your score by opening name, as this side */;
}[] };
type Tab = 'theirs' | 'yours' | 'edge';

// standard chess only: without perfType the export includes variants (Chess960, King of the Hill...), which would
// poison the opening tree
const STANDARD = 'ultraBullet,bullet,blitz,rapid,classical,correspondence';

// a sheet as shown: your answers are read from your repertoire now (V8), so a saved sheet picks up a file imported
// after it was built, and a position you reached in one game shows the move you played there (V9)
// with your score where each of their moves leads (edges) and by opening, from your games now
const answered = async (s: { name: string; event?: string; sides: SavedSheet['sides'] }): Promise<Sheet> => {
  const { lines, games, moves } = await loadRepertoire();
  const once = playedOnce(games, moves);
  return { ...s, lines, sides: s.sides.map((x) => {
    const branches = withAnswers(x.branches, x.you, lines, once);
    return { you: x.you, branches, openings: x.openings, edges: edges(branches, yourScores(games, moves, x.you)),
      mine: yourOpenings(games, x.you) };
  }) };
};
const toSheet = (s: SavedSheet) => answered({ name: s.name, event: s.event, sides: s.sides });
// V11: the plan's prep row counts as done after this long on a sheet with the page in view, or on "Reviewed"
const SEEN_MS = 3 * 60_000;
const USERNAME = /^[A-Za-z0-9_-]{2,30}$/;

// the quick-prep link's fragment (`#opponent=…&event=…`) never reaches the server; old links put them in the query
const onHash = (f: () => void) => {
  addEventListener('hashchange', f);
  return () => removeEventListener('hashchange', f);
};
const onNetwork = (f: () => void) => {
  addEventListener('online', f);
  addEventListener('offline', f);
  return () => { removeEventListener('online', f); removeEventListener('offline', f); };
};

export default function PrepPage() {
  const t = useT();
  const named = useOpeningNames();
  const fmt = useFormat();
  const router = useRouter();
  // a quick-prep link from the plan (`?opponent=<name>&event=<event name>`, either one alone too) opens the form filled
  // in; a name that is no username is an over-the-board one, read from a PGN. The plan itself ties the sheet saved
  // next to its event (lib/plan/tournament.ts markPrepFor), so the event here is only the field's text.
  const search = useSyncExternalStore(onHash, () => location.search, () => '');
  const hash = useSyncExternalStore(onHash, () => location.hash, () => '');
  const prefill = useMemo(() => {
    const h = new URLSearchParams(hash.slice(1)), q = new URLSearchParams(search);
    const get = (k: string) => (h.get(k) ?? q.get(k))?.trim() ?? '';
    const name = get('opponent'), event = get('event');
    return name || event ? { name, event } : null;
  }, [search, hash]);
  const [picked, setSite] = useState<Site | null>(null);
  const site = picked ?? (prefill?.name && !USERNAME.test(prefill.name) ? 'pgn' : 'lichess');
  const [you, setYou] = useState<Side | 'both'>('white');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<Ask | null>(null);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [saved, setSaved] = useState<SavedSheet[]>([]);
  const [loaded, setLoaded] = useState(false);
  // the build form: folded once a sheet is shown or saved ones exist, unless opened by hand or a quick-prep link
  const [unfold, setUnfold] = useState<boolean | null>(null);
  const formOpen = unfold ?? (!!prefill || (loaded && !sheet && !saved.length));
  const [local, setLocal] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [tab, setTab] = useState<Tab>('theirs');
  const [pickedSide, setPickedSide] = useState<{ of: Sheet; side: Side } | null>(null); // a both-colours sheet's shown one
  const offline = !useSyncExternalStore(onNetwork, () => navigator.onLine, () => true);
  const online = site !== 'pgn'; // a PGN needs no network

  const reload = useCallback(() => savedSheets().then(setSaved, () => {}), []);
  // the open saved sheet in the URL (`?sheet=<id>`), to bookmark or open on another device; other parameters stay
  const link = (key?: string) => {
    const q = new URLSearchParams(location.search);
    if (key) q.set('sheet', sheetId(key)); else q.delete('sheet');
    const query = q.toString();
    router.replace(`${location.pathname}${query ? `?${query}` : ''}${location.hash}`, { scroll: false });
  };
  // the saved sheets, and the one a link names (`?sheet=<id>`, from the plan's prep row); an unknown id opens nothing
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    keepPrepLocal().then(setLocal, () => {});
    savedSheets().then(async (list) => {
      setSaved(list);
      const s = sheetFromParam(list, q.get('sheet'));
      if (s) setSheet(await toSheet(s));
    }).catch(() => {}).finally(() => setLoaded(true));
  }, []);

  const sheetHead = useRef<HTMLHeadingElement>(null);
  const toSheetHead = useRef(false);
  useEffect(() => {
    if (sheet && toSheetHead.current) sheetHead.current?.focus();
    toSheetHead.current = false;
  }, [sheet]);

  // V11: reviewed on "Reviewed", or after SEEN_MS on a sheet while the page is in view; once a visit
  const marked = useRef(false);
  const review = useCallback(() => {
    if (marked.current) return;
    marked.current = true;
    setReviewed(true);
    void markPrepSeen(Date.now());
  }, []);
  const shown = useRef(0);
  useEffect(() => {
    if (!sheet || reviewed) return;
    shown.current = 0;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible' && (shown.current += 1000) >= SEEN_MS) review();
    }, 1000);
    return () => clearInterval(id);
  }, [sheet, reviewed, review]);

  const build = async (ask: Ask) => {
    setLast(ask);
    setBusy(true);
    setError('');
    setSheet(null);
    if (new URLSearchParams(location.search).has('sheet')) link();
    try {
      const sides: Side[] = ask.you === 'both' ? ['white', 'black'] : [ask.you];
      // Lichess filters by colour itself, so all N games are against your colour; Chess.com cannot
      const them = ask.you === 'both' ? undefined : ask.you === 'white' ? 'black' : 'white';
      const rows = ask.site === 'pgn' ? pgnGames(ask.pgn, ask.name) : playableRows(ask.site === 'lichess'
        ? await fetchLichess({ username: ask.name, max: ask.max, color: them, perfType: STANDARD }, setStatus, t)
        : await fetchChesscom({ username: ask.name, max: ask.max }, setStatus, t));
      if (ask.site === 'pgn' && !rows.length) throw new Error(t('prep.error.noName', { name: ask.name }));
      const out = sides.map((s) => ({ you: s, branches: opponentBranches(rows, s, [], Date.now(), ask.site === 'pgn'), openings: theirOpenings(rows, s) })).filter((s) => s.branches.length);
      if (!out.length) throw new Error(t('prep.error.noGames', { name: ask.name }));
      // a sheet too big to sync is shown, not saved; it is saved without your answers, read again whenever it opens
      const kept = !!ask.event && await saveSheet({ event: ask.event, name: ask.name, at: Date.now(), sides: out });
      setSheet(await answered({ name: ask.name, sides: out, ...(kept && { event: ask.event }) }));
      setUnfold(false); // the new sheet first, the form folded under it
      setStatus('');
      if (kept) await reload();
      else if (ask.event) setError(t('prep.error.sheetSize'));
    } catch (e) {
      setStatus('');
      setError(ask.site !== 'pgn' && !navigator.onLine ? t('prep.offline') : e instanceof TypeError ? t('prep.error.network') : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const max = Math.min(MAX_GAMES, Math.max(1, Math.floor(Number(f.get('max'))) || DEFAULT_GAMES));
    const file = f.get('file');
    const upload = file instanceof File && file.size > 0 ? file : null;
    if (site === 'pgn' && (upload?.size ?? String(f.get('pgn') ?? '').length) > PGN_MAX_BYTES) {
      setError(t('prep.error.pgnSize', { mb: PGN_MAX_BYTES / 1e6 }));
      return;
    }
    const pgn = site !== 'pgn' ? '' : upload ? await readPgnFile(upload) : String(f.get('pgn') ?? '');
    void build({ site, name: String(f.get('username') ?? '').trim(), max, you, pgn, event: String(f.get('event') ?? '').trim() });
  };

  const open = async (s: SavedSheet) => {
    setError('');
    setSheet(await toSheet(s));
    link(s.key);
    toSheetHead.current = true; // the sheet shows first, above the list: focus goes there
  };
  const remove = async (s: SavedSheet) => {
    await deleteSheet(s.key);
    if (sheet?.event === s.event && sheet.name === s.name) { setSheet(null); link(); }
    await reload();
  };

  const pct = (x: number) => fmt.percent(x);
  // each side's tree, once per sheet rather than once per section and render
  const tree = useMemo(() => new Map(sheet?.sides.map((s) => [s.you, prepRows(s.branches)])), [sheet]);
  const side = (s: Side) => t(s === 'white' ? 'prep.side.white' : 'prep.side.black');
  // a sheet of both colours shows one at a time: the one with more of their games first
  const played = (s: Sheet['sides'][number]) => s.openings?.reduce((n, o) => n + o.games, 0) ?? s.branches.length;
  const most = sheet?.sides.reduce((a, b) => (played(b) > played(a) ? b : a)).you;
  const one = sheet && sheet.sides.length > 1 ? (pickedSide?.of === sheet ? pickedSide.side : most) : undefined;
  const sides = sheet?.sides.filter((s) => !one || s.you === one) ?? [];
  const download = () => {
    if (!sheet) return;
    const pgn = sheet.sides.map((s) => prepPgn(s.branches, s.you, t('prep.pgnTitle', { name: sheet.name }),
      (san) => t('puzzles.rep.pgnHole', { san }), sheet.lines)).join('\n');
    downloadPgn(pgn, `takeback-prep-${sheet.name}.pgn`);
  };

  return (
    <main className={MAIN}>
      <PageHeader art="prep" title={t('prep.title')} lead={t('prep.lead')} />

      {sheet && (
        <div data-testid="prep-sheet" className="mb-10 max-w-[48rem] space-y-4">
          {sheet.event && <p data-testid="prep-event" className="font-medium">{t('prep.savedAs', { event: sheet.event })}</p>}
          <SectionHead id="prep-openings" ref={sheetHead} tabIndex={-1} className="outline-none">{t('prep.openings', { name: sheet.name })}</SectionHead>
          <div className="flex flex-wrap gap-2">
            <ButtonLink variant="primary" href="/puzzles/repertoire">{t('prep.drill')}</ButtonLink>
            <Button onClick={download}>{t('prep.download')}</Button>
            <Button onClick={reviewed ? undefined : review} aria-disabled={reviewed || undefined}>{t('prep.reviewed')}</Button>
          </div>
          <p role="status" data-testid="prep-reviewed" className="note text-sm text-ink-soft">{reviewed && t('prep.reviewedDone')}</p>
          {one && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <p className="font-medium">{t('prep.youPlay')}</p>
              <Segmented label={t('prep.youPlay')} value={one} onChange={(v) => setPickedSide({ of: sheet, side: v })}
                options={[{ value: 'white', label: t('prep.white') }, { value: 'black', label: t('prep.black') }]} />
            </div>
          )}
          <Tabs id="prep-view" label={t('prep.view')} value={tab} onChange={setTab}
            tabs={[{ value: 'theirs', label: t('prep.tab.theirs') }, { value: 'yours', label: t('prep.tab.yours') }, { value: 'edge', label: t('prep.tab.edge') }]} />
          <TabPanel id="prep-view" value={tab}>

          {tab === 'theirs' && (
            <div className="space-y-4">
            <p className="note max-w-[40rem] text-xs text-ink-soft">{t('prep.openings.lead', { plies: PREP_PLIES, per: REACH_SHARE, max: PGN_BRANCHES })}</p>
            {sides.map((s) => (
              <div key={s.you}>
                <h3 className={one ? 'sr-only' : 'font-medium'}>{side(s.you)}</h3>
                <ul className="mt-2 divide-y divide-rule-soft border-y-[1.5px] border-ink">
                  {(tree.get(s.you) ?? []).map((r) => {
                    const b = r.branches[0];
                    return (
                      <li key={movesText(r.sans, r.from) + r.from} data-testid="prep-branch" data-thin={b.games === 1 || undefined}
                        style={{ paddingInlineStart: `${r.depth * 1.25}rem` }}
                        className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                        <span dir="ltr" className={b.games === 1 ? 'text-ink-soft' : 'font-medium'}>{figurines(movesText(r.sans, r.from))}</span>
                        <span className={`text-sm tabular-nums ${b.games === 1 ? 'font-medium' : 'text-ink-soft'}`}>
                          {t(b.games === 1 ? 'prep.statsOnce' : 'prep.stats', { count: b.games, share: pct(b.share), score: pct(b.score) })}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            </div>
          )}

          {tab === 'yours' && (
            <div className="space-y-4">
            <p className="note max-w-[40rem] text-xs text-ink-soft">{t('prep.yours.lead')}</p>
            {sides.map((s) => (
              <div key={s.you}>
                <h3 className={one ? 'sr-only' : 'font-medium'}>{side(s.you)}</h3>
                <ul className="mt-2 divide-y divide-rule-soft border-y-[1.5px] border-ink">
                  {(tree.get(s.you) ?? []).flatMap((r) => r.branches).map((b) => (
                    <li key={b.path.join(' ') + b.san} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                      <span dir="ltr">{figurines(movesText([...b.path, b.san]))}</span>
                      <span className={`text-sm ${b.you ? (b.you.best ? 'font-medium text-accent' : '') : 'text-ink-soft'}`}>
                        {figurines(!b.you ? t('prep.none') : b.you.best ? t('prep.hole', { san: b.you.san, best: b.you.best })
                          : t(b.you.once ? 'prep.lineOnce' : 'prep.line', { san: b.you.san }))}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            </div>
          )}

          {tab === 'edge' && (
            <div className="space-y-4">
            <p className="note max-w-[40rem] text-xs text-ink-soft">{t('prep.edge.lead', { min: EDGE_MIN })}</p>
            {sides.map((s) => (
              <div key={s.you} className="space-y-4">
                <h3 className={one ? 'sr-only' : 'font-medium'}>{side(s.you)}</h3>
                <div>
                  <h4 className="text-sm font-medium">{t('prep.edge.steer')}</h4>
                  {s.edges.length ? (
                    <ul className="mt-2 divide-y divide-rule-soft border-y-[1.5px] border-ink">
                      {s.edges.slice(0, 8).map(({ branch: b, you: y }) => (
                        <li key={b.path.join(' ') + b.san} data-testid="prep-edge" className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                          <span dir="ltr" className="font-medium">{figurines(movesText([...b.path, b.san]))}</span>
                          <span className="text-sm tabular-nums">
                            <span className="font-medium text-accent">{t('prep.edge.you', { count: y.games, score: pct(y.score) })}</span>
                            <span className="text-ink-soft"> · {t('prep.edge.them', { count: b.games, score: pct(b.score) })}</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="mt-1 text-sm text-ink-soft">{t('prep.edge.none')}</p>}
                </div>
                <div>
                  <h4 className="text-sm font-medium">{t('prep.edge.openings')}</h4>
                  {s.openings?.length ? (
                    <div className="mt-2 overflow-x-auto">
                      <table data-testid="prep-openings-vs" className="sheet text-sm tabular-nums">
                        <thead className="text-ink-soft">
                          <tr>
                            <th scope="col" className="py-1 pe-3 text-start font-normal">{t('prep.edge.opening')}</th>
                            <th scope="col" className="py-1 pe-3 text-end font-normal">{t('prep.edge.theirScore')}</th>
                            <th scope="col" className="py-1 text-end font-normal">{t('prep.edge.yourScore')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {s.openings.map((o) => {
                            const y = s.mine.get(o.name);
                            return (
                              <tr key={o.name}>
                                <th scope="row" className="py-1.5 pe-3 text-start font-medium" dir="auto">{figurines(named(o.name))}</th>
                                <td className="py-1.5 pe-3 text-end">{pct(o.score)} <span className="text-ink-soft">({o.games})</span></td>
                                <td className={`py-1.5 text-end ${y && y.score > o.score ? 'font-medium text-accent' : ''}`}>
                                  {y ? <>{pct(y.score)} <span className="text-ink-soft">({y.games})</span></> : <span className="text-ink-soft">–</span>}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : <p className="mt-1 text-sm text-ink-soft">{t('prep.edge.noOpenings')}</p>}
                </div>
              </div>
            ))}
            </div>
          )}
          </TabPanel>
        </div>
      )}

      <div className="grid items-start gap-x-10 gap-y-8 lg:grid-cols-2">
      <div>
      <details data-testid="prep-build" open={formOpen} onToggle={(e) => { if (e.currentTarget.open !== formOpen) setUnfold(e.currentTarget.open); }} className="box group max-w-[40rem] bg-surface p-5">
        {/* set as the "Saved sheets" head beside it: the section face, the row's hairline above (globals.css .section-head) */}
        <summary className="flex min-h-11 cursor-pointer items-center">
          {/* the row is flex for that hairline, which drops the native triangle: the head draws it */}
          <span className="section-head list-item list-inside [list-style-type:disclosure-closed] group-open:[list-style-type:disclosure-open]">{t('prep.new')}</span>
        </summary>
        <form key={prefill ? 'prefill' : 'blank'} onSubmit={(e) => void submit(e)} className="space-y-4 pb-4 pt-2">
          <div className="flex flex-wrap gap-x-6 gap-y-4">
            <div>
              <p className="mb-1.5 font-medium">{t('prep.site')}</p>
              <Segmented label={t('prep.site')} value={site} onChange={setSite}
                options={[{ value: 'lichess', label: 'Lichess' }, { value: 'chesscom', label: 'Chess.com' }, { value: 'pgn', label: 'PGN' }]} />
            </div>
            <div>
              <p className="mb-1.5 font-medium">{t('prep.youPlay')}</p>
              <Segmented label={t('prep.youPlay')} value={you} onChange={setYou}
                options={[{ value: 'white', label: t('prep.white') }, { value: 'black', label: t('prep.black') }, { value: 'both', label: t('prep.both') }]} />
            </div>
          </div>
          {online ? (
            <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
              <Field label={t('prep.username')}><input key="user" name="username" defaultValue={prefill?.name} required pattern="[A-Za-z0-9_\-]{2,30}" autoComplete="off" /></Field>
              <Field label={t('prep.games')} hint={t('prep.gamesHint', { max: MAX_GAMES })}>
                <input name="max" type="number" min={1} max={MAX_GAMES} defaultValue={DEFAULT_GAMES} />
              </Field>
            </div>
          ) : (
            <>
              <Field label={t('prep.theirName')} hint={t('prep.theirNameHint')}><input key="name" name="username" defaultValue={prefill?.name} required autoComplete="off" /></Field>
              <Field label={t('prep.pgnText')}><textarea name="pgn" rows={6} className="font-mono text-sm" /></Field>
              <Field label={t('prep.pgnFile')} hint={t('prep.pgnHint', { mb: PGN_MAX_BYTES / 1e6, games: PGN_GAMES })}><input name="file" type="file" accept=".pgn" /></Field>
            </>
          )}
          <Field label={t('prep.event')} hint={t('prep.eventHint')}><input name="event" defaultValue={prefill?.event} maxLength={80} autoComplete="off" /></Field>
          <Button type="submit" variant="primary" disabled={busy || (offline && online)}>{t('prep.build')}</Button>
          <p className="note text-sm text-ink-soft">{t('prep.privacy')}</p>
        </form>
      </details>

      <div aria-live="polite" data-testid="prep-status" className="mt-4 min-h-6 max-w-[40rem]">
        {offline && online && !error && <p role="status" className="font-medium">{t('prep.offline')}</p>}
        {busy && status}
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <span className="font-medium">{error}</span>
            {last && <Button onClick={() => void build(last)} disabled={busy}>{t('prep.retry')}</Button>}
          </div>
        )}
      </div>

      </div>

      <section aria-labelledby="prep-saved" className="max-w-[40rem]">
        <SectionHead id="prep-saved">{t('prep.saved')}</SectionHead>
        {saved.length ? (
          <ul className="mt-3 divide-y divide-rule border-y border-rule">
            {saved.map((s) => (
              <li key={s.key} data-testid="prep-saved" className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                <span className="min-w-0">
                  {/* the name opens the sheet in place (it sets ?sheet=, so the URL is the sheet's link) */}
                  <button type="button" onClick={() => void open(s)} aria-label={t('prep.openNamed', { event: s.event, name: s.name })}
                    className="min-h-11 text-start link">{s.event}</button>
                  <span className="text-sm text-ink-soft"> · {t('prep.savedMeta', { name: s.name, date: fmt.day(s.at) })}</span>
                </span>
                <Button variant="quiet" className="text-danger" onClick={() => void remove(s)} aria-label={t('prep.deleteNamed', { event: s.event, name: s.name })}>{t('prep.delete')}</Button>
              </li>
            ))}
          </ul>
        ) : loaded && <p data-testid="prep-none-saved" className="mt-3 text-ink-soft">{t('prep.savedNone')}</p>}
        <label className="mt-3 flex min-h-11 items-center gap-3 font-medium">
          <input type="checkbox" checked={local} onChange={(e) => { setLocal(e.target.checked); void setKeepPrepLocal(e.target.checked); }}
            aria-describedby="prep-local-hint" className="size-5 shrink-0 accent-[var(--accent)]" />
          {t('prep.local')}
        </label>
        <p id="prep-local-hint" className="note text-sm text-ink-soft">{t('prep.localHint')}</p>
      </section>
      </div>

    </main>
  );
}
