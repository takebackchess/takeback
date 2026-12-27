'use client';

import { useEffect, useRef, useState } from 'react';
import Link from '@/components/LocaleLink';
import QueueItem, { type Result } from '@/components/puzzle/QueueItem';
import { loadQueue, REVIEW_KINDS, SURE_MIN, sureRate, type DueItem } from '@/lib/plan/due';
import { settleMissed } from '@/lib/puzzles/missed';
import { addJudging, settleCritical, settleMistake } from '@/lib/puzzles/play';
import { reviewLine } from '@/lib/openings/repertoire';
import { disposeRefuteEngine } from '@/lib/puzzles/refute';
import { loadCards } from '@/lib/endgames/progress';
import { loadResults } from '@/lib/puzzles/playout';
import { db } from '@/lib/db';
import { Button, LoadFailed, PageHeader, Placeholder, SectionHead } from '@/components/ui';
import { ROW_FIGURE } from '@/components/ui/Sheet';
import { PROGRAMME_HEAD } from '@/components/plan/Programme';
import { OttoSays } from '@/components/mascot/OttoSays';
import { DaySet } from '@/lib/plan/day';
import { nextVisit } from '@/lib/plan/schedule';
import HowItWorks from './HowItWorks';
import { useFormat, useT } from '@/components/i18n/I18nProvider';

// T20: everything due, in one queue (lib/plan/due.ts loadQueue). Mistake cards, repertoire lines and critical moments
// are one-move puzzles and play here on the puzzle board; a play-out (engine games) or an endgame position (tablebase)
// hands off to its own page, whose result links back here, where the next item is waiting.
const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
/** A phone on its side has no room for the page's head over the board: each item starts with the board at the top (316).
 *  There, and only there, the board's column is sticky. */
function toBoard(item: HTMLElement | null) {
  const column = item?.querySelector('.board-side > :has(.board-frame)');
  if (column && getComputedStyle(column).position === 'sticky') column.parentElement!.scrollIntoView();
}
const keyOf = (i: DueItem) => `${i.kind}:${i.id}`;

export default function DuePage() {
  const t = useT();
  const fmt = useFormat();
  const [back, setBack] = useState<{ key: string; text: string }>(); // when an answered item is asked again, by its key
  const [queue, setQueue] = useState<DueItem[] | null>(null);
  const [error, setError] = useState('');
  const [started, setStarted] = useState(false);
  const [done, setDone] = useState(0);
  const [tries, setTries] = useState(0); // a retry after a failed read
  // confidence: said before the move on a mistake card or a missed puzzle, saved with the attempt (AttemptRow.sure)
  const [sure, setSure] = useState(false);
  const [answered, setAnswered] = useState(false);
  const [rate, setRate] = useState({ right: 0, of: 0 });
  const [skips, setSkips] = useState(0);
  // answered or skipped here today. With cacheComponents a left route waits in a hidden <Activity> with its state and refs,
  // and its effects run again when it shows: coming back from a hand-off reloads the queue without these.
  const seen = useRef(new DaySet());
  const skipped = useRef(new DaySet()); // of those, put away unanswered: they stay due
  // U13: hand-offs started this visit, by key, with when: one counts once its page saved a result (pass or fail) after
  // that, which the card's review time shows; back with no result, it stays in the queue
  const handed = useRef(new Map<string, number>());
  const [online, setOnline] = useState(true);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const region = useRef<HTMLDivElement>(null);

  const count = () => { const s = skipped.current.today().size; setSkips(s); setDone(seen.current.today().size - s); };

  useEffect(() => {
    let alive = true;
    Promise.all([loadQueue(), loadCards(), loadResults(), db.puzzleAttempts.orderBy('at').reverse().limit(200).toArray()]).then(([q, ends, outs, tries]) => {
      if (!alive) return;
      for (const [key, since] of handed.current) {
        const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
        if (kind === 'drills' ? tries.some((a) => a.mode === id && a.at >= since) : ((kind === 'endgames' ? ends : outs)[id]?.last_review ?? -Infinity) >= since) { seen.current.today().add(key); skipped.current.today().delete(key); handed.current.delete(key); }
      }
      count();
      setRate(sureRate(tries)); // shortcut: the newest 200 attempts, so "lately"; count every attempt if the figure should cover all time
      setQueue(q.filter((i) => !seen.current.today().has(keyOf(i))));
      // a queue read again may have a new first item: "sure" said for the last one must not ride along
      setSure(false);
      setAnswered(false);
    }, (e) => alive && setError(t('puzzles.loadFailedDetail', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t, tries]);
  // offline, the endgame positions (they ask the online tablebase) wait: the rest of the queue goes on
  useEffect(() => {
    const set = () => setOnline(navigator.onLine);
    set();
    window.addEventListener('online', set);
    window.addEventListener('offline', set);
    return () => { window.removeEventListener('online', set); window.removeEventListener('offline', set); };
  }, []);
  useEffect(() => disposeRefuteEngine, []); // free the Stockfish worker a mistake card may have started

  if (error || !queue)
    return (
      <main className={MAIN}>
        <PageHeader title={t('due.title')} />
        {error ? <LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => { setError(''); setTries((n) => n + 1); }} /> : <Placeholder label={t('puzzles.loading')} />}
      </main>
    );

  const waiting = online ? 0 : queue.filter((i) => i.kind === 'endgames').length;
  const shown = waiting ? queue.filter((i) => i.kind !== 'endgames') : queue;
  const head = shown[0];
  const next = () => {
    if (head) { seen.current.today().add(keyOf(head)); if (!answered) skipped.current.today().add(keyOf(head)); }
    count();
    setSure(false);
    setAnswered(false);
    setQueue((q) => q && q.filter((i) => i !== head));
    region.current?.focus({ preventScroll: true });
  };
  const again = () => {
    for (const k of skipped.current.today()) seen.current.today().delete(k);
    skipped.current.today().clear();
    setTries((n) => n + 1);
  };
  // the hand-off's page opens; the item counts when it is back with a result (the effect above)
  const handOff = () => { if (head) handed.current.set(keyOf(head), Date.now()); };
  const asks = head?.kind === 'cards' || head?.kind === 'missed';
  function onDone(r0: Result) {
    const said = asks && sure, r = said ? { ...r0, sure: true as const } : r0;
    setAnswered(true);
    if (said) setRate((x) => ({ right: x.right + Number(r.solved), of: x.of + 1 }));
    if (head?.kind === 'cards') saving.current = settleMistake(head.id, r);
    else if (head?.kind === 'critical') saving.current = settleCritical(head.id, r);
    else if (head?.kind === 'missed') saving.current = settleMissed(head.missed, r);
    else if (head?.kind === 'lines') saving.current = reviewLine(head.line, r.solved, r.timeMs);
    saving.current.catch(() => {}); // <SaveFailed> says it
    if (!head) return;
    const item = head, key = r.solved && head.kind === 'missed' ? 'due.nextNew' : 'due.next';
    void saving.current.then(() => nextVisit(item)).then((at) => {
      if (at !== undefined) setBack({ key: keyOf(item), text: t(key, { when: at - Date.now() < 864e5 ? fmt.fromNow(at) : `${fmt.fromNow(at)} (${fmt.dayMonth(at)})` }) });
    }, () => {}); // not saved or not read: the line is left out
  }
  // after the attempt this verdict belongs to is saved
  const onJudged = (id: string, j: { bestListed: boolean; missedKinds: string[] }) => void saving.current.then(() => addJudging(id, j)).catch(() => {});

  const counts = REVIEW_KINDS.map((k) => [k, shown.filter((i) => i.kind === k).length] as const).filter(([, n]) => n > 0);
  const solving = started && head;
  const notes = (
    <>
      {waiting > 0 && <p data-testid="due-offline" className="pt-2 note text-sm text-ink-soft">{t('due.offline', { count: waiting })}</p>}
      {(rate.of > 0 || (started && asks)) && (
        <p data-testid="due-sure-rate" className="pt-2 note text-sm text-ink-soft tabular-nums">{rate.of < SURE_MIN ? t('due.sureEarly') : t('due.sureRight', rate)}</p>
      )}
    </>
  );
  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    // while a position is asked, one low row stands above the board, so board, caption and move box fit 1366x700.
    // .head-compact: globals.css sizes the board for it
    <main className={`${MAIN} overflow-x-clip`}>
      {solving ? (
        <header className="rule-double head-compact mb-4 flex min-h-11 flex-wrap items-center gap-x-5 pb-2">
          <h1 className="text-section font-semibold">{t('due.title')}</h1>
          <p data-testid="due-count" className="text-sm text-ink-soft lining-nums">{t('plan.doneOf', { done, total: done + skips + shown.length })}</p>
          <span className="font-bold">{t(`today.due.${head.kind}`)}</span>
          <Button variant="quiet" className="text-sm" onClick={next}>{t('due.skip')}</Button>
          {asks && !answered && <Button className="text-sm" aria-pressed={sure} data-testid="due-sure" onClick={() => setSure(!sure)}>{t('due.sure')}</Button>}
          {answered && back?.key === keyOf(head) && <span role="status" data-testid="due-next" className="lining-nums">{back.text}</span>}
        </header>
      ) : <PageHeader title={t('due.title')} />}
      {/* from lg up the list, which is the work, stands first and Otto beside it, both between the title card's edges */}
      <div className={started ? '' : 'grid items-start gap-x-(--gutter) gap-y-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]'}>
      {!started && (
        <div className="lg:order-last">
          <OttoSays pose={shown.length || waiting ? 'look' : 'rest'}>{t(shown.length || waiting ? 'due.lead' : 'due.leadEmpty')}</OttoSays>
          <HowItWorks />
        </div>
      )}
      {!solving && <section aria-labelledby="due-h">
        {/* straight under the page header's rule: no hairline of its own, or two lines print 30px apart */}
        <div className={`${PROGRAMME_HEAD} border-t-0 pb-5 pt-0`}>
          <SectionHead id="due-h" data-testid="due-count" className="lining-nums">
            {started ? t('plan.doneOf', { done, total: done + skips + shown.length }) : t('due.count', { count: shown.length })}
          </SectionHead>
          {!started && shown.length > 0 && <Button variant="primary" onClick={() => setStarted(true)}>{t('plan.start')}</Button>}
        </div>
        {!started && counts.length > 0 && (
          <ul data-testid="due-kinds" className="border-y-[1.5px] border-ink">
            {counts.map(([k, n]) => (
              <li key={k} className="flex items-baseline justify-between gap-4 border-t border-rule-soft py-2.5 first:border-t-0">
                <span className="min-w-0"><span className="font-semibold">{t(`today.due.${k}`)}</span><span className="block text-sm text-ink-soft">{t(`due.kind.${k}`)}</span></span> <span className={ROW_FIGURE}>{n}</span>
              </li>
            ))}
          </ul>
        )}
        {notes}
        {shown.length === 0 && skips > 0 && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-4">
            <p data-testid="due-skipped">{t('due.skipped', { n: skips })}</p>
            <Button variant="primary" onClick={again}>{t('due.again')}</Button>
          </div>
        )}
        {shown.length === 0 && (
          <p className="py-4">{!waiting && !skips && `${t(done ? 'due.allDone' : 'due.none')} `}<Link className="link" href="/plan">{t('due.toPlan')}</Link></p>
        )}
      </section>}
      </div>
      {/* outline as a style: the global :focus-visible ring would otherwise draw round the whole item */}
      <div ref={region} tabIndex={-1} style={{ outline: 'none' }} className={solving ? '' : 'mt-6'}>
        {solving && (
          <>
            <div key={keyOf(head)} ref={toBoard} className="board-first"><QueueItem item={head} onDone={onDone} onJudged={onJudged} onNext={next} onHandOff={handOff} /></div>
            {notes}
          </>
        )}
      </div>
    </main>
  );
}

