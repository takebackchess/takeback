'use client';

import { liveQuery } from 'dexie';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { useFormat, useLocale, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import Link from '@/components/LocaleLink';
import MiniBoard from '@/components/openings/MiniBoard';
import { MistakeCard } from '@/components/puzzle/QueueItem';
import { Button, ButtonLink, LoadFailed, Placeholder } from '@/components/ui';
import { wallPng } from '@/components/wall/wallImage';
import { db } from '@/lib/db';
import { localeHref } from '@/lib/i18n/config';
import { displayName } from '@/lib/names';
import { settleLessonMistake } from '@/lib/puzzles/play';
import { wallLayout, wallStep } from '@/lib/wall/layout';
import { loadWall, type Tile } from '@/lib/wall/load';
import { errorLine } from '@/lib/saving';

const SOLVE = 'px-4 pb-16 pt-6 sm:px-6';
const onResize = (f: () => void) => { window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); };
const href = (t: Tile) => `/wall?m=${encodeURIComponent(t.m.id)}`;

export default function WallPage() {
  const t = useT();
  return <Suspense fallback={<main className={SOLVE}><Placeholder label={t('home.loading')} /></main>}><Wall /></Suspense>;
}

function Wall() {
  const t = useT();
  const [wall, setWall] = useState<Awaited<ReturnType<typeof loadWall>>>();
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let alive = true;
    const failed = (e: Error) => { if (alive) setError(t('wall.loadFailed', { error: e.message })); };
    const sub = liveQuery(loadWall).subscribe({ next: setWall, error: failed });
    db.open().catch(failed); // liveQuery says nothing when the browser refuses the database
    return () => { alive = false; sub.unsubscribe(); };
  }, [tries, t]);
  const id = useSearchParams().get('m');
  if (error) return <main className={SOLVE}><LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => { setError(''); setTries((n) => n + 1); }} /></main>;
  if (!wall) return <main className={SOLVE}><Placeholder label={t('home.loading')} /></main>;
  const tile = wall.list.find((x) => x.m.id === id);
  return tile ? <Solve key={tile.m.id} tile={tile} /> : <Boards {...wall} />;
}

/** One board taken down from the wall: the same puzzle as in "Your mistakes", then back. */
function Solve({ tile: { m, game } }: { tile: Tile }) {
  const t = useT(), fmt = useFormat(), router = useRouter(), locale = useLocale();
  const back = () => router.push(localeHref(locale, '/wall'));
  return (
    <main className={SOLVE} data-testid="wall-solve">
      <header className="mb-5 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h1 className="text-headline font-semibold">{t('wall.solve', { opponent: displayName(game.userColor === 'white' ? game.black : game.white, t) })}</h1>
        <p className="flex flex-wrap items-center gap-x-5 text-ink-soft">
          {!game.undated && <span>{fmt.day(game.date)}</span>}
          <Link className="link inline-flex min-h-11 items-center" href="/wall">{t('wall.back')}</Link>
        </p>
      </header>
      <MistakeCard m={m} board={{ themes: [], onNext: back, nextText: t('wall.back'), onDone: (r) => { settleLessonMistake(m.id, r).catch(() => {}); /* <SaveFailed> says it */ } }} />
    </main>
  );
}

function Boards({ list, waiting, held }: Awaited<ReturnType<typeof loadWall>>) {
  const t = useT(), fmt = useFormat();
  const grid = useRef<HTMLUListElement>(null);
  const [error, setError] = useState('');
  const next = list.find((x) => x.found === undefined);
  const found = list.filter((x) => x.found).length;
  const step = useSyncExternalStore(onResize, () => wallStep(window.innerWidth)); // drawn once the games are read, never on the server
  const { cols, card, empty } = wallLayout(list.length || 14, step), blank = list.length ? empty : 14 + empty;
  const save = async () => {
    setError('');
    try {
      const url = URL.createObjectURL(await wallPng(list, grid.current!.querySelector('.cg-wrap')!, { title: t('wall.heading'), site: 'takebackchess.com', found: t('wall.markFound'), missed: t('wall.markMissed') }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'takeback-wall.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(t('wall.saveError', { error: errorLine(e) }));
    }
  };
  return (
    <main className="wall">
      <ul ref={grid} className="wall-grid" style={{ '--cols': cols, '--card': card } as CSSProperties}>
        <li className={`wall-panel ${card ? 'wall-beside' : ''}`}>
          <h1 className="wall-title font-display font-bold text-balance">{t('wall.heading')}</h1>
          <p className="hero-lead max-w-[30em] text-ink-soft">{!list.length && held
            ? <T k="wall.held" vars={{ n: held }} components={{ link: (x) => <Link className="link" href="/games">{x}</Link> }} />
            : t(next ? 'wall.lead' : list.length ? 'wall.leadDone' : waiting ? 'wall.waiting' : 'wall.empty')}</p>
          {list.length > 0 && <p data-testid="wall-count" className="tabular-nums">{t('wall.count', { found, total: list.length })}</p>}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {next ? <ButtonLink variant="primary" href={href(next)}>{t('wall.start')}</ButtonLink>
              : !list.length && !waiting && !held && <ButtonLink variant="primary" href="/import">{t('home.hero.import')}</ButtonLink>}
            {list.length > 0 && <Button variant="secondary" onClick={() => { void save(); }}>{t('wall.save')}</Button>}
          </div>
          {error && <p role="alert" className="font-medium">{error}</p>}
        </li>
        {list.map((x) => {
          const { m, game, found: ok } = x, black = m.fen.split(' ')[1] === 'b';
          return (
            <li key={m.id}>
              <Link href={href(x)} className="wall-tile" data-now={x === next || undefined} aria-label={[
                t('wall.tile', { opponent: displayName(game.userColor === 'white' ? game.black : game.white, t), date: game.undated ? '–' : fmt.day(game.date), side: t(`games.color.${black ? 'black' : 'white'}`) }),
                ok === undefined ? x === next && t('wall.next') : t(ok ? 'wall.found' : 'wall.missed')].filter(Boolean).join(' ')}>
                <MiniBoard fen={m.fen} black={black} />
                {x === next && <span aria-hidden="true" className="wall-start">{t('wall.here')}</span>}
                {ok !== undefined && x !== next && <span aria-hidden="true" className="wall-mark" data-missed={!ok || undefined}>{t(ok ? 'wall.markFound' : 'wall.markMissed')}</span>}
              </Link>
            </li>
          );
        })}
        {/* the places left in the last row, or a wall with nothing on it yet */}
        {Array.from({ length: blank }, (_, i) => <li key={i} aria-hidden="true"><span className="wall-tile wall-blank"><MiniBoard fen="8/8/8/8/8/8/8/8" /></span></li>)}
      </ul>
    </main>
  );
}
