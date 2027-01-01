'use client';

import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import Board from '@/components/Board';
import { markOn } from '@/components/review/MoveSign';
import { figurines, San, sanTag } from '@/components/chess/San';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import Link from '@/components/LocaleLink';
import MoveInput from '@/components/play/MoveInput';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { Button, ButtonLink, buttonClass, LoadFailed, Placeholder } from '@/components/ui';
import { splitPieces } from '@/lib/figurine';
import { guessSide, loadClassics } from '@/lib/masters/guess';
import { CHAPTERS, GAME_LESSONS, LEVEL, NEW, frames, loadProgress, loadSteps, loadWords, marksOf, numbered, saveProgress, type Found, type Frame, type GameLesson as Lesson, type GameLessonId, type Progress, type TaskText } from '@/lib/masters/lessons';
import { sendMove } from '@/lib/moveEvent';
import { toSan } from '@/lib/play/game';
import { alsoGood, disposeRefuteEngine, refute } from '@/lib/puzzles/refute';
import { saveResult } from '@/lib/saving';

// A game lesson (lib/masters/lessons.ts): an opening page, the game a step at a time with moves to find on the way, and
// what to take from it. The board and the words stand side by side, on a phone the words right under the board.

const PLAY_MS = 750; // between the moves of a step as they play themselves
// the board as tall as the window leaves it under the bar and the lesson's own line, so it and the words share a screen
const COLUMNS = 'board-roomy board-side grid gap-x-10 gap-y-4 [--board-above:10rem] lg:grid-cols-[minmax(0,var(--board-max))_minmax(22rem,1fr)]';

export default function GameLesson({ id }: { id: GameLessonId }) {
  const t = useT();
  const locale = useLocale();
  const [lesson, setLesson] = useState<Lesson>();
  const [p, setP] = useState<Progress>(NEW);
  const [resumed, setResumed] = useState(false);
  const [back, setBack] = useState(false); // stepped back into this step: it shows its end, nothing plays by itself
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const region = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([loadClassics(), loadSteps(id), loadWords(id, locale), loadProgress(id).catch(() => undefined)]).then(([games, steps, words, kept]) => {
      if (!alive) return;
      setLesson({ game: games.find((g) => g.id === id)!, steps, words });
      // a finished lesson opens from the start again
      if (kept && !(kept.at > steps.length)) { setP(kept); setResumed(kept.at > 0); }
      else if (kept) setP({ ...NEW, done: kept.done });
    }, (e) => alive && setError((e as Error).message));
    return () => { alive = false; };
  }, [id, locale, tries]);
  useEffect(() => disposeRefuteEngine, []); // the Stockfish worker a move of yours may have started

  function save(next: Progress) {
    setP(next);
    void saveResult(saveProgress(id, next)).catch(() => {}); // not stored: the lesson goes on, <SaveFailed> says it
  }
  function go(at: number) {
    if (!lesson) return;
    const total = lesson.steps.length;
    save({ ...p, at, total, done: p.done || at > total });
    setBack(at < p.at);
    setResumed(false);
    region.current?.focus({ preventScroll: true }); // the button pressed is gone: keyboard focus stays in the lesson
    if ((region.current?.getBoundingClientRect().top ?? 0) < 0) region.current?.scrollIntoView(); // a phone scrolled down to the button
  }
  const restart = () => { save({ ...NEW, done: p.done }); setResumed(false); setBack(false); };

  const title = t(`masters.lesson.${id}.title`);
  const step = lesson?.steps[p.at - 1];
  let body: ReactNode;
  if (error) body = <LoadFailed message={t('masters.guess.loadFailed', { error })} retryLabel={t('queue.retry')} retry={() => { setError(''); setTries((n) => n + 1); }} />;
  else if (!lesson) body = <Placeholder label={t('masters.lesson.loading')} className="h-96" />;
  else if (p.at === 0) body = <Opening id={id} lesson={lesson} onStart={() => go(1)} />;
  else if (step) body = <Step key={p.at} lesson={lesson} at={p.at} found={p.found[p.at]} back={back} onFound={(f) => save({ ...p, found: { ...p.found, [p.at]: f } })} go={go}
    note={resumed && <p className="flex flex-wrap items-center gap-x-3 text-sm text-ink-soft">{t('learn.lesson.resumed')} <Button variant="quiet" onClick={restart}>{t('learn.lesson.restart')}</Button></p>} />;
  else body = <End id={id} lesson={lesson} found={p.found} restart={restart} />;

  return (
    <section aria-labelledby="lesson-h">
      <div className="mb-3 flex min-h-11 flex-wrap items-center justify-between gap-x-8 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3">
          <h1 id="lesson-h" className="text-title font-bold">{title}</h1>
          {step && <p data-testid="lesson-at" className="text-sm text-ink-soft tabular-nums">{t('masters.lesson.at', { n: p.at, total: lesson!.steps.length })}<span className="sm:hidden">, {t(`masters.lesson.chapter.${step.ch}`)}</span></p>}
        </div>
        {step ? (
          // the four parts of the game, the one you are in yellow
          <ol aria-label={t('masters.lesson.chapters')} className="flex ps-[1.5px] max-sm:hidden">
            {CHAPTERS.map((c) => (
              <li key={c} aria-current={c === step.ch ? 'step' : undefined}
                className={`-ms-[1.5px] flex h-9 items-center border-[1.5px] border-ink px-3 text-sm ${c === step.ch ? 'bg-now font-semibold text-on-now' : 'bg-surface text-ink-soft'}`}>{t(`masters.lesson.chapter.${c}`)}</li>
            ))}
          </ol>
        ) : <Link className="link" href="/masters">{t('masters.guess.back')}</Link>}
      </div>
      {/* outline as a style: the global :focus-visible ring would otherwise draw round the whole step */}
      <div ref={region} tabIndex={-1} style={{ outline: 'none' }} className="scroll-mt-28">{body}</div>
    </section>
  );
}

/** Words with moves in them: figurines, and for a screen reader the page language's piece letters. */
function Prose({ children: text }: { children: string }) {
  const t = useT();
  const locale = useLocale();
  if (locale === 'en') return figurines(text);
  const letters = t('puzzles.describe.letters').split(' ');
  return <><span aria-hidden="true">{figurines(text)}</span><span className="sr-only">{splitPieces(text).map((x, i) => (i % 3 === 1 ? letters['KQRBN'.indexOf(x)] ?? x : x)).join('')}</span></>;
}

function Opening({ id, lesson, onStart }: { id: GameLessonId; lesson: Lesson; onStart: () => void }) {
  const t = useT();
  const side = guessSide(lesson.game) === 'w' ? 'white' : 'black';
  return (
    <div className={COLUMNS}>
      <div><Board fen={new Chess().fen()} orientation={side} interactive={false} announce={false} /></div>
      <div className="max-w-[40rem] space-y-5">
        <p className="text-ink-soft">{t(`masters.lesson.${id}.who`)}</p>
        <div className="border-y-[1.5px] border-ink py-3">
          <h2 className="text-sm text-ink-soft">{t('masters.lesson.teaches')}</h2>
          <p className="mt-1 text-title font-bold">{t(`masters.lesson.${id}.teaches`)}</p>
        </div>
        <p>{t(side === 'white' ? 'masters.lesson.howWhite' : 'masters.lesson.howBlack', { count: lesson.steps.filter((s) => s.task).length })}</p>
        <p className="text-sm text-ink-soft">{t(`masters.lesson.level.${LEVEL[id]}`)}. {t('masters.lesson.keys')}</p>
        <Button variant="primary" onClick={onStart}>{t('masters.lesson.begin')}</Button>
      </div>
    </div>
  );
}

type Say = { tone?: 'text-accent' | 'text-danger'; head: ReactNode; text: ReactNode };
// the board's moves right now: the step's own, or a line off them
type Track = { at: number; list: Frame[]; own?: true };

function Step({ lesson: { game, steps, words }, at, found, back, onFound, go, note }: {
  lesson: Lesson; at: number; found?: Found; back: boolean; onFound: (f: Found) => void; go: (at: number) => void; note: ReactNode;
}) {
  const t = useT();
  const step = steps[at - 1], task = step.task, text = words.steps[at - 1] as TaskText;
  const from = steps[at - 2]?.to ?? 0;
  const side = guessSide(game) === 'w' ? 'white' : 'black';
  const turn = step.to - 1, answer = game.moves[turn]; // a task asks for the step's last move, `turn` moves into the game
  const [main] = useState((): Track => ({ at: from, list: frames(game.moves, from, game.moves.slice(from, step.to)), own: true }));
  const [lead] = useState((): Track => ({ ...main, list: main.list.slice(0, -1) })); // the moves before the question
  const [track, setTrack] = useState(task && !found ? lead : main);
  const [pos, setPos] = useState(() => (back || (task && found) ? track.list.length - 1 : 0));
  const [playing, setPlaying] = useState(true);
  const [phase, setPhase] = useState<'ask' | 'thinking' | 'wrong' | 'good' | 'over'>(task && !found ? 'ask' : 'over');
  const [say, setSay] = useState<Say>();
  const [hinted, setHinted] = useState(false);
  const [erred, setErred] = useState(false);
  const start = lead.list[lead.list.length - 1]; // the position to find the move in
  const how: Found = erred || hinted ? 'helped' : 'first';
  const gen = useRef(0); // a late answer from the engine is dropped

  const end = track.list.length - 1;
  // the moves play themselves; with reduced motion their last position shows at once
  useEffect(() => {
    if (!playing || pos >= end) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(() => setPos(still ? end : pos + 1), still ? 0 : PLAY_MS);
    return () => clearTimeout(timer);
  }, [playing, pos, end]);

  const show = (next: Track, start = 0) => { setTrack(next); setPos(start); setPlaying(true); };
  const walk = (to: number) => { setPlaying(false); setPos(to); };
  const over = phase === 'over';
  const next = () => (pos < end ? walk(pos + 1) : over && track.own ? go(at + 1) : undefined);
  const prev = () => (pos > 0 ? walk(pos - 1) : track.own ? go(at - 1) : undefined);
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof HTMLElement && e.target.matches('input, textarea, select, [contenteditable]')) return;
    if (e.key === 'ArrowRight') next();
    else if (e.key === 'ArrowLeft') prev();
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  function solve(how: Found) {
    setPhase('over');
    setSay({ tone: how === 'shown' ? undefined : 'text-accent', head: <T k={how === 'shown' ? 'masters.lesson.shown' : 'masters.lesson.right'} vars={{ move: answer }} components={{ m: sanTag }} />, text: null });
    show(main, main.list.length - (how === 'shown' ? 2 : 1));
    onFound(how);
  }
  function again() {
    gen.current++;
    setPhase('ask');
    setSay(undefined);
    setTrack(lead);
    walk(lead.list.length - 1);
  }
  // left before the engine answered: its answer is dropped, so the question is open again on the way back
  const leave = useEffectEvent(() => { if (phase === 'thinking') again(); else gen.current++; });
  useEffect(() => () => leave(), []);
  async function play(san: string) {
    if (!task || over) return;
    sendMove();
    if (san === answer) { gen.current++; return solve(how); }
    const mine = ++gen.current;
    const i = task.tries.findIndex((x) => x.move === san), known = task.tries[i];
    const line = (moves: string[]): Track => ({ at: turn, list: frames(game.moves, turn, [san, ...moves]) });
    const tell = (good: boolean | undefined, words: ReactNode) => {
      setPhase(good ? 'good' : 'wrong');
      if (good === false) setErred(true);
      setSay({ tone: good === false ? 'text-danger' : undefined, head: <T k={good ? 'masters.lesson.alsoGood' : good === false ? 'masters.lesson.wrong' : 'masters.lesson.cantCheck'} vars={{ move: san }} components={{ m: sanTag }} />, text: words });
    };
    show(line(known?.line ?? []), 1);
    if (known) return tell(!!known.good, <Prose>{text.tries[i]}</Prose>);
    setPhase('thinking');
    setSay(undefined);
    const fen = start.fen, uci = (x: string) => { const m = new Chess(fen).move(x); return m.from + m.to + (m.promotion ?? ''); };
    const good = await alsoGood(fen, uci(san), uci(answer));
    const reply = good === false ? await refute(fen, uci(san)) : undefined;
    if (mine !== gen.current) return;
    const replySan = reply && toSan(line([]).list[1].fen, reply);
    if (replySan) show(line([replySan]), 1);
    tell(good, good === undefined ? t('masters.lesson.noCount') : good ? t('masters.lesson.engineGood') : replySan ? <T k="masters.lesson.engineReply" vars={{ move: replySan }} components={{ m: sanTag }} /> : t('masters.lesson.engineNone'));
  }

  const frame = track.list[pos];
  // your own move in the colour of what was said about it: on its try, and in the game once you found it
  const judged = track.own ? (over && pos === end && say?.tone === 'text-accent' ? 'right' : undefined)
    : pos !== 1 ? undefined : phase === 'good' ? 'right' : phase === 'wrong' && say?.tone === 'text-danger' ? 'wrong' : undefined;
  const tokens = numbered(track.at, track.list.slice(1).map((f) => f.san!));
  const asking = task && !over;
  const marks = track.own && pos === end && over ? marksOf(step.marks) : hinted && phase === 'ask' && pos === end ? marksOf(task?.hint) : undefined;
  const drop = (a: string, b: string, promotion?: string) => { const san = toSan(frame.fen, a + b + (promotion ?? '')); if (san) void play(san); };
  // aria-disabled, not disabled: a focused button that disabled itself would drop keyboard focus to the page
  const arrow = (name: string, d: string, off: boolean, act: () => void) => (
    <button type="button" className={buttonClass('secondary', 'min-w-11 !px-0')} aria-label={name} title={name} aria-disabled={off} onClick={act}>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4"><path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  );

  return (
    <div className={COLUMNS}>
      <div>
        <Board fen={frame.fen} lastMove={frame.last} mark={markOn(frame.last, judged)} orientation={side} arrows={marks} announce={false}
          interactive={!!asking && phase !== 'thinking' && frame.fen === start.fen} onMove={drop} />
      </div>
      <div className="min-w-0 max-w-[40rem] space-y-4">
        {asking && (
          <div className="space-y-1">
            <h2 className="font-bold">{t(side === 'white' ? 'masters.lesson.yourMoveWhite' : 'masters.lesson.yourMoveBlack')}</h2>
            <p data-testid="lesson-ask" className="text-title"><Prose>{text.ask}</Prose></p>
          </div>
        )}
        {(!asking || track.list.length > 1) && (
          <div className="flex items-center gap-x-3">
            <div className="flex gap-1">
              {arrow(t('review.prev'), 'M10 3 5 8l5 5', pos === 0 && !track.own, prev)}
              {arrow(t('review.nextMove'), 'M6 3l5 5-5 5', pos === end && (!over || !track.own), next)}
            </div>
            <p data-testid="lesson-moves" className="min-w-0 tabular-nums">
              <bdi>{tokens.map((x, i) => <span key={i}>{i > 0 && ' '}<span aria-current={i + 1 === pos ? 'step' : undefined} className={i + 1 === pos ? 'font-semibold underline underline-offset-4' : i + 1 > pos ? 'text-ink-soft' : undefined}>{figurines(x)}</span></span>)}</bdi>
            </p>
          </div>
        )}
        <div aria-live="polite" data-testid="lesson-say" className={`space-y-2 ${over ? 'lg:min-h-[11rem]' : ''}`}>
          {say && <p className={`text-title font-bold ${say.tone ?? ''}`}>{say.head}</p>}
          {say?.text && <p>{say.text}</p>}
          {phase === 'thinking' && <p className="text-ink-soft">{t('masters.lesson.thinking')}</p>}
          {hinted && phase === 'ask' && <p><Prose>{text.hint}</Prose></p>}
          {over && <p className={task ? '' : 'text-[1.0625rem]'}><Prose>{task ? text.right : words.steps[at - 1] as string}</Prose></p>}
        </div>
        {over && step.lines && (
          <div className="flex flex-col items-start">
            {track.own ? step.lines.map((l, i) => (
              <Button key={i} variant="quiet" className="text-start" onClick={() => show({ at: l.at, list: frames(game.moves, l.at, l.moves) })}>
                <span>{t('masters.lesson.showLine')} <San>{numbered(l.at, l.moves).join(' ')}</San></span>
              </Button>
            )) : <Button variant="quiet" onClick={() => { setTrack(main); walk(main.list.length - 1); }}>{t('masters.lesson.backToGame')}</Button>}
          </div>
        )}
        {(phase === 'wrong' || phase === 'good') && (
          <div className="flex flex-wrap gap-3">
            {phase === 'good' && <Button variant="primary" onClick={() => solve(how)}>{t('masters.lesson.goOn')}</Button>}
            <Button onClick={again}>{t('masters.guess.tryAgain')}</Button>
          </div>
        )}
        {asking ? (
          <>
            <MoveInput fen={start.fen} onMove={(san) => void play(san)} disabled={phase === 'thinking'} label={t('masters.lesson.type')} />
            <div className="flex flex-wrap gap-x-6">
              <Button variant="quiet" onClick={() => { if (phase !== 'ask') again(); setHinted(true); }}>{t('masters.lesson.hint')}</Button>
              <Button variant="quiet" onClick={() => { gen.current++; solve('shown'); }}>{t('masters.lesson.show')}</Button>
              <Button variant="quiet" onClick={() => go(at - 1)}>{t('masters.lesson.back')}</Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Button variant="primary" onClick={() => go(at + 1)}>{t(at === steps.length ? 'masters.lesson.finish' : 'masters.lesson.next')}</Button>
            <Button variant="quiet" onClick={() => go(at - 1)}>{t('masters.lesson.back')}</Button>
          </div>
        )}
        {note}
      </div>
    </div>
  );
}

function End({ id, lesson: { game, steps, words }, found, restart }: { id: GameLessonId; lesson: Lesson; found: Record<number, Found>; restart: () => void }) {
  const t = useT();
  const [last] = useState(() => frames(game.moves, game.moves.length, [])[0]);
  const tasks = steps.flatMap((s, i) => (s.task ? [{ san: numbered(s.to - 1, [game.moves[s.to - 1]])[0], how: found[i + 1] ?? 'shown' as Found }] : []));
  const next = GAME_LESSONS[GAME_LESSONS.indexOf(id) + 1];
  return (
    <div className={COLUMNS}>
      <div><Board fen={last.fen} lastMove={last.last} orientation={guessSide(game) === 'w' ? 'white' : 'black'} interactive={false} announce={false} /></div>
      <div className="max-w-[40rem] space-y-6">
        <div>
          <h2 className="text-title font-bold">{t('masters.lesson.takeaways')}</h2>
          <ol data-testid="lesson-takeaways" className="mt-2 list-decimal space-y-2 ps-6">{words.takeaways.map((x) => <li key={x}><Prose>{x}</Prose></li>)}</ol>
        </div>
        <ResultBlock verdictTestid="lesson-result" scroll={false} verdict={t('masters.lesson.found', { n: tasks.filter((x) => x.how === 'first').length, count: tasks.length })}
          actions={<>
            {next ? <ButtonLink variant="primary" href={`/masters/lessons/${next}`}>{t('masters.lesson.nextLesson', { name: t(`masters.lesson.${next}.title`) })}</ButtonLink>
              : <ButtonLink variant="primary" href="/masters">{t('masters.guess.back')}</ButtonLink>}
            <ButtonLink href={`/masters/guess?game=${id}`}>{t('masters.lesson.guess')}</ButtonLink>
            <Button variant="quiet" onClick={restart}>{t('learn.lesson.restart')}</Button>
          </>}>
          <ul className="grid gap-x-8 sm:grid-cols-2">
            {tasks.map((x) => <li key={x.san} className="flex justify-between gap-3 tabular-nums"><San>{x.san}</San><span className={x.how === 'shown' ? 'text-danger' : 'text-ink-soft'}>{t(`masters.lesson.how.${x.how}`)}</span></li>)}
          </ul>
        </ResultBlock>
      </div>
    </div>
  );
}
