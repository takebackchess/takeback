'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useReturning } from '@/components/home/ReturningFlag';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { Button, ButtonLink } from '@/components/ui';
import type { MsgKey } from '@/lib/i18n/t';
import { getOtto, setOtto } from '@/lib/otto/book';
import { ahead, DAYS, EMPTY, finish, moved, piecesOf, waiting, type OttoBook, type Place } from '@/lib/otto/play';
import { WEEK } from '@/lib/otto/story';
import { dayKey } from '@/lib/plan/day';
import { saveResult } from '@/lib/saving';
import { Cut } from './Cut';
import PlayPanel from './PlayPanel';

type Now = NonNullable<OttoBook['now']>;
const TONES = ['sun', undefined, 'calm'] as const;
const pageOf = (d: number): Place[] => WEEK[d].map((_, i) => [d, i]);
const title = (d: number) => `otto.${d + 1}.title` as MsgKey;

/** A drawn panel, small: its caption and how it ended. */
function Mini({ place: [d, i], tone, under, torn }: { place: Place; tone?: 'sun' | 'calm'; under?: string; torn?: boolean }) {
  const t = useT(), p = WEEK[d][i];
  return (
    <div className="o-mini" data-torn={torn || undefined}>
      <p className="o-cap">{t(`otto.${d + 1}.${i + 1}.cap` as MsgKey)}</p>
      <Cut at={p.at} pieces={moved(piecesOf(p), p.best)} tone={tone} />
      {under && <p className="o-under">{under}</p>}
    </div>
  );
}

/** Otto's week, a page of five panels a day: the first screen for someone new (`home`), and a page of its own for everyone.
 *  What was missed comes back first on the next day. Nothing is counted but that. */
export default function OttoHome({ home }: { home?: boolean }) {
  const t = useT();
  const returning = useReturning();
  const { chosen, level, setLevel } = usePrefs();
  const [book, setBook] = useState<OttoBook>(EMPTY);
  const [today, setToday] = useState(''); // '' until the book is read: the server's page is the first panel
  const [replay, setReplay] = useState<{ d: number; now?: Now }>(); // an old page once more: nothing of it is stored
  const [moves, setMoves] = useState(0); // panels finished since the page opened
  useEffect(() => {
    let live = true;
    const read = () => getOtto().catch(() => EMPTY).then((b) => { if (live) { setBook(b); setToday(dayKey(Date.now())); } });
    const wake = () => { if (document.visibilityState !== 'visible') return;
      setToday((d) => (d ? dayKey(Date.now()) : d)); // left open overnight
      getOtto().then((b) => { if (live) setBook((old) => (ahead(b, old) ? b : old)); }, () => {}); // or drawn on in another tab
    };
    void read();
    document.addEventListener('visibilitychange', wake);
    return () => { live = false; document.removeEventListener('visibilitychange', wake); };
  }, []);
  const store = (b: OttoBook, adopt = true) => { setBook(b); saveResult(setOtto(b)).then((kept) => { if (adopt && kept !== b) setBook(kept); }, () => {}); };
  const queue = waiting(book, today);
  const now: Now | undefined = replay ? replay.now : book.now ?? (queue.length ? { q: queue, n: 0, missed: [] } : undefined);
  // the last panel's button is gone: the keyboard goes on from the page's heading (345)
  const end = useRef<HTMLHeadingElement>(null), ended = !now && moves > 0;
  useEffect(() => { if (ended) end.current?.focus({ preventScroll: true }); }, [ended]);
  if (home && returning) return null;

  const put = (n: Now, adopt = true) => (replay ? setReplay({ d: replay.d, now: n }) : store({ ...book, now: n }, adopt));
  const miss = () => { if (now && !now.missed.includes(now.n)) put({ ...now, missed: [...now.missed, now.n] }, false); }; // not in the middle of the answer
  const next = () => {
    if (!now) return;
    setMoves((m) => m + 1);
    if (home && !drawn && !chosen) setLevel('new', true).catch(() => {}); // the puzzles behind "Everything else" begin easy
    scrollTo(0, 0);
    if (now.n + 1 < now.q.length) return put({ ...now, n: now.n + 1 });
    if (replay) setReplay({ d: replay.d });
    else store(finish({ ...book, now }, dayKey(Date.now())));
  };
  const open = (d: number) => { setReplay({ d, now: { q: pageOf(d), n: 0, missed: [] } }); scrollTo(0, 0); };

  const drawn = book.days.length, latest = drawn - 1, over = drawn === DAYS;
  const shown = replay?.d ?? latest; // the page to look at when nothing is being played
  let stage: ReactNode;
  if (now) {
    const d = now.q[now.q.length - 1][0], at = now.q[now.n];
    stage = (
      <div className="o-stage">
        <div className="o-title">
          <h1>{t(title(d))}</h1>
          {!drawn && now.n === 0 && <p>{t('otto.lead')}</p>}
        </div>
        <div className="o-strip" role="img" aria-label={t('otto.panel', { n: now.n + 1, total: now.q.length })}>
          {now.q.map((_, i) => <i key={i} data-s={i === now.n ? 'now' : i > now.n ? undefined : now.missed.includes(i) ? 'missed' : 'done'} />)}
        </div>
        <PlayPanel key={`${replay ? 'r' : ''}${at}:${now.n}`} place={at} again={!replay && at[0] < drawn} first={!drawn && now.n === 0} last={now.n + 1 === now.q.length} focus={moves > 0} ready={!!today} onMiss={miss} onNext={next} />
        <div className="o-more">
          {replay ? <Button variant="quiet" onClick={() => setReplay(undefined)}>{t('otto.today')}</Button>
            : home && !drawn && now.n === 0 && <ButtonLink variant="quiet" href="/more">{t('otto.play')}</ButtonLink>}
        </div>
      </div>
    );
  } else {
    const back = replay ? [] : book.back, n = back.length;
    const onward = over && !replay; // the week is drawn: the puzzles are the way on (341)
    const fresh = book.days[latest]?.at === book.at; // else only old panels were drawn again
    stage = (
      <div className="o-end" data-testid="otto-page">
        <div className="c-box o-side">
          <h1 ref={end} tabIndex={-1} className="outline-none">{replay ? t(title(replay.d)) : over ? t('otto.done.week') : !fresh ? t('otto.done.back') : drawn === 1 ? t('otto.done.first') : t('otto.done', { n: drawn })}</h1>
          {!replay && <p data-testid="otto-back">{n ? t('otto.missed', { count: n }) : home && over && level === 'new' ? t('otto.after') : t('otto.clean')}</p>}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {onward && <ButtonLink variant="primary" href="/puzzles/rated">{t('home.hero.puzzles')}</ButtonLink>}
            <Button variant="secondary" onClick={() => open(shown)}>{t('otto.replay')}</Button>
            {replay && <Button variant="quiet" onClick={() => setReplay(undefined)}>{t('otto.today')}</Button>}
            {home && !replay && !over && <ButtonLink variant="quiet" href="/puzzles/rated">{t('home.hero.puzzles')}</ButtonLink>}
          </div>
          {home && !replay && (
            <div className="o-own">
              <h2>{t('otto.own')}</h2>
              <p>{t('otto.own.text')}</p>
              <ButtonLink variant={over ? 'secondary' : 'primary'} href="/more">{t('otto.own.go')}</ButtonLink>
            </div>
          )}
        </div>
        <ol className="o-sheet">
          {pageOf(shown).map(([d, i]) => {
            const torn = back.some(([x, y]) => x === d && y === i);
            return <li key={i}><Mini place={[d, i]} tone={TONES[i % 3]} torn={torn} under={torn ? t('otto.tomorrow') : undefined} /></li>;
          })}
          {!replay && !over && <li className="o-later">{t('otto.comes', { title: t(title(drawn)) })}</li>}
        </ol>
      </div>
    );
  }
  return (
    <div className={`o-home ${home ? 'returning-hide' : ''}`} data-ready={!!today || undefined}>
      {stage}
      {(drawn > 0 || !home) && (
        <section aria-labelledby="otto-mine">
          <h2 id="otto-mine">{t('otto.mine')}</h2>
          <p className="mt-1">{t('otto.mine.text')}</p>
          <ol className="o-shelf">
            {WEEK.map((_, d) => (
              <li key={d}>
                {d < drawn ? (
                  <button type="button" onClick={() => open(d)}>
                    <span className="o-mini"><Cut at={WEEK[d][4].at} pieces={moved(piecesOf(WEEK[d][4]), WEEK[d][4].best)} tone={TONES[d % 3]} /></span>
                    <span>{t(title(d))}</span>
                  </button>
                ) : <p className="o-later">{t('otto.page', { n: d + 1 })}</p>}
              </li>
            ))}
          </ol>
        </section>
      )}
      {home && (
        <section aria-labelledby="otto-else">
          <h2 id="otto-else">{t('otto.else')}</h2>
          <p className="mt-1 max-w-[40rem]">{t('otto.else.text')}</p>
          <p className="mt-4"><ButtonLink variant="secondary" href="/more">{t('otto.else')}</ButtonLink></p>
          <p className="mt-4 text-sm text-ink-soft">{t('otto.free')}</p>
        </section>
      )}
    </div>
  );
}
