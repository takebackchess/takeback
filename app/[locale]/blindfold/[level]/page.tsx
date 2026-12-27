'use client';

import ResetOnHide from '@/components/ResetOnHide';
import { Suspense, useEffect, useRef, useState } from 'react';
import { notFound, useParams } from 'next/navigation';
import { Chess } from 'chess.js';
import Board from '@/components/Board';
import BlindBoard, { usePeek } from '@/components/blindfold/BlindBoard';
import Drill from '@/components/blindfold/Drill';
import Lesson from '@/components/blindfold/Lesson';
import MoveInput from '@/components/play/MoveInput';
import { mulberry32 } from '@/lib/bot/levels';
import type { Aid } from '@/lib/blindfold/aids';
import { levelStats } from '@/lib/blindfold/runs';
import { STAGES, type StageSlug } from '@/lib/blindfold/stages';
import { makeRound, type Task } from '@/lib/blindfold/tasks';
import { pickPuzzle, PuzzleLoadError, type Puzzle } from '@/lib/puzzles/data';
import { getRating } from '@/lib/puzzles/rating';
import { createSession, toSessionStart } from '@/lib/puzzles/session';
import { describePosition } from '@/lib/puzzles/describe';
import { toSan } from '@/lib/play/game';
import { figurines } from '@/components/chess/San';
import { moveWords } from '@/lib/speech/moves';
import { End, fromTo, MAIN, ModePicker, save, passText, SPLIT, LEFT, Reply, RIGHT, StageHeader, useSpeech, type Mode } from '../shared';
import { Button } from '@/components/ui';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { useT } from '@/components/i18n/I18nProvider';

const seed = () => Math.floor(Math.random() * 2 ** 32);
type Speech = ReturnType<typeof useSpeech>;

type P3 = { p: Puzzle; fen: string; lastMove: [string, string]; showing: boolean; mine?: string; reply: string; outcome?: string; missed?: { from: string; to: string } };

async function nextPuzzle(seen: Set<string>): Promise<Puzzle> {
  const { rating } = await getRating();
  const r = Math.max(400, rating - 300);
  // no one-movers: two of your own moves at least, three once you have passed this level
  const min = (await levelStats(3)).passes ? 3 : 2;
  // shortcut: repeats puzzles once the nearby shards run out of unseen ones
  const p = (await pickPuzzle(['mix'], r, seen, min)) ?? (await pickPuzzle(['mix'], r, new Set(), min));
  if (!p) throw new PuzzleLoadError('no puzzles');
  return p;
}

function Puzzles({ sp, again }: { sp: Speech; again: () => void }) {
  const t = useT();
  const [n, setN] = useState(0);
  const [solved, setSolved] = useState(0);
  const [peeks, setPeeks] = useState(0);
  const [mode, setMode] = useState<Mode>('coords');
  const [cur, setCur] = useState<P3 | 'error'>();
  const [tick, setTick] = useState(0);
  const [note, setNote] = useState(''); // a move refused on the board
  const peek = usePeek(cur && cur !== 'error' ? cur.fen : '', () => setPeeks((x) => x + 1));
  const seen = useRef(new Set<string>());
  const session = useRef<ReturnType<typeof createSession>>(null);
  const announce = useRef(sp.announce);
  const area = useRef<HTMLDivElement>(null);
  const done = useRef<HTMLParagraphElement>(null); // focused, not the Next button: the Enter that answered would press it
  useEffect(() => {
    announce.current = sp.announce;
  });
  const phase = cur && cur !== 'error' ? (cur.showing ? 'study' : cur.outcome ? 'done' : 'solve') : '';
  useEffect(() => {
    if (phase === 'done') done.current?.focus({ preventScroll: true });
    if (phase === 'solve') area.current?.querySelector<HTMLInputElement>('input[placeholder]')?.focus({ preventScroll: true });
  }, [phase, n]);

  useEffect(() => {
    if (n === 10) return;
    let alive = true;
    nextPuzzle(seen.current).then((p) => {
      if (!alive) return;
      seen.current.add(p.id);
      const s = toSessionStart(p);
      session.current = createSession(s.fen, s.solution);
      const opening = toSan(s.before, s.opening) ?? s.opening;
      setNote('');
      setCur({ p, fen: s.fen, lastMove: fromTo(s.before, s.opening), reply: opening, showing: true });
      const side = s.fen.split(' ')[1] === 'w' ? 'w' : 'b';
      announce.current(`${t(`blindfold.puzzleStart.${side}`, { n: n + 1, move: moveWords(opening, t) })} ${describePosition(s.fen, t)}`);
    }, () => alive && setCur('error'));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- t is fixed per locale, and a locale change remounts the page
  }, [n, tick]);

  if (n === 10) return <End text={t('blindfold.withPeeks', { result: passText(t, solved, 10, 7), peeks })} again={again} after={solved >= 7 ? 'puzzles' : undefined} />;
  if (cur === 'error')
    return (
      <div role="alert" className="space-y-2">
        <p>{t('blindfold.puzzlesError')}</p>
        <Button onClick={() => { setCur(undefined); setTick((x) => x + 1); }}>{t('blindfold.tryAgain')}</Button>
      </div>
    );
  if (!cur) return <p className="text-ink-soft">{t('blindfold.loading')}</p>;

  function hide() {
    setCur((c) => (c && c !== 'error' ? { ...c, showing: false } : c));
    if (innerWidth < 1024) area.current?.scrollIntoView({ block: 'start' }); // one column: board, reply and move box share the screen
    announce.current(t('blindfold.puzzleHidden', { n: n + 1 })); // replaces the position description
  }

  function finish(c: P3, outcome: string, ok: boolean) {
    const s = solved + (ok ? 1 : 0);
    setSolved(s);
    setCur({ ...c, outcome });
    announce.current(`${outcome} ${t('blindfold.puzzleOf', { n: n + 1 })}`);
    if (n === 9) save({ level: 3, result: s >= 7 ? 'pass' : 'fail', score: s, peeks });
  }

  function move(input: string) {
    const c = cur;
    const ses = session.current;
    if (!c || c === 'error' || c.showing || c.outcome || !ses) return;
    const expected = toSan(c.fen, ses.next()) ?? ses.next();
    const san = toSan(c.fen, input);
    if (!san) { // typed moves are checked in the move box, so this one came from the board
      setNote(t('play.notLegal', { move: input }));
      return sp.read(t('play.notLegal', { move: input }));
    }
    setNote('');
    const step = ses.play(san);
    if (step.kind === 'wrong') {
      const [from, to] = fromTo(c.fen, expected);
      return finish({ ...c, missed: { from, to } }, t('blindfold.notSolved', { move: expected }), false);
    }
    if (step.kind === 'solved') return finish({ ...c, fen: ses.fen(), lastMove: fromTo(c.fen, san) }, t('blindfold.solved'), true);
    const after = new Chess(c.fen);
    after.move(san);
    const reply = toSan(after.fen(), step.reply!)!;
    setCur({ ...c, fen: ses.fen(), lastMove: fromTo(after.fen(), reply), mine: san, reply });
    announce.current(t('blindfold.correctReply', { move: moveWords(reply, t) }));
  }

  const side = cur.fen.split(' ')[1] === 'w' ? 'white' : 'black';
  return (
    <div ref={area} data-puzzle-id={cur.p.id} className={`${SPLIT} scroll-mt-16`}>
      <div className={`${RIGHT} !space-y-1 side:row-start-1`}>
        <p className="text-ink-soft tabular-nums">{t('blindfold.puzzleStatus', { n: n + 1, solved })} <span data-testid="blindfold-peeks">{t('blindfold.peeks', { peeks })}</span></p>
        <p className="text-title font-bold">{t(side === 'white' ? 'play.youPlay.w' : 'play.youPlay.b')}</p>
        {cur.showing && <p>{t('blindfold.study')}</p>}
      </div>
      <div className={LEFT}>
        {/* back in sight once answered, with the move that was missed: the picture is checked against the board */}
        {cur.showing || cur.outcome
          ? <Board fen={cur.fen} orientation={side} interactive={false} announce={false} lastMove={cur.lastMove} arrows={cur.missed && [cur.missed]} />
          : <BlindBoard fen={cur.fen} orientation={side} mode={mode} lastMove={cur.lastMove} onMove={move} peeking={peek.on} />}
      </div>
      {(
        <div className={`${RIGHT} side:row-start-2`}>
          {cur.showing ? <Button variant="primary" onClick={hide}>{t('blindfold.hide')}</Button> : cur.outcome ? (
            <>
              <p ref={done} tabIndex={-1} data-testid="blindfold-outcome" className="text-title font-semibold outline-none">{figurines(cur.outcome, true) /* blindfold: letters, not figurines */}</p>
              <Button variant="primary" onClick={() => { setCur(undefined); setN(n + 1); }}>{t(n === 9 ? 'blindfold.finish' : 'blindfold.nextPuzzle')}</Button>
            </>
          ) : (
            <>
              <Reply name={t('blindfold.opponent')} mine={cur.mine} reply={cur.reply} />
              <MoveInput fen={cur.fen} onMove={move} voice={sp.voice} note={note}>{peek.button}</MoveInput>
              {peek.live}
              <ModePicker mode={mode} onChange={setMode} />
            </>
          )}
        </div>
      )}
    </div>
  );
}

type RoundStart = { n: number; tasks: Task[] | null }; // no tasks: the puzzles stage loads its own

function StagePage({ slug }: { slug: Exclude<StageSlug, 'endings' | 'games'> }) {
  const t = useT();
  const sp = useSpeech();
  const { level } = usePrefs();
  const [passed, setPassed] = useState(false);
  const [round, setRound] = useState<RoundStart>();
  const id = STAGES.find((s) => s.slug === slug)!.id;
  useEffect(() => {
    let alive = true;
    levelStats(id).then((s) => alive && setPassed(s.passes > 0), () => {});
    return () => { alive = false; };
  }, [id, round]);
  const begin = () => {
    setRound((r) => ({ n: (r?.n ?? 0) + 1, tasks: slug === 'puzzles' ? null : makeRound(slug, mulberry32(seed())) }));
    scrollTo({ top: 0 });
  };
  // a stage passed before, or a strong player, starts with only the quarters on the board
  const aid: Aid = passed || level === 'strong' ? 1 : 3;
  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <StageHeader slug={slug} lead={round ? undefined : t(`blindfold.stage.${slug}.about`)} skip={round ? undefined : begin} />
      {sp.live}
      {!round ? <Lesson slug={slug} read={sp.read} onStart={begin} />
        : slug !== 'puzzles' && round.tasks ? <Drill key={round.n} slug={slug} tasks={round.tasks} aid={aid} sp={sp} again={begin} />
        : <Puzzles key={round.n} sp={sp} again={begin} />}
      <div className="mt-10 border-t border-rule pt-6">{sp.toggles}</div>
    </main>
  );
}

// the addresses of the first three levels, before the course
const OLD: Record<string, string> = { 1: 'board', 2: 'moves', 3: 'puzzles' };

function Param() {
  const raw = String(useParams<{ level: string }>().level);
  const slug = STAGES.map((s) => s.slug).find((s) => s === (OLD[raw] ?? raw));
  if (!slug || slug === 'endings' || slug === 'games') notFound();
  return <StagePage key={slug} slug={slug} />;
}

function BlindfoldStagePage() {
  const t = useT();
  return <Suspense fallback={<main className={MAIN}>{t('blindfold.loading')}</main>}><Param /></Suspense>;
}

export default function BlindfoldStagePageRoute() {
  return (
    <ResetOnHide>
      <BlindfoldStagePage />
    </ResetOnHide>
  );
}
