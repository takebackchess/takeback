'use client';

import { liveQuery } from 'dexie';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useFormat, useLocale, useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import MiniBoard from '@/components/openings/MiniBoard';
import { MistakeCard } from '@/components/puzzle/QueueItem';
import { Button, ButtonLink, LoadFailed, Placeholder } from '@/components/ui';
import { wallPng } from '@/components/wall/wallImage';
import { localeHref } from '@/lib/i18n/config';
import { displayName } from '@/lib/names';
import { settleLessonMistake } from '@/lib/puzzles/play';
import { loadWall, type Tile } from '@/lib/wall/load';

const SOLVE = 'px-4 pb-16 pt-6 sm:px-6';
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
    const sub = liveQuery(loadWall).subscribe({ next: setWall, error: (e: Error) => setError(e.message) });
    return () => sub.unsubscribe();
  }, [tries]);
  const id = useSearchParams().get('m');
  if (error) return <main className={SOLVE}><LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => { setError(''); setTries((n) => n + 1); }} /></main>;
  if (!wall) return <main className={SOLVE}><Placeholder label={t('home.loading')} /></main>;
  const tile = wall.list.find((x) => x.m.id === id);
  return tile ? <Solve key={tile.m.id} tile={tile} /> : <Boards {...wall} />;
}

/** One board taken down from the wall: the same puzzle as in "Your mistakes", then back. */
function Solve({ tile: { m, game } }: { tile: Tile }) {
  const t = useT(), fmt = useFormat(), router = useRouter(), locale = useLocale();
  const [error, setError] = useState('');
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
      {error && <p role="alert" className="mb-4 font-medium">{t('wall.saveError', { error })}</p>}
      <MistakeCard m={m} board={{ themes: [], onNext: back, nextText: t('wall.back'), onDone: (r) => { settleLessonMistake(m.id, r).catch((e: Error) => setError(e.message)); } }} />
    </main>
  );
}

function Boards({ list, waiting }: { list: Tile[]; waiting: number }) {
  const t = useT(), fmt = useFormat();
  const grid = useRef<HTMLUListElement>(null);
  const [error, setError] = useState('');
  const next = list.find((x) => x.found === undefined);
  const found = list.filter((x) => x.found).length;
  const save = async () => {
    setError('');
    try {
      const url = URL.createObjectURL(await wallPng(list, grid.current!.querySelector('.cg-wrap')!, { title: t('wall.heading'), site: 'takebackchess.com' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'takeback-wall.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      setError(t('wall.saveError', { error: (e as Error).message }));
    }
  };
  return (
    <main className="wall">
      <ul ref={grid} className="wall-grid">
        <li className="wall-panel">
          <h1 className="wall-title font-display font-bold text-balance">{t('wall.heading')}</h1>
          <p className="hero-lead max-w-[30em] text-ink-soft">{t(next ? 'wall.lead' : list.length ? 'wall.leadDone' : waiting ? 'wall.waiting' : 'wall.empty')}</p>
          {list.length > 0 && <p data-testid="wall-count" className="tabular-nums">{t('wall.count', { found, total: list.length })}</p>}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {next ? <ButtonLink variant="primary" href={href(next)}>{t('wall.start')}</ButtonLink>
              : !list.length && !waiting && <ButtonLink variant="primary" href="/import">{t('home.hero.import')}</ButtonLink>}
            {list.length > 0 && <Button variant="secondary" onClick={() => { void save(); }}>{t('wall.save')}</Button>}
          </div>
          {error && <p role="alert" className="font-medium">{error}</p>}
        </li>
        {!list.length && Array.from({ length: 22 }, (_, i) => <li key={i} aria-hidden="true"><span className="wall-tile"><MiniBoard fen="8/8/8/8/8/8/8/8" /></span></li>)}
        {list.map((x) => {
          const { m, game, found: ok } = x, black = m.fen.split(' ')[1] === 'b';
          return (
            <li key={m.id}>
              <Link href={href(x)} className="wall-tile" data-now={x === next || undefined} aria-label={[
                t('wall.tile', { opponent: displayName(game.userColor === 'white' ? game.black : game.white, t), date: game.undated ? '–' : fmt.day(game.date), side: t(`games.color.${black ? 'black' : 'white'}`) }),
                ok === undefined ? x === next && t('wall.next') : t(ok ? 'wall.found' : 'wall.missed')].filter(Boolean).join(' ')}>
                <MiniBoard fen={m.fen} black={black} />
                {ok !== undefined && <span aria-hidden="true" className={`wall-mark ${ok ? '' : 'text-danger'}`}>{ok ? 1 : 0}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
