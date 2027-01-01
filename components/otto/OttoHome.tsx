'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useReturning } from '@/components/home/ReturningFlag';
import { useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import Link from '@/components/LocaleLink';
import FindDoor from '@/components/openings/FindDoor';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { Button, ButtonLink } from '@/components/ui';
import type { MsgKey } from '@/lib/i18n/t';
import { getOtto, setOtto } from '@/lib/otto/book';
import { EXAMPLE, type First } from '@/lib/otto/first';
import { ahead, DAYS, EMPTY, FIRST, finish, GAME, OWN, titleKey, waiting, type OttoBook, type Place } from '@/lib/otto/play';
import { WEEK } from '@/lib/otto/story';
import { dayKey } from '@/lib/plan/day';
import { saveResult } from '@/lib/saving';
import { skipOtto } from '@/lib/settings';
import FirstPage, { Ended } from './FirstPage';
import { GamePanel, OwnPanel } from './FirstPanels';
import PlayPanel from './PlayPanel';

type Now = NonNullable<OttoBook['now']>;
const TONES = ['sun', undefined, 'calm'] as const;
/** The first page is the short one for whoever began with it; five panels for those who drew it before. */
const pageOf = (d: number, first?: First): Place[] => (!d && first ? FIRST : WEEK[d].map((_, i) => [d, i]));

/** A drawn panel, small: its caption and how it ended. */
function Mini({ place: [d, i], first, tone, under, torn }: { place: Place; first?: First; tone?: 'sun' | 'calm'; under?: string; torn?: boolean }) {
  const t = useT();
  return (
    <div className="o-mini" data-torn={torn || undefined}>
      <p className="o-cap">{t(i === GAME ? 'otto.game.cap' : i === OWN ? (first?.own && !first.own.example ? 'otto.own.cap' : 'otto.own.capEx') : !d && first ? 'otto.two.cap' : `otto.${d + 1}.${i + 1}.cap` as MsgKey)}</p>
      <Ended place={[d, i]} first={first} tone={tone} />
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
  const [replay, setReplay] = useState<{ d: number; now?: Now; first?: First }>(); // an old page once more: nothing of it is stored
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
  // puzzles missed beside the week come back on /due, where nobody who starts here would look (363)
  const [due, setDue] = useState(0), idle = !!today && !now;
  useEffect(() => {
    if (!idle) return;
    let live = true;
    import('@/lib/plan/due').then(({ dueTotal }) => dueTotal()).then((n) => { if (live) setDue(n); }, () => {});
    return () => { live = false; };
  }, [idle]);
  if (home && returning) return null;
  // nobody said how well they play, and they may know the moves and still miss the simplest tactic: the puzzles behind this page begin easy
  const beginner = () => { if (home && !chosen) setLevel('new', true).catch(() => {}); };

  // on narrow screens the bar's own is enough: here it would lie below the screen (394)
  const skip = home && !replay && book.days.length < DAYS && <ButtonLink variant="secondary" className="max-[53.99rem]:hidden" href="/more" onClick={() => { beginner(); void saveResult(skipOtto()).catch(() => {}); }}>{t('otto.skip')}</ButtonLink>;

  const put = (n: Now, adopt = true) => (replay ? setReplay({ ...replay, now: n }) : store({ ...book, now: n }, adopt));
  const miss = () => { if (now && !now.missed.includes(now.n)) put({ ...now, missed: [...now.missed, now.n] }, false); }; // not in the middle of the answer
  const first = replay ? replay.first : book.first;
  const next = (left?: First) => { // with what the game left behind
    if (!now) return;
    setMoves((m) => m + 1);
    if (!drawn) beginner();
    scrollTo(0, 0);
    if (now.n + 1 < now.q.length) {
      const on = { now: { ...now, n: now.n + 1 }, ...(left && { first: left }) };
      return replay ? setReplay({ ...replay, ...on }) : store({ ...book, ...on });
    }
    if (replay) setReplay({ ...replay, now: undefined });
    else store(finish({ ...book, now }, dayKey(Date.now())));
  };
  const open = (d: number) => { setReplay({ d, now: { q: pageOf(d, book.first), n: 0, missed: [] }, ...(!d && book.first && { first: { moves: [] } }) }); scrollTo(0, 0); };

  const drawn = book.days.length, latest = drawn - 1, over = drawn === DAYS;
  const shown = replay?.d ?? latest; // the page to look at when nothing is being played
  let stage: ReactNode;
  if (now) {
    const d = now.q[now.q.length - 1][0], at = now.q[now.n];
    const strip = (
      <div className="o-strip" role="img" aria-label={t('otto.panel', { n: now.n + 1, total: now.q.length })}>
        {now.q.map((_, i) => <i key={i} data-s={i === now.n ? 'now' : i > now.n ? undefined : now.missed.includes(i) ? 'missed' : 'done'} />)}
      </div>
    );
    const key = `${replay ? 'r' : ''}${at}:${now.n}`, page = now.q.some(([x, y]) => !x && y === GAME), last = now.n + 1 === now.q.length;
    const panel = at[1] === GAME
      ? <GamePanel key={key} moves={first?.moves ?? []} ready={!!today} focus={moves > 0} onOver={(own) => next({ moves: first?.moves ?? [], own })}
          onMoves={(m) => (replay ? setReplay({ ...replay, first: { moves: m } }) : store({ ...book, now, first: { moves: m } }, false))} />
      : at[1] === OWN ? <OwnPanel key={key} own={first?.own ?? EXAMPLE} again={!replay && !page} last={last} focus={moves > 0} onMiss={miss} onNext={() => next()} />
      : <PlayPanel key={key} place={at} again={!replay && at[0] < drawn} first={!drawn && now.n === 0} last={last} focus={moves > 0} ready={!!today} cap={page ? t('otto.two.cap') : undefined} onMiss={miss} onNext={() => next()} />;
    const leave = replay && <Button variant="quiet" onClick={() => setReplay(undefined)}>{t('otto.today')}</Button>;
    stage = page ? <FirstPage at={now.n} first={first} skip={leave || skip} strip={strip}>{panel}</FirstPage> : (
      <div className="o-stage">
        <div className="o-title">
          <h1>{t(titleKey(d, book))}</h1>
        </div>
        {strip}
        {panel}
        <div className="o-more">{leave || skip}</div>
      </div>
    );
  } else {
    const back = replay ? [] : book.back, n = back.length;
    // The week is drawn (341), or the first game is played: the puzzles are the way on.
    const onward = !replay && (over || (drawn === 1 && !!book.first));
    const fresh = book.days[latest]?.at === book.at; // else only old panels were drawn again
    stage = (
      <div className="o-end" data-testid="otto-page">
        <div className="c-box o-side">
          <h1 ref={end} tabIndex={-1} className="outline-none">{replay ? t(titleKey(replay.d, book)) : over ? t('otto.done.week') : !fresh ? t('otto.done.back') : drawn === 1 ? t('otto.done.first') : t('otto.done', { n: drawn })}</h1>
          {!replay && (n > 0 || !due || (home && over && level === 'new')) && <p data-testid="otto-back">{n ? t('otto.missed', { count: n }) : home && over && level === 'new' ? t('otto.after') : t('otto.clean')}</p>}
          {!replay && due > 0 && <p data-testid="otto-due"><T k="otto.due" vars={{ count: due }} components={{ link: (s) => <Link className="link" href="/due">{s}</Link> }} /></p>}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {onward && <ButtonLink variant="primary" href="/puzzles/rated">{t('home.hero.puzzles')}</ButtonLink>}
            <Button variant="secondary" onClick={() => open(shown)}>{t('otto.replay')}</Button>
            {replay && <Button variant="quiet" onClick={() => setReplay(undefined)}>{t('otto.today')}</Button>}
            {/* away from the first page nothing else here leads on (348) */}
            {!replay && !onward && <ButtonLink variant={home ? 'quiet' : 'primary'} href="/puzzles/rated">{t('home.hero.puzzles')}</ButtonLink>}
            {!onward && skip}
          </div>
          {home && !replay && (
            <div className="o-own">
              <h2>{t('otto.own')}</h2>
              <p>{t('otto.own.text')}</p>
              <ButtonLink variant={onward ? 'secondary' : 'primary'} href="/more">{t('otto.own.go')}</ButtonLink>
            </div>
          )}
        </div>
        <ol className="o-sheet">
          {pageOf(shown, first).map(([d, i], n) => {
            const torn = back.some(([x, y]) => x === d && y === i);
            return <li key={i}><Mini place={[d, i]} first={first} tone={TONES[n % 3]} torn={torn} under={torn ? t('otto.tomorrow') : undefined} /></li>;
          })}
          {!replay && !over && <li className="o-later">{t('otto.comes', { title: t(titleKey(drawn, book)) })}</li>}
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
                    <span className="o-mini"><Ended place={!d && book.first ? [0, GAME] : [d, 4]} first={book.first} tone={TONES[d % 3]} /></span>
                    <span>{t(titleKey(d, book))}</span>
                  </button>
                ) : <p className="o-later">{t('otto.page', { n: d + 1 })}</p>}
              </li>
            ))}
          </ol>
        </section>
      )}
      {home && drawn > 0 && !now && <FindDoor />}
      {home && (
        <section aria-labelledby="otto-else">
          <h2 id="otto-else">{t('otto.else')}</h2>
          <p className="mt-1 max-w-[40rem]">{t('otto.else.text')}</p>
          <p className="mt-4"><ButtonLink variant="secondary" href="/more" onClick={beginner}>{t('otto.else')}</ButtonLink></p>
          <p className="mt-4 text-sm text-ink-soft">{t('otto.free')}</p>
        </section>
      )}
    </div>
  );
}
