'use client';

import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import Board from '@/components/Board';
import { figurines, San } from '@/components/chess/San';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import Link from '@/components/LocaleLink';
import { useDrillLine, type DrillLine } from '@/components/puzzle/DrillResult';
import MistakeNote from '@/components/puzzle/MistakeNote';
import PuzzleBoard, { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import type { Result } from '@/components/puzzle/QueueItem';
import { Button, ButtonLink, buttonClass, LoadFailed, PageHeader, Placeholder } from '@/components/ui';
import { Circled, Corrected } from '@/components/ui/Pen';
import { TAG_DRILL, TAG_THEMES, type Drill } from '@/lib/analysis/tags';
import type { MsgKey } from '@/lib/i18n/t';
import { HELPED, SOURCE, begin, count, lessonKey, moveOn, otherPattern, parseSaved, stepName, stepsOf, type LessonId, type Pos, type Saved } from '@/lib/lessons/lesson';
import { exampleOf, isExample, type ExampleId, type Own } from '@/lib/lessons/example';
import { TooFewError, buildLesson, markOf, stillFits } from '@/lib/lessons/load';
import { dayKey } from '@/lib/plan/day';
import { NOT_OFFLINE, PuzzleLoadError, type Puzzle } from '@/lib/puzzles/data';
import { lineTokens } from '@/lib/puzzles/line';
import { describePosition } from '@/lib/puzzles/describe';
import { keepCheck } from '@/lib/puzzles/missed';
import { settleLessonMistake, settlePuzzle } from '@/lib/puzzles/play';
import { disposeRefuteEngine, weighOwn } from '@/lib/puzzles/refute';
import { toSessionStart } from '@/lib/puzzles/session';
import { themeLabel } from '@/lib/puzzles/themes';
import { saveResult } from '@/lib/saving';

// A pattern lesson (lib/lessons/lesson.ts), laid out as the home session is (components/home/Session.tsx): the six
// steps as a row of cells over the board, the step you are on yellow, and beside the board one question at a time.
// Positions to solve play on the puzzle board and are saved as the trainers save them (your mistake's card, or a theme
// puzzle); the two guided positions that come with help are practice and save nothing. Progress is kept on this device.

const FIGURE = 'font-num font-bold leading-none';
const COLUMNS = BOARD_COLS; // the puzzle board's
const QUESTIONS = ['q1', 'q2', 'q3'] as const;
const IDEAS = new Set(Object.values(TAG_THEMES).flat());
// the pages the lessons with no themes send you to. Whole keys: one built from the drill's name would ship every
// message of the puzzle pages with the lessons (scripts/route-keys.mjs)
const DRILL_TITLE: Partial<Record<Drill, MsgKey>> = { playout: 'puzzles.playout', endgames: 'puzzles.endgames', positional: 'puzzles.positional' };
const startOf = (pos: Pos) => ('m' in pos ? { fen: pos.m.fen, solution: pos.solution } : toSessionStart(pos.p));
const sideOf = (fen: string) => (fen.split(' ')[1] === 'b' ? 'black' : 'white');

export default function Lesson({ id }: { id: LessonId }) {
  const t = useT();
  const fmt = useFormat();
  const [s, setS] = useState<Saved | null>(null);
  const [resumed, setResumed] = useState(false);
  const [tries, setTries] = useState(0); // "Start again", or a retry after a failed load
  const [openedAt, setOpenedAt] = useState(0);
  const [error, setError] = useState('');
  const [few, setFew] = useState<TooFewError>(); // a lesson from your own games alone, with too few of them yet
  const [judged, setJudged] = useState<{ key: string; solved: boolean }>(); // the first try at the position on the board
  const [read, setRead] = useState(false); // its example was tried
  const region = useRef<HTMLDivElement>(null);
  const keptDue = useRef<number | undefined>(undefined); // a lesson started again the day it was finished keeps that day's check: one check a day

  // the lesson kept on this device goes on where it stopped; without one, a new lesson is put together
  useEffect(() => {
    let alive = true;
    (async () => {
      const now = Date.now();
      let saved: Saved | null = null;
      try { saved = parseSaved(localStorage.getItem(lessonKey(id)), id, now); } catch { /* storage blocked: a new lesson */ }
      // an update can have corrected the labels it was put together by
      if (saved && saved.step !== 'check' && !(await stillFits(saved.lesson).catch(() => true))) saved = null;
      return { s: saved ?? { ...begin(await buildLesson(id, now)), ...(keptDue.current !== undefined && { checkDue: keptDue.current }) }, resumed: !!saved && saved.step !== 'check', now };
    })().then((r) => { if (alive) { setS(r.s); setResumed(r.resumed); setOpenedAt(r.now); } }, (e) => {
      if (e instanceof TooFewError) { if (alive) setFew(e); return; }
      console.error('Lesson:', e);
      if (alive) setError(e instanceof PuzzleLoadError ? t(e.message === NOT_OFFLINE ? 'puzzles.notOffline' : 'puzzles.loadFailed') : t('puzzles.loadFailedDetail', { error: (e as Error).message }));
    });
    return () => { alive = false; };
  }, [id, tries, t]);
  useEffect(() => {
    if (!s) return;
    try { localStorage.setItem(lessonKey(id), JSON.stringify(s)); } catch { /* kept for this visit only */ }
  }, [id, s]);
  // the button that leads to a step can be a screen below its board: a new step starts with its board and heading in view
  const at = s && `${s.step}:${s.n}`;
  useEffect(() => {
    const el = region.current, under = document.querySelector('.site-nav')?.getBoundingClientRect().bottom ?? 0;
    if (el && el.getBoundingClientRect().top < under) el.scrollIntoView();
  }, [at]);
  useEffect(() => disposeRefuteEngine, []); // free the Stockfish worker a mistake of yours may have started

  // the check is written once the lesson is done: a new position, due in a week, that Due today brings with no label
  const check = s?.step === 'check' && s.checkDue === undefined ? s.lesson.check : undefined;
  useEffect(() => {
    if (!check) return;
    let alive = true;
    saveResult(keepCheck(check)).then((due) => alive && setS((c) => c && { ...c, checkDue: due }), () => {}); // <SaveFailed> says it
    return () => { alive = false; };
  }, [check]);

  const title = t(`learn.lesson.${id}.title`);
  // a pattern with no puzzle themes: the lesson is your own positions, and more practice is the pattern's own page
  const page = SOURCE[id].themes.length ? undefined : TAG_DRILL[id], pageTitle = page && DRILL_TITLE[page];
  const drill = pageTitle ? { href: `/puzzles/${page}`, title: t(pageTitle) } : undefined;
  const restart = () => {
    try { localStorage.removeItem(lessonKey(id)); } catch { /* nothing was kept */ }
    keptDue.current = s?.day === dayKey(Date.now()) ? s.checkDue : undefined;
    setS(null);
    setJudged(undefined); // the new lesson's first position has the old one's key
    setTries((n) => n + 1);
  };
  if (few && !read)
    return (
      <section aria-labelledby="lesson-h" data-testid="lesson-example" className="[--board-above:13rem]">
        <p className="mb-5 font-bold">{title}</p>
        <Try pos={exampleOf(id)!} onNext={() => { setRead(true); scrollTo(0, 0); }} />
      </section>
    );
  if (few)
    return (
      <section aria-labelledby="lesson-h" data-testid="lesson-few" className="space-y-6 [--board-above:13rem]">
        <Explain id={id} pos={exampleOf(id)} questions />
        <div className="max-w-[40rem]"><Rule id={id} /></div>
        <div role="status" className="max-w-[40rem] space-y-2">
          <p className="text-title">{t('learn.lesson.few', { need: few.need, have: few.have })}</p>
          {few.have > 0 && <p>{t('learn.lesson.few.why')}</p>}
          {/* games held for your own review give no positions yet: reviewing them is what unlocks the lesson */}
          {few.held > 0 && <p><T k="learn.lesson.few.held" vars={{ n: few.held }} components={{ link: (x) => <Link className="link" href="/games">{x}</Link> }} /></p>}
        </div>
        <div className="flex flex-wrap gap-3">
          {/* the endings can be practised with no game of yours; the other two pages are made from games as well */}
          {drill && page === 'endgames' && <ButtonLink variant="primary" href={drill.href}>{drill.title}</ButtonLink>}
          <ButtonLink variant={page === 'endgames' ? 'secondary' : 'primary'} href="/import">{t('home.hero.import')}</ButtonLink>
          <ButtonLink href="/learn">{t('learn.lesson.all')}</ButtonLink>
        </div>
      </section>
    );
  if (error || !s)
    return (
      <section aria-labelledby="lesson-h" className="mx-auto max-w-[76rem] space-y-6">
        <PageHeader id="lesson-h" title={title} />
        {error ? <LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => { setError(''); setTries((n) => n + 1); }} /> : <Placeholder label={t('puzzles.loading')} className="h-64" />}
      </section>
    );

  const { lesson: l, step, n } = s;
  const posKey = `${step}:${n}`;
  const pos = step === 'try' ? l.try : step === 'guided' ? l.guided[n] : step === 'mixed' ? l.mixed[n] : undefined;
  const result = judged?.key === posKey ? judged.solved : undefined;
  const helped = step === 'guided' && n < HELPED;
  const next = () => {
    const now = Date.now();
    setS((c) => c && moveOn(c, now));
    setResumed(false);
    region.current?.focus({ preventScroll: true }); // the button pressed is gone: keyboard focus stays in the lesson
  };
  function onDone(r: Result) {
    if (!pos || result !== undefined) return;
    // saved as the trainers save it: your mistake's card, or a puzzle (on the pattern, a theme puzzle; another, a rated
    // one, so a lesson never starts another pattern's training in the ledger, lib/skills.ts trainingStarts)
    const save: Promise<unknown> | undefined = helped ? undefined : 'm' in pos ? settleLessonMistake(pos.m.id, r) : settlePuzzle(pos.p, pos.on ? 'theme' : 'rated', r);
    save?.catch(() => {});
    setJudged({ key: posKey, solved: r.solved });
    setS((c) => c && { ...c, found: { ...c.found, [c.step]: [...(c.found[c.step] ?? []), r.solved] } });
  }

  let body: ReactNode;
  if (pos) {
    const start = startOf(pos);
    const total = count(l, step);
    const marked = step === 'guided' && n === 0 ? markOf(id, start.fen, start.solution) : undefined;
    const ask = step === 'try' ? t('learn.lesson.try.ask') : step === 'mixed' ? t('learn.lesson.mixed.ask')
      : marked ? t(marked.of === 'move' ? 'learn.lesson.guided.marked' : `learn.lesson.guided.marked.${marked.of}`, { square: marked.square }) : n === 1 ? t(`learn.lesson.${id}.ask`) : t('learn.lesson.guided.none');
    // the pattern waits for the result: before it, its name would give the move away
    const theme = 'p' in pos ? pos.p.themes.find((k) => IDEAS.has(k)) : undefined;
    const other = 'm' in pos ? otherPattern(pos.m.tags) : undefined;
    const idea = 'm' in pos ? other && t(`tag.${other}`) : theme && themeLabel(theme, t);
    const said = step === 'try' ? t('learn.lesson.try.after') : step !== 'mixed' ? ask
      : pos.on ? t('learn.lesson.mixed.on') : idea ? t('learn.lesson.mixed.off', { name: idea }) : t('learn.lesson.mixed.offPlain');
    // a mistake of yours, as its card plays it: another move as good counts, and the game move is said after
    const own = 'm' in pos ? { alternative: weighOwn(pos.m), review: <MistakeNote m={pos.m} solution={pos.solution} /> } : {};
    body = (
      <PuzzleBoard key={posKey} id={'m' in pos ? pos.m.id : pos.p.id} start={start} themes={[]} plain onDone={onDone} onNext={next} nextText={t('learn.lesson.next')}
        mark={marked?.square} {...own}
        lead={(
          <div className="space-y-4 pb-1">
            {result === undefined
              ? <p className="text-ink-soft">{step === 'try' ? t('m' in pos ? 'learn.lesson.try.own' : 'learn.lesson.try.puzzle') : t(step === 'guided' ? 'learn.lesson.guided.count' : 'learn.lesson.mixed.count', { n: n + 1, total })}</p>
              : <p className={`text-title font-bold ${result ? 'text-accent' : 'text-danger'}`}>{t(result ? 'home.session.verdict.found' : 'home.session.verdict.missed')}</p>}
            <PageHeader id="lesson-h" title={<span data-testid="lesson-ask">{result === undefined ? ask : said}</span>} />
            {step === 'mixed' && n === 0 && (
              <>
                {l.strong && <p data-testid="lesson-strong">{t('learn.lesson.strong')}</p>}
                <p className="max-w-[40rem] text-ink-soft">{t('learn.lesson.mixed.why')}</p>
              </>
            )}
            {helped && result !== undefined && <p className="text-ink-soft">{t('learn.lesson.helped')}</p>}
          </div>
        )} />
    );
  } else if (step === 'explain') body = <Explain key={posKey} id={id} pos={l.try} questions={!!drill} onNext={next} />;
  else if (step === 'example' && l.example) body = <Example key={posKey} id={id} p={l.example} onNext={next} />;
  else {
    const mixed = s.found.mixed ?? [];
    body = (
      <div className="space-y-8">
        <div className="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,27rem)]">
          <div>
            <PageHeader id="lesson-h" title={t('learn.lesson.done.title')}
              lead={<span role="status">{t('learn.lesson.done.mixed', { found: mixed.filter(Boolean).length, total: mixed.length })}</span>} />
          </div>
          <Rule id={id} />
        </div>
        <p data-testid="lesson-check" className="max-w-[40rem]">
          {s.checkDue !== undefined ? t(s.checkDue > openedAt ? 'learn.lesson.check.set' : 'learn.lesson.row.checkWas', { date: fmt.day(s.checkDue) }) : l.check ? ''
            : drill ? <T k="learn.lesson.check.own" vars={{ drill: drill.title }} components={{ link: (x) => <Link className="link" href={drill.href}>{x}</Link> }} />
              : t('learn.lesson.check.none')}
        </p>
        <div className="flex flex-wrap gap-3">
          <ButtonLink variant="primary" href="/learn">{t('learn.lesson.all')}</ButtonLink>
          <ButtonLink href="/due">{t('nav.due')}</ButtonLink>
          <Button variant="quiet" onClick={restart}>{t('learn.lesson.restart')}</Button>
        </div>
      </div>
    );
  }

  return (
    <section aria-labelledby="lesson-h" className="[--board-above:19rem]">
      <div className="grid items-center gap-x-7 gap-y-2 sm:flex sm:flex-wrap">
        <div className="sm:w-44">
          <p className="font-bold">{title}</p>
          <p className="text-sm text-ink-soft">{t('learn.lesson.at', { n: stepsOf(id).indexOf(step) + 1, total: stepsOf(id).length, step: t(`learn.lesson.step.${stepName(id, step)}`) })}</p>
        </div>
        <div className="min-w-0"><Steps s={s} /></div>
      </div>
      {resumed && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 text-sm text-ink-soft">
          {t('learn.lesson.resumed')} <Button variant="quiet" onClick={restart}>{t('learn.lesson.restart')}</Button>
        </p>
      )}
      {/* outline as a style: the global :focus-visible ring would otherwise draw round the whole step */}
      <div ref={region} tabIndex={-1} style={{ outline: 'none' }} className="mt-6 scroll-mt-16">{body}</div>
    </section>
  );
}

/** The lesson as a wall chart's row: a cell a step, the one you are on yellow, the steps behind you with their result
 *  (positions found of those tried; a tick for a step that was read). A red figure is a step with nothing found. */
function Steps({ s }: { s: Saved }) {
  const t = useT();
  const steps = stepsOf(s.lesson.id), at = steps.indexOf(s.step);
  return (
    <ol data-testid="lesson-steps" aria-label={t('learn.lesson.steps')} className="flex ps-[1.5px]">
      {steps.map((step, i) => {
        const on = i === at, tried = s.found[step] ?? [], found = tried.filter(Boolean).length;
        const read = i < at && !tried.length && count(s.lesson, step) > 0;
        return (
          <li key={step} aria-current={on ? 'step' : undefined}
            className={`relative -ms-[1.5px] flex h-[3.125rem] min-w-0 flex-1 flex-col items-center justify-center border-[1.5px] border-ink sm:h-[4.5rem] sm:w-[6.5rem] sm:flex-none ${on ? 'bg-now text-on-now' : 'bg-surface'}`}>
            <span aria-hidden="true" className={`absolute start-1 top-1 text-[0.6875rem] leading-none max-sm:hidden ${on ? '' : 'text-ink-soft'}`}>{i + 1}</span>
            {tried.length > 0 && <span aria-hidden="true" className={`${FIGURE} text-[1.75rem] sm:text-[2.25rem] ${found ? '' : 'text-danger'}`}>{count(s.lesson, step) > 1 ? `${found}/${tried.length}` : found}</span>}
            {read && (
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 text-accent sm:size-7">
                <path d="M4.5 12.5l5 5L19.5 7" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            <span className={`text-xs leading-none max-sm:sr-only sm:mt-1 ${on ? '' : 'text-ink-soft'}`}>
              {t(`learn.lesson.step.${stepName(s.lesson.id, step)}`)}
              {tried.length > 0 && <span className="sr-only">, {t('learn.lesson.step.result', { found, total: tried.length })}</span>}
              {read && <span className="sr-only">, {t('learn.lesson.step.done')}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** A position to read, not to solve: the board where the puzzle board has it (first on phones), the text beside it. */
function Study({ fen, last, orientation, children }: { fen: string; last?: [string, string]; orientation: 'white' | 'black'; children: ReactNode }) {
  const t = useT();
  return (
    <div className={COLUMNS}>
      <p className="sr-only">{describePosition(fen, t)}</p>
      <Board fen={fen} lastMove={last} orientation={orientation} interactive={false} announce={false} />
      <div className="min-w-0 space-y-5">{children}</div>
    </div>
  );
}

/** A line to play through on the step's board: back and forward, the moves in figurines, the one shown underlined. */
function Line({ label, line, go }: { label: string; line: DrillLine; go: (to: number) => void }) {
  const t = useT();
  const tokens = lineTokens(line.fen, line.steps);
  if (!tokens.length) return null;
  // aria-disabled, not disabled: a focused button that disabled itself would drop keyboard focus to the page
  const stepBtn = (to: number, name: string, d: string) => (
    <button type="button" className={buttonClass('secondary', 'min-w-11 !px-0')} aria-label={name} title={name} aria-disabled={to < 0 || to > tokens.length} onClick={() => go(to)}>
      <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 rtl:-scale-x-100"><path d={d} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <div className="flex gap-1">
        {stepBtn(line.at - 1, t('review.prev'), 'M10 3 5 8l5 5')}
        {stepBtn(line.at + 1, t('review.nextMove'), 'M6 3l5 5-5 5')}
      </div>
      <p className="min-w-0 tabular-nums">
        <span className="font-medium">{label}</span>{' '}
        <bdi>
          {tokens.map((x, i) => (
            <Fragment key={i}>
              {i > 0 && ' '}
              <span aria-current={i + 1 === line.at ? 'step' : undefined} className={i + 1 === line.at ? 'font-semibold underline underline-offset-4' : undefined}>{figurines(x)}</span>
            </Fragment>
          ))}
        </bdi>
      </p>
      <p aria-live="polite" className="sr-only">{line.at ? tokens[line.at - 1] : ''}</p>
    </div>
  );
}

/** The lesson's one sentence, ruled off as on the closing screen. */
function Rule({ id }: { id: LessonId }) {
  const t = useT();
  return (
    <div data-testid="lesson-rule" className="border-y-[1.5px] border-ink py-3">
      <h2 className="text-sm text-ink-soft">{t('learn.lesson.rule.title')}</h2>
      <p className="mt-1 text-title font-bold">{t(`learn.lesson.${id}.rule`)}</p>
    </div>
  );
}

/** Explain: what the pattern is and how to spot it, tied to the position just tried. After a mistake of your own, the
 *  coach's red pen rings the game move and writes the move that was there; both lines play on the board.
 *  `questions`: the three questions too, for a lesson with no solved example to ask them on. Without `onNext` it is
 *  the text alone (a lesson that cannot be built yet). */
function Explain({ id, pos, questions, onNext }: { id: LessonId; pos?: Pos; questions?: boolean; onNext?: () => void }) {
  const t = useT();
  const start = pos && startOf(pos);
  const why = pos && 'm' in pos ? pos.why : undefined;
  const failed = useDrillLine(why && start?.fen, why);
  const best = useDrillLine(start?.fen, start?.solution);
  const [shown, setShown] = useState<'failed' | 'best'>(why ? 'failed' : 'best'); // the line the board is on
  const view = (shown === 'failed' ? failed : best).view;
  const go = (which: 'failed' | 'best') => (to: number) => {
    setShown(which);
    (which === 'failed' ? best : failed).go(0);
    (which === 'failed' ? failed : best).go(to);
  };
  const move = (line: DrillLine) => lineTokens(line.fen, line.steps)[0];
  const text = (
    <>
      <PageHeader id="lesson-h" title={t(`learn.lesson.${id}.title`)} lead={t(`learn.lesson.${id}.what`)} />
      {failed.steps.length > 0 && best.steps.length > 0 && (
        <p data-testid="lesson-pen" className="flex flex-wrap items-center gap-x-7 gap-y-3 py-1 ps-3 text-title font-semibold">
          <Circled><San>{move(failed)}</San></Circled>
          <Corrected><span className="sr-only">{t('home.session.best')} </span><San>{move(best)}</San></Corrected>
        </p>
      )}
      {pos && isExample(pos) && <p data-testid="lesson-example-why" className="max-w-[40rem]">{t(`learn.lesson.${id as ExampleId}.example`)}</p>}
      <Line label={t('learn.lesson.explain.game')} line={failed} go={go('failed')} />
      <Line label={t(why ? 'learn.lesson.explain.best' : 'puzzles.board.solutionLine')} line={best} go={go('best')} />
      <div className="max-w-[40rem]">
        <h2 className="font-bold">{t('learn.lesson.explain.spot')}</h2>
        <p className="mt-1">{t(`learn.lesson.${id}.spot`)}</p>
      </div>
      {questions && (
        <div className="max-w-[40rem]">
          <h2 className="font-bold">{t('learn.lesson.questions')}</h2>
          <ol data-testid="lesson-questions" className="mt-1 list-decimal space-y-1 ps-6">
            {QUESTIONS.map((q) => <li key={q}>{t(`learn.lesson.${id}.${q}`)}</li>)}
          </ol>
        </div>
      )}
      {onNext && <Button variant="primary" onClick={onNext}>{t('learn.lesson.next')}</Button>}
    </>
  );
  return start ? <Study fen={view?.fen ?? start.fen} last={view?.last} orientation={sideOf(start.fen)}>{text}</Study> : <div className="max-w-[40rem] space-y-5">{text}</div>;
}

/** The one position a lesson from your own games opens with when there are too few (350): tried first, as every lesson is. Nothing is saved. */
function Try({ pos, onNext }: { pos: Own; onNext: () => void }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <PuzzleBoard id={pos.m.id} start={{ fen: pos.m.fen, solution: pos.solution.slice(0, 1) }} themes={[]} plain alternative={weighOwn(pos.m)}
      onDone={() => setDone(true)} onNext={onNext} nextText={t('learn.lesson.next')}
      lead={(
        <div className="space-y-4 pb-1">
          <p className="text-ink-soft">{t('learn.lesson.try.example')}</p>
          <PageHeader id="lesson-h" title={t(done ? 'learn.lesson.try.after' : 'learn.lesson.try.ask')} />
        </div>
      )} />
  );
}

/** Example: one solved puzzle. The questions to ask come one at a time; after the last, its line plays on the board. */
function Example({ id, p, onNext }: { id: LessonId; p: Puzzle; onNext: () => void }) {
  const t = useT();
  const [start] = useState(() => toSessionStart(p));
  const line = useDrillLine(start.fen, start.solution);
  const [asked, setAsked] = useState(1);
  const all = asked === QUESTIONS.length;
  return (
    <Study fen={line.view?.fen ?? start.fen} last={line.view?.last ?? [start.opening.slice(0, 2), start.opening.slice(2, 4)]} orientation={sideOf(start.fen)}>
      <PageHeader id="lesson-h" title={t('learn.lesson.example.title')} lead={t('learn.lesson.example.lead')} />
      <ol data-testid="lesson-questions" aria-live="polite" className="max-w-[40rem] list-decimal space-y-2 ps-6 text-title">
        {QUESTIONS.slice(0, asked).map((q, i) => <li key={q} className={i === asked - 1 ? 'font-bold' : 'text-ink-soft'}>{t(`learn.lesson.${id}.${q}`)}</li>)}
      </ol>
      {all && <Line label={t('puzzles.board.solutionLine')} line={line} go={line.go} />}
      {all ? <Button variant="primary" onClick={onNext}>{t('learn.lesson.next')}</Button> : <Button onClick={() => setAsked(asked + 1)}>{t('learn.lesson.example.more')}</Button>}
    </Study>
  );
}
