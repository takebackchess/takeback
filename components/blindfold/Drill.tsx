'use client';

import { useEffect, useRef, useState } from 'react';
import DrillBoard from './DrillBoard';
import MoveInput from '@/components/play/MoveInput';
import { figurines } from '@/components/chess/San';
import { Button } from '@/components/ui';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { latinSquares } from '@/lib/play/notation';
import { nextAid, type Aid, type AidState } from '@/lib/blindfold/aids';
import { STAGES, type DrillSlug } from '@/lib/blindfold/stages';
import { PASS, piecesOf, ROUND, walk, xy, type Man, type Task } from '@/lib/blindfold/tasks';
import { toSan } from '@/lib/play/game';
import { describePieces } from '@/lib/puzzles/describe';
import { moveWords } from '@/lib/speech/moves';
import type { T } from '@/lib/i18n/t';
import { End, LEFT, passText, RIGHT, save, SPLIT, type useSpeech } from '@/app/[locale]/blindfold/shared';

type Answered = { right: boolean; ms: number; aid: Aid };
const SQUARE = /^[a-h][1-8]$/;
const QUICK = 3000;
/** Stages where a glance is enough, so the time tells seeing from working out. */
const GLANCE: DrillSlug[] = ['board', 'lines'];

const man = (m: string, t: T) => t(`blindfold.man.${m as Man}`);
function question(q: Task, t: T): string {
  if (q.kind === 'where') return q.moved ? t(`blindfold.whereMoved.${q.man!}`) : t(`blindfold.where.${q.man!}`);
  return t(`blindfold.task.${q.kind}`, q.man ? { man: man(q.man, t) } : q.vars);
}
function answerText(q: Task, a: string, t: T): string {
  if (a === 'none') return t('blindfold.none');
  if (a === 'light' || a === 'dark') return t(`blindfold.answer.${a}`);
  if (q.kind === 'mate') return moveWords(a, t);
  return /^[wb][kqrbnp]$/.test(a) && q.kind !== 'pass' && q.kind !== 'name' ? man(a, t) : a;
}
const LEVEL = Object.fromEntries(STAGES.map((s) => [s.slug, s.id])) as Record<DrillSlug, (typeof STAGES)[number]['id']>;
const opening = (q: Task) => (q.study ? 'study' : q.moves ? 'moves' : 'ask');

/** One round: ten questions whose board fades as they are answered. */
export default function Drill({ slug, tasks, aid: start, sp, again }: { slug: DrillSlug; tasks: Task[]; aid: Aid; sp: ReturnType<typeof useSpeech>; again: () => void }) {
  const t = useT();
  const locale = useLocale();
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<'study' | 'moves' | 'ask' | 'done'>(opening(tasks[0]));
  const [aids, setAids] = useState<AidState>({ aid: start, streak: 0 });
  const [log, setLog] = useState<Answered[]>([]);
  const [given, setGiven] = useState('');
  const [ply, setPly] = useState(0);
  const [typed, setTyped] = useState('');
  const [note, setNote] = useState('');
  const [from, setFrom] = useState(''); // mate: the square tapped first
  const asked = useRef(0);
  const ask = useRef<HTMLHeadingElement>(null);
  const done = useRef<HTMLParagraphElement>(null); // focused, not the Next button: the Enter that answered would press it
  const box = useRef<HTMLDivElement>(null);
  const read = useRef(sp.read);
  useEffect(() => { read.current = sp.read; });

  const q = tasks[i] as Task | undefined; // none once the round is over
  const words = q && question(q, t);
  const list = q?.fen && describePieces(q.fen, t);
  // the ring is only drawn: said by counting, since its name is the answer (369)
  const place = q?.kind === 'name' ? t('blindfold.ringed', { file: xy(q.marks[0])[0] + 1, rank: xy(q.marks[0])[1] + 1 }) : '';
  useEffect(() => {
    if (phase === 'done') return done.current?.focus({ preventScroll: true });
    ask.current?.focus({ preventScroll: true }); // the heading of whichever step this is
    if (phase !== 'ask' || !words) return;
    asked.current = performance.now();
    read.current([words, place, list].filter(Boolean).join(' '));
  }, [phase, i, words, place, list]);

  // one column: each question starts with its first line under the bar, so question, board and choices share the screen
  useEffect(() => { if (innerWidth < 1024) box.current?.scrollIntoView({ block: 'start' }); }, [i]);

  const score = log.filter((l) => l.right).length;
  if (!q) {
    const bare = log.filter((l) => l.aid === 0);
    return (
      <End text={passText(t, score, ROUND, PASS)} again={again} after={score >= PASS ? slug : undefined}>
        <p>{bare.length ? t('blindfold.bare', { right: bare.filter((l) => l.right).length, of: bare.length }) : t('blindfold.bareNone')}</p>
        {GLANCE.includes(slug) && <p>{t('blindfold.quick', { n: log.filter((l) => l.right && l.ms < QUICK).length, of: ROUND })}</p>}
      </End>
    );
  }

  function answer(a: string) {
    if (!q || phase !== 'ask') return;
    const right = q.answers.includes(a);
    const next = [...log, { right, ms: performance.now() - asked.current, aid: aids.aid }];
    setLog(next);
    setAids(nextAid(aids, right));
    setGiven(a);
    setPhase('done');
    const wrong = t('blindfold.wrongIts', { answer: q.answers.map((x) => answerText(q, x, t)).join(', ') });
    sp.read(right ? t('blindfold.right') : wrong);
    const s = next.filter((l) => l.right).length;
    if (next.length === ROUND) void save({ level: LEVEL[slug], result: s >= PASS ? 'pass' : 'fail', score: s, peeks: 0 });
  }
  function next() {
    setI(i + 1);
    if (tasks[i + 1]) setPhase(opening(tasks[i + 1]));
    setPly(0);
    setTyped('');
    setNote('');
    setFrom('');
  }
  function submit() {
    const sq = latinSquares(typed.trim().toLowerCase(), locale);
    if (SQUARE.test(sq)) answer(sq);
    else setNote(t('blindfold.typeSquare'));
  }
  function move(input: string) {
    const san = toSan(q!.fen!, input);
    if (san) answer(san);
    else setNote(t('play.notLegal', { move: input }));
  }
  function tap(sq: string) {
    if (q!.kind !== 'mate') return answer(sq);
    setNote('');
    if (!from) return setFrom(sq);
    setFrom('');
    if (from !== sq) move(from + sq);
  }
  function step() {
    if (ply === q!.moves!.length) return setPhase('ask');
    sp.announce(moveWords(q!.moves![ply], t));
    setPly(ply + 1);
  }

  const over = phase === 'done';
  const aid = over || phase === 'study' ? 3 : aids.aid;
  const now = phase === 'moves' ? walk(q.moves!.slice(0, ply)) : undefined;
  const pieces = now ? piecesOf(now.chess) : q.pieces;
  const seen = Object.entries(q.pieces).map(([sq, m]) => `${man(m, t)} ${sq}`).join(', ');
  const last = log.at(-1);
  const taps = phase === 'ask' && !q.options;
  return (
    <div ref={box} className={`${SPLIT} scroll-mt-16`} data-testid="drill" data-kind={q.kind}>
      <div className={`${RIGHT} side:row-start-1`}>
        <p className="flex flex-wrap gap-x-5 text-ink-soft tabular-nums">
          <span>{t('blindfold.status', { n: i + 1, of: ROUND, right: score })}</span>
          <span data-testid="drill-aid">{t(`blindfold.aid.${aids.aid}`)}</span>
        </p>
        {phase === 'study' && <><h2 ref={ask} tabIndex={-1} className="text-title font-semibold outline-none">{t('blindfold.study')}</h2><p className="sr-only">{seen}</p></>}
        {phase === 'moves' && <h2 ref={ask} tabIndex={-1} className="text-title font-semibold outline-none">{t('blindfold.stepMoves')}</h2>}
        {(phase === 'ask' || over) && (
          <div className="border-y-2 border-ink py-4">
            <h2 ref={ask} tabIndex={-1} data-testid="blindfold-question" className="text-title font-semibold outline-none">{words}{place && <span className="sr-only"> {place}</span>}</h2>
            {list && <p className="mt-2 text-title tabular-nums">{list}</p>}
          </div>
        )}
      </div>
      <div className={LEFT}>
        <DrillBoard aid={aid} label={t(taps ? 'blindfold.pickSquare' : 'blindfold.lessonBoard')} cross={slug === 'board' && aid > 1}
          pieces={aid === 3 ? pieces : {}} onTap={taps ? tap : undefined}
          marks={over ? [...q.marks, ...q.answers.filter((a) => SQUARE.test(a) && !q.marks.includes(a))] : from ? [from] : phase === 'ask' ? q.marks : []}
          lines={over ? q.lines : aid === 3 && now?.last ? [now.last.path.slice(-2)] : []} wrong={over && !last?.right && SQUARE.test(given) ? given : undefined} />
      </div>
      <div className={`${RIGHT} side:row-start-2`}>
        {phase === 'study' && <Button variant="primary" onClick={() => setPhase('ask')}>{t(aids.aid === 3 ? 'blindfold.askMe' : 'blindfold.hide')}</Button>}
        {phase === 'moves' && <>
          <ol aria-label={t('play.movesLabel')} className="flex min-h-[4.5rem] flex-wrap content-start gap-x-4 gap-y-1 text-title tabular-nums">
            {q.moves!.slice(0, ply).map((m, k) => <li key={k}><bdi>{k % 2 === 0 ? `${k / 2 + 1}. ` : ''}{figurines(m)}</bdi></li>)}
          </ol>
          <Button variant="primary" onClick={step}>{t(ply === 0 ? 'blindfold.firstMove' : ply < q.moves!.length ? 'blindfold.nextMove' : 'blindfold.askMe')}</Button>
        </>}
        {phase === 'ask' && q.options && (
          <div className="flex flex-wrap gap-3">
            {q.options.map((o) => <Button key={o} className="min-w-20 text-title" onClick={() => answer(o)}>{o === 'light' || o === 'dark' ? t(`blindfold.option.${o}`) : answerText(q, o, t)}</Button>)}
          </div>
        )}
        {taps && q.kind === 'mate' && <><p className="text-ink-soft">{t('blindfold.tapMove')}</p><MoveInput fen={q.fen!} onMove={move} voice={sp.voice} /></>}
        {/* finding a named square by typing its name would be no answer */}
        {taps && q.kind !== 'mate' && q.kind !== 'find' && (<>
          <p className="text-ink-soft">{t('blindfold.tapSquare')}</p>
          <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            <label className="flex flex-col gap-1 font-semibold">
              {t('blindfold.yourSquare')}
              <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="e4" autoComplete="off" autoCapitalize="none" spellCheck={false}
                className="min-h-11 w-24 rounded-sm border border-ink-soft bg-surface px-3 py-2 font-normal text-ink placeholder:text-ink-soft" />
            </label>
            <Button type="submit">{t('blindfold.answerButton')}</Button>
          </form>
        </>)}
        <p role="status" className="empty:hidden">{note}</p>
        {over && last && <>
          <div className="space-y-1">
            <p ref={done} tabIndex={-1} data-testid="drill-feedback" className={`text-title font-semibold outline-none ${last.right ? '' : 'text-danger'}`}>
              {last.right ? t('blindfold.right') : t('blindfold.wrongIts', { answer: q.answers.map((a) => answerText(q, a, t)).join(', ') })}
            </p>
            {!last.right && <p>{t('blindfold.look')}</p>}
            <p className="text-ink-soft tabular-nums">
              {t('blindfold.time', { s: new Intl.NumberFormat(locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(last.ms / 1000) })}
              {last.right && GLANCE.includes(slug) && ` ${t('blindfold.timeHint')}`}
            </p>
          </div>
          <Button variant="primary" onClick={next}>{t(i + 1 === ROUND ? 'blindfold.finish' : 'blindfold.nextQuestion')}</Button>
        </>}
      </div>
    </div>
  );
}
