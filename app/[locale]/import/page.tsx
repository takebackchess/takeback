'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { sentEarly } from '@/lib/earlySubmit';
import { importLichess, importChesscom, importPgnText, MAX_BATCH, type Counts } from '@/lib/import/fetch';
import { dateRange } from '@/lib/games';
import { readSyncResult, type SyncResult } from '@/lib/sync';
import type { Calibration } from '@/lib/import/calibrate';
import { importProblem, USERNAME, type Site } from '@/lib/import/check';
import { queue } from '@/lib/analysis/queue';
import { readPgnFile } from '@/lib/pgn/parse';
import { keepStorage } from '@/lib/backup';
import { adoptLichessName, getPgnNames, getUsernames, setPgnNames, type Speed } from '@/lib/settings';
import { getSession } from '@/components/settings/AccountPanel';
import { Button, ButtonLink, PageHeader } from '@/components/ui';
import { sheetTitle } from '@/components/ui/Sheet';
import { CHECK, FIELD, FORM, GROUP, Row } from '@/components/settings/Entry';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import Joke from '@/components/coach/Joke';
import CoachTip from '@/components/coach/CoachTip';
import { db } from '@/lib/db';
import Link from '@/components/LocaleLink';
import { T } from '@/components/i18n/T';
import { PREFS_EVENT } from '@/components/prefs/PrefsProvider';
import { errorLine } from '@/lib/saving';

const SPEEDS = ['any', 'ultraBullet', 'bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const;
const CC_SPEEDS = ['any', 'bullet', 'blitz', 'rapid', 'correspondence'] as const; // Chess.com's time classes (daily = correspondence)
const PGN_SPEEDS = ['classical', 'rapid', 'blitz', 'correspondence'] as const; // for games whose TimeControl gives none

// The entry form: the three sources as three numbered groups on one sheet, a field a row; the speed and date
// filters wait under More.
const startOfDay = (d: string) => new Date(`${d}T00:00:00`).getTime();
const endOfDay = (d: string) => new Date(`${d}T23:59:59.999`).getTime();
const str = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
/** Colour, speed or Rated only is picked: what comes back isn't all of the games. */
const narrowed = (f: FormData) => !!f.get('rated') || ['speed', 'color'].some((k) => !['', 'any'].includes(str(f, k)));
const SITE_NAME: Record<Site, string> = { lichess: 'Lichess', chesscom: 'Chess.com' };
const num = (f: FormData, k: string) => Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(f.get(k))) || 50));

export default function ImportPage() {
  const [status, setStatus] = useState('');
  const [added, setAdded] = useState(0); // games added by the last import: offers the way on to them
  const [busy, setBusy] = useState(false);
  const [calibrated, setCalibrated] = useState<Calibration>(); // the level this import set from your ratings
  const [names, setNames] = useState(''); // your names in PGN files: with them, each game's colour comes from its players
  const [players, setPlayers] = useState<string[]>(); // who plays in the pasted games that have none of your names
  const [stored, setStored] = useState<number>(); // games in this browser: the title says how many once there are any
  const [oldest, setOldest] = useState<{ [S in Site]?: number }>({}); // when the named player's oldest stored game was played
  const [sync, setSync] = useState<SyncResult | null>(null); // account sync has a limit, unlike this browser
  const t = useT();
  const fmt = useFormat();
  const liUser = useRef<HTMLInputElement>(null);
  const ccUser = useRef<HTMLInputElement>(null);
  const result = useRef<HTMLDivElement>(null);
  const pgnForm = useRef<HTMLFormElement>(null);

  // what is stored now: read when the page opens, after an import and when a username is changed
  const look = () => {
    db.games.count().then(setStored, () => {});
    for (const [site, input] of [['lichess', liUser], ['chesscom', ccUser]] as const)
      dateRange(site, input.current?.value.trim() ?? '').then((r) => setOldest((o) => ({ ...o, [site]: r.oldest })), () => {});
    setSync(readSyncResult());
  };

  // Pre-fill the usernames from /settings, unless the field was already typed in.
  useEffect(() => {
    db.games.count().then(setStored, () => {}); // not after the sign-in check below: it may wait for the network
    getUsernames().then(async (u) => {
      const saved = await getPgnNames().catch(() => '');
      // no saved name, but signed in with Lichess: use that account
      const user = u.lichess ? null : (await getSession()).user;
      const lichess = user ? await adoptLichessName(user.name) : u.lichess;
      if (liUser.current && !liUser.current.value) liUser.current.value = lichess;
      if (ccUser.current && !ccUser.current.value) ccUser.current.value = u.chesscom;
      setNames((v) => v || saved || [lichess, u.chesscom].filter(Boolean).join(', ')); // without a name every game would count as White's (283)
    }).catch(() => {}).then(look);
  }, []);

  const submit = (fn: (f: FormData, form: HTMLFormElement) => Promise<Counts>, site?: 'lichess' | 'chesscom') => async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const older = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'older'; // the form's second button
    if (older) f.set('older', '1');
    setBusy(true);
    setStatus(t('import.importing'));
    setAdded(0);
    setPlayers(undefined);
    let done = false;
    try {
      const { added, skipped, invalid, since, calibrated, unmatched, players, searched } = await fn(f, form);
      if (calibrated) { setCalibrated(calibrated); window.dispatchEvent(new Event(PREFS_EVENT)); }
      const notes = [skipped && t('import.skipped', { count: skipped }), invalid && t('import.invalid', { count: invalid }),
        unmatched && t('import.unmatched', { count: unmatched }), searched && t('import.searched', { count: searched })].filter(Boolean);
      setStatus(older && !added && !searched ? t(narrowed(f) ? 'import.noOlderFiltered' : 'import.noOlder')
        : !added && !skipped && !invalid && since !== undefined
        ? `${t('import.noNewSince', { date: fmt.date(since) })}${f.has('until') ? t('import.useOlder') : ''}`
        : `${added === 0 && skipped > 0 ? t('import.noNew') : t('import.imported', { count: added })}${notes.length ? ` (${notes.join(', ')})` : ''}`);
      if (added >= 1) {
        void queue.start();
        void keepStorage().catch(() => {}); // the games are worth keeping now
      }
      // the first import's name is yours: the home page's Fetch new games then works in one click
      if (site) {
        void adoptLichessName(str(f, 'username'), site).catch(() => {});
        setNames((v) => v || str(f, 'username'));
      }
      setAdded(added);
      setPlayers(players);
      look();
      done = true;
    } catch (err) {
      setStatus(err instanceof TypeError ? t('import.unreachable') : errorLine(err));
    } finally {
      setBusy(false);
      // the result is at the top and the form you used may be far below it: take you there. An error comes onto the screen
      // too, but no further than it must, and leaves the focus in the form to fix it; the live region reads it
      if (done) result.current?.focus({ preventScroll: true });
      requestAnimationFrame(() => result.current?.scrollIntoView({ block: done ? 'center' : 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    }
  };

  /** Throws the plain reason a form can't be sent as it is (the status line shows it), before anything is fetched. */
  const check = (site: Site, f: FormData) => {
    const problem = importProblem(site, str(f, 'username'), str(f, 'since'), str(f, 'until'));
    if (problem === 'username') throw new Error(t('import.badUsername', { site: SITE_NAME[site], ...USERNAME[site] }));
    if (problem === 'range') throw new Error(t('import.badRange'));
  };

  const lichess = submit((f) => {
    check('lichess', f);
    const speed = str(f, 'speed');
    const color = str(f, 'color');
    const since = str(f, 'since');
    const until = str(f, 'until');
    return importLichess(
      {
        username: str(f, 'username'),
        max: num(f, 'max'),
        perfType: speed === 'any' ? undefined : speed,
        rated: f.get('rated') ? true : undefined,
        color: color === 'white' || color === 'black' ? color : undefined,
        since: since ? startOfDay(since) : undefined,
        until: until ? endOfDay(until) : undefined,
        older: f.has('older'),
      },
      setStatus,
      t,
    );
  }, 'lichess');
  const chesscom = submit((f) => {
    check('chesscom', f);
    const speed = str(f, 'speed');
    const since = str(f, 'since');
    const until = str(f, 'until');
    return importChesscom({
      username: str(f, 'username'),
      max: num(f, 'max'),
      speed: CC_SPEEDS.find((s) => s === speed && s !== 'any') as Speed | undefined,
      since: since ? startOfDay(since) : undefined,
      until: until ? endOfDay(until) : undefined,
      older: f.has('older'),
    }, setStatus, t);
  }, 'chesscom');
  const pgn = submit(async (f, form) => {
    const file = f.get('file');
    const text = file instanceof File && file.size > 0 ? await readPgnFile(file) : str(f, 'pgn');
    if (!text.trim()) throw new Error(t('import.noPgn'));
    void setPgnNames(names).catch(() => {});
    const speed = PGN_SPEEDS.find((s) => s === f.get('speed'));
    const counts = await importPgnText(text, f.get('color') === 'black' ? 'black' : 'white', names, speed);
    // read: the text and file are done with, a second click would only skip them; games without your name still wait for it
    if ((counts.added || counts.skipped) && !counts.unmatched) {
      (form.elements.namedItem('pgn') as HTMLTextAreaElement).value = '';
      (form.elements.namedItem('file') as HTMLInputElement).value = '';
    }
    return counts;
  });

  // a source's head: its number, then its name (the form's name)
  const head = (n: number, id: string, name: string) => (
    <h2 id={id} className="group-head pb-1.5 pt-5"><span aria-hidden="true" className="me-3 text-ink-soft">{n}</span>{name}</h2>
  );
  // the filters a first import seldom needs, closed until asked for; the rows inside keep the sheet's columns
  const more = (rows: React.ReactNode) => (
    <details className="border-t border-rule-soft">
      <summary className="flex min-h-11 cursor-pointer list-none items-center link [&::-webkit-details-marker]:hidden">{t('import.more')}</summary>
      {rows}
    </details>
  );
  const speedRow = (id: string, speeds: readonly (typeof SPEEDS)[number][]) => (
    <Row label={t('import.speed')} htmlFor={id}>
      <select id={id} name="speed" className={FIELD}>
        {speeds.map((s) => <option key={s} value={s}>{t(`import.speed.${s}`)}</option>)}
      </select>
    </Row>
  );
  const dateRows = (p: string) => <>
    <Row label={t('import.since')} htmlFor={`${p}-since`}><input id={`${p}-since`} name="since" type="date" className={FIELD} /></Row>
    <Row label={t('import.until')} htmlFor={`${p}-until`}><input id={`${p}-until`} name="until" type="date" className={FIELD} /></Row>
  </>;
  const maxRow = (p: string) => (
    <Row label={t('import.max')} htmlFor={`${p}-max`}><input id={`${p}-max`} name="max" type="number" min={1} max={MAX_BATCH} defaultValue={50} className={`${FIELD} max-w-[8rem]`} /></Row>
  );

  // once a player has games here: the history before them, a batch at a time
  const olderRow = (site: Site) => oldest[site] !== undefined && (
    <Row note={<p id={`${site}-older-note`}>{t('import.olderNote', { date: fmt.day(oldest[site]) })}</p>}>
      <Button type="submit" name="older" variant="quiet" disabled={busy} aria-describedby={`${site}-older-note`}>{t('import.older')}</Button>
    </Row>
  );
  // about how many more games the account's copy takes, from what those here take
  const room = sync?.used && !sync.left && stored ? Math.floor(stored * (1 - sync.used) / sync.used) : undefined;

  return (
    <main className="px-4 pb-16 pt-10 sm:px-6 sm:pt-14">
      <PageHeader art="import" title={<span className={`block ${sheetTitle()}`}>{stored ? t('import.titleCount', { count: stored }) : t('import.title')}</span>} lead={t('import.lead')}
        actions={stored === 0 && <ButtonLink href="/openings/play">{t('nav.play')}</ButtonLink>} />
      {/* the result, once there is one, between the title and the sheet */}
      <div ref={result} tabIndex={-1} className={`scroll-mt-24 outline-none ${status ? 'mb-6 space-y-3' : ''}`}>
        <p aria-live="polite" data-testid="import-status" className="font-bold">{status}</p>
        {calibrated && (
          <p data-testid="import-calibrated" className="text-sm text-ink-soft">
            <T k="import.calibrated" vars={{ level: t(`settings.level.${calibrated.level}`), rating: calibrated.rating }}
              components={{ link: (s) => <Link href="/settings" className="underline underline-offset-4">{s}</Link> }} />
          </p>
        )}
        {players && <div data-testid="import-players" className="max-w-[40rem] space-y-2">
          {players.length > 0 && <>
            <p id="which-player">{t('import.whichPlayer')}</p>
            <div role="group" aria-labelledby="which-player" className="flex flex-wrap gap-2">
              {players.map((p) => (
                <Button key={p} onClick={() => { flushSync(() => setNames((v) => [v.trim(), p].filter(Boolean).join(', '))); pgnForm.current?.requestSubmit(); }}>{p}</Button>
              ))}
            </div>
          </>}
          <p className="text-sm text-ink-soft">{t('import.pickColour', { field: t('import.pgnNames') })}</p>
        </div>}
        {added > 0 && !busy && <>
          <p className="text-sm text-ink-soft">{t('import.toGamesNote')}</p>
          <ButtonLink variant="primary" href="/games">{t('import.toGames')}</ButtonLink>
        </>}
      </div>

      <div className={FORM}>
        <form ref={sentEarly} onSubmit={lichess} className={GROUP} aria-labelledby="h-lichess">
          {head(1, 'h-lichess', 'Lichess')}
          <Row label={t('import.liUser')} htmlFor="li-user"><input ref={liUser} onBlur={look} id="li-user" name="username" required className={FIELD} /></Row>
          {maxRow('li')}
          <Row label={t('import.colour')} htmlFor="li-color">
            <select id="li-color" name="color" className={FIELD}>
              <option value="">{t('import.either')}</option><option value="white">{t('games.color.white')}</option><option value="black">{t('games.color.black')}</option>
            </select>
          </Row>
          <Row check label={t('import.rated')} htmlFor="li-rated">
            <input id="li-rated" name="rated" type="checkbox" className={CHECK} />
          </Row>
          {more(<>{speedRow('li-speed', SPEEDS)}{dateRows('li')}</>)}
          <Row>
            {/* the page's one plate: Lichess, the main source, until "Open your games" takes it */}
            <Button type="submit" variant={added > 0 && !busy ? 'secondary' : 'primary'} disabled={busy}>{t('import.fromLichess')}</Button>
          </Row>
          {olderRow('lichess')}
        </form>

        <form ref={sentEarly} onSubmit={chesscom} className={GROUP} aria-labelledby="h-cc">
          {head(2, 'h-cc', 'Chess.com')}
          <Row label={t('import.ccUser')} htmlFor="cc-user"><input ref={ccUser} onBlur={look} id="cc-user" name="username" required className={FIELD} /></Row>
          {maxRow('cc')}
          {more(<>{speedRow('cc-speed', CC_SPEEDS)}{dateRows('cc')}</>)}
          <Row><Button type="submit" disabled={busy}>{t('import.fromCc')}</Button></Row>
          {olderRow('chesscom')}
        </form>

        <form ref={(el) => { pgnForm.current = el; return sentEarly(el); }} onSubmit={pgn} className={GROUP} aria-labelledby="h-pgn">
          {head(3, 'h-pgn', t('import.pgnH'))}
          <Row label={t('import.pgnText')} htmlFor="pgn-text"><textarea id="pgn-text" name="pgn" rows={8} className={`${FIELD} font-mono text-sm`} /></Row>
          <Row label={t('import.pgnFile')} htmlFor="pgn-file"><input id="pgn-file" name="file" type="file" accept=".pgn" className={FIELD} /></Row>
          <Row label={t('import.pgnNames')} htmlFor="pgn-names" note={<p id="pgn-names-hint">{t('import.pgnNamesHint')}</p>}>
            <input id="pgn-names" name="names" value={names} onChange={(e) => setNames(e.target.value)} autoComplete="off" aria-describedby="pgn-names-hint" className={FIELD} />
          </Row>
          {!names.trim() && (
            <Row label={t('import.played')} htmlFor="pgn-color">
              <select id="pgn-color" name="color" className={FIELD}>
                <option value="white">{t('games.color.white')}</option><option value="black">{t('games.color.black')}</option>
              </select>
            </Row>
          )}
          {more(
            <Row label={t('import.pgnSpeed')} htmlFor="pgn-speed" note={<p id="pgn-speed-hint">{t('import.pgnSpeedHint')}</p>}>
              <select id="pgn-speed" name="speed" defaultValue="" aria-describedby="pgn-speed-hint" className={FIELD}>
                <option value="">{t('import.pgnSpeed.file')}</option>
                {PGN_SPEEDS.map((s) => <option key={s} value={s}>{t(`import.speed.${s}`)}</option>)}
              </select>
            </Row>,
          )}
          <Row><Button type="submit" disabled={busy}>{t('import.pgnSubmit')}</Button></Row>
        </form>
      </div>
      <div className="mt-3 max-w-[40rem] space-y-2 text-sm text-ink-soft">
        <p><T k="import.stored" components={{ link: (s) => <Link href="/about#where-h" className="underline underline-offset-4">{s}</Link> }} /></p>
        {(sync?.left || room !== undefined) && (
          <p data-testid="import-sync">{sync?.left ? t('import.syncFull', { count: sync.left }) : t('import.syncRoom', { count: room! })}</p>
        )}
      </div>
      <CoachTip area="import" />
      {busy && <Joke at="import" className="mt-6" />}
    </main>
  );
}
