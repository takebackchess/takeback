'use client';

import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from '@/components/LocaleLink';
import { getGame, getMoves } from '@/lib/games';
import { db } from '@/lib/db';
import { queue, type QueueState } from '@/lib/analysis/queue';
import GameReview from '@/components/review/GameReview';
import SelfReview from '@/components/review/SelfReview';
import { loadDraft, loadSelf, markSeen, seenEngine, selfSince, startFrom, waitsForSelf, type SelfReview as Self } from '@/lib/review/self';
import { parsePgn } from '@/lib/pgn/parse';
import { localeHref } from '@/lib/i18n/config';
import type { GameRow, MistakeRow, MoveRow } from '@/lib/types';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import Joke from '@/components/coach/Joke';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { Button, LoadFailed, PageHeader, Placeholder } from '@/components/ui';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

// fromPgn: the moves read from the game's PGN, before its first analysis (W6: a self-review needs no engine)
type Loaded = { game?: GameRow; moves: MoveRow[]; fromPgn?: boolean; mistakes: Map<number, MistakeRow>; self?: Self; draft?: Self; since?: number; seen?: boolean };

const pgnMoves = (game: GameRow): MoveRow[] => {
  try {
    return parsePgn(game.pgn).plies.map(({ ply, fen, san, uci }) => ({ gameId: game.id, ply, fen, san, uci }));
  } catch { return []; } // the analysis reports a broken PGN
};

function Review() {
  // From the address, not useParams: offline, the worker serves one cached shell (/games/_) for every game, and
  // the params come from that shell while the address stays the game's.
  const id = decodeURIComponent(usePathname().split('/').pop() ?? '');
  const search = useSearchParams();
  const ply = search.get('ply');
  const askSelf = search.get('self') === '1'; // the plan's self-review row (lib/plan/plan.ts selfHref)
  const [d, setD] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const t = useT();
  const router = useRouter();
  const locale = useLocale();
  const { loaded } = usePrefs();
  // null: the default, which is self-review first when that's switched on and this game has none yet
  const [selfing, setSelfing] = useState<boolean | null>(null);
  const back = { link: (s: string) => <Link className="link" href="/games">{s}</Link> };

  useEffect(() => {
    let alive = true;
    getGame(id)
      .then(async (game) => {
        const done = game?.analysis === 'done';
        // pending games may still hold moves from an earlier analysis (v2 upgrade re-queues done games)
        const stored = done || game?.analysis === 'pending' ? await getMoves(id) : [];
        const fromPgn = game?.analysis === 'pending' && stored.length === 0;
        const moves = fromPgn ? pgnMoves(game) : stored;
        const [rows, self, draft, since, seen] = await Promise.all([done ? db.mistakes.where('gameId').equals(id).toArray() : [], loadSelf(id), loadDraft(id), selfSince(), seenEngine(id)]);
        if (alive) setD({ game, moves, fromPgn, mistakes: new Map(rows.map((r) => [r.ply, r])), self, draft, since, seen });
      })
      .catch((e) => alive && setError((e as Error).message));
    return () => { alive = false; };
  }, [id, tick]);

  // the comparison stands at the top of the review, above where its button was pressed (375)
  const compared = useRef(false);
  useEffect(() => {
    if (!compared.current || selfing || !d?.self) return;
    compared.current = false;
    const line = document.querySelector<HTMLElement>('[data-testid="self-result"] summary');
    line?.focus({ preventScroll: true });
    line?.scrollIntoView({ block: 'center' });
  }, [selfing, d]);

  const pending = d?.game?.analysis === 'pending';
  useEffect(() => {
    if (!pending) return;
    void queue.start();
    let was = false;
    return queue.subscribe((s) => {
      const running = s.status === 'running' && s.gameId === id;
      if (was && !running) setTick((t) => t + 1);
      was = running;
    });
  }, [pending, id]);

  if (error) return <main className={MAIN}><LoadFailed message={t('review.loadError', { error })} retryLabel={t('queue.retry')} retry={() => { setError(''); setTick((n) => n + 1); }} /></main>;
  // Wait for prefs too, so a new or strong player never sees the club review flash first.
  if (!d || !loaded) return <main className={MAIN}><Placeholder label={t('home.loading')} className="h-96" /></main>;
  if (!d.game)
    return (
      <main className={MAIN}>
        <PageHeader title={t('review.notFoundTitle')} lead={<T k="review.notFound" components={back} />} />
      </main>
    );
  if (pending && d.moves.length === 0)
    return <main className={`${MAIN} space-y-2`}><Analysing id={id} /><Joke at="review-analysing" /></main>;
  if (d.game.analysis === 'error' || d.moves.length === 0)
    return <main className={MAIN}><T k="review.failed" vars={{ error: d.game.error ?? t('review.noMoves') }} components={back} /></main>;
  // Decided once, on the first view with moves: the URL's ?ply follows every move after that. Only games imported since
  // self-review was switched on ask for one; a link to a move comes from a mistake you know. W6: also before the
  // analysis (moves from the PGN), and a game waiting for it never shows the engine, not even while re-analysed.
  // The plan's link (?self=1) to a game whose engine review was seen opens that review, and says why.
  // a draft saved for later reopens as the self-review, wherever it is opened from
  const asSelf = selfing ?? ((((askSelf || !!d.draft) && !d.seen) || waitsForSelf(d.game, d.since)) && !d.self && !ply);
  if (selfing === null) setSelfing(asSelf);
  const seenNote = askSelf && d.seen && !asSelf && !d.self && !ply
    && <p className="mx-4 mt-6 sm:mx-6" role="status" data-testid="self-seen">{t('self.seen')}</p>;
  if (asSelf)
    return (
      <main>
        <SelfReview key={id} game={d.game} moves={d.moves} saved={startFrom(d.self, d.draft)} analysing={pending}
          onDone={() => { compared.current = true; setSelfing(false); setTick((x) => x + 1); }} onSkip={() => { setSelfing(false); setTick((x) => x + 1); }}
          onLater={() => router.push(localeHref(locale, askSelf ? '/plan' : '/games'))} />
      </main>
    );
  if (pending && d.fromPgn)
    return (
      // the game itself is there to step through while the engine reads it (352)
      <main>
        <div className="mx-4 mt-6 space-y-2 sm:mx-6"><Analysing id={id} /><p className="text-ink-soft">{t('review.meanwhile')}</p></div>
        <GameReview key={id} game={d.game} moves={d.moves} mistakes={d.mistakes} initialPly={ply} onSelfReview={() => setSelfing(true)} />
      </main>
    );
  if (pending)
    return (
      <main>
        <p className="mx-4 mt-6 sm:mx-6" role="status">{t('review.reanalysing')}</p>
        {seenNote}{!d.seen && <Seen id={id} />}
        <GameReview key={id} game={d.game} moves={d.moves} mistakes={d.mistakes} initialPly={ply} />
      </main>
    );
  return <main>{seenNote}{!d.seen && <Seen id={id} />}<GameReview key={id} game={d.game} moves={d.moves} mistakes={d.mistakes} initialPly={ply} self={d.self} onSelfReview={() => setSelfing(true)} /></main>;
}

// Rendered with the engine review: the plan's self-review row no longer offers this game (lib/review/self.ts lastSerious).
function Seen({ id }: { id: string }) {
  useEffect(() => { void markSeen(id).catch(() => {}); }, [id]);
  return null;
}

// The bar above carries the run's progress and its Pause; here only what this game is waiting for.
function Analysing({ id, children }: { id: string; children?: ReactNode }) {
  const t = useT();
  const [s, setS] = useState<QueueState>();
  useEffect(() => queue.subscribe(setS), []);
  const other = !!s?.gameId && s.gameId !== id; // no game yet: the queue is still reading
  return <><p role="status">{t(other || s?.status === 'paused' ? 'review.waiting' : 'review.inProgress')}</p><div className="flex flex-wrap items-center gap-x-5 gap-y-3">{other && <AnalyseNext id={id} />}{children}</div></>;
}

// A waiting game would otherwise sit behind every newer one: let the player move it to the front.
function AnalyseNext({ id }: { id: string }) {
  const t = useT();
  const [asked, setAsked] = useState(false);
  return asked
    ? <p role="status" className="text-sm">{t('review.analyseNextDone')}</p>
    : <Button onClick={() => { queue.prioritise(id); void queue.start(); setAsked(true); }}>{t('review.analyseNext')}</Button>;
}

export default function ReviewPage() {
  return <Suspense fallback={<main className={MAIN}><Placeholder label={useT()('home.loading')} className="h-96" /></main>}><Review /></Suspense>;
}
