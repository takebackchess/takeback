'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { San } from '@/components/chess/San';
import { useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { MemoryStep } from '@/components/plan/MemoryStep';
import { RunClock } from '@/components/plan/RunClock';
import { RunEnd } from '@/components/plan/RunEnd';
import PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import QueueItem, { type Result } from '@/components/puzzle/QueueItem';
import SaveFailed from '@/components/puzzle/SaveFailed';
import { Button, ButtonLink, LoadFailed, Placeholder } from '@/components/ui';
import { db } from '@/lib/db';
import { disposeRefuteEngine } from '@/lib/puzzles/refute';
import { displayName } from '@/lib/names';
import { partName } from '@/lib/plan/pictures';
import { isOver, partAt } from '@/lib/plan/run';
import { nextVisit } from '@/lib/plan/schedule';
import { drawn, loadRun, loadSession, newRun, nextStep, saveRun, standIn, stepId, type Answer, type Run, type Session, type Step } from '@/lib/plan/session';
import { markDone } from '@/lib/plan/week';
import { reviewLine } from '@/lib/openings/repertoire';
import { settleMissed } from '@/lib/puzzles/missed';
import { addJudging, settleCritical, settleMistake, settlePuzzle } from '@/lib/puzzles/play';
import { toSessionStart } from '@/lib/puzzles/session';
import { sendSetEnd } from '@/lib/setEndEvent';
import { getBudget } from '@/lib/settings';

const MAIN = 'overflow-x-clip px-4 pb-16 pt-6 sm:px-6 [--board-above:15rem]';
type Now = { step: Step; part: number; n: number };
type About = { move?: string; name?: string; found: boolean };
const SAN = { b: (x: string) => <span className="whitespace-nowrap"><San>{x}</San></span> };

/** Where one of your own positions came from. */
async function aboutOf(step: Step, t: ReturnType<typeof useT>): Promise<About | undefined> {
  const it = 'item' in step ? step.item : undefined, at = it?.kind === 'cards' ? it.mistake : it?.kind === 'critical' ? it.critical : undefined;
  if (!at) return;
  const [g, m] = await Promise.all([db.games.get(at.gameId), db.moves.get([at.gameId, at.ply])]);
  const [, side, , , , no] = m?.fen.split(' ') ?? [];
  return { move: m && `${no}${side === 'w' ? '.' : '...'}${m.san}`, name: g && displayName(g.userColor === 'white' ? g.black : g.white, t), found: it?.kind === 'critical' && it.critical.found };
}

export default function PlanRunPage() {
  const t = useT();
  const [run, setRun] = useState<Run>(), [now, setNow] = useState<Now | null>(); // null: nothing left to play
  const [about, setAbout] = useState<About>(), [judged, setJudged] = useState(false), [over, setOver] = useState(false), [error, setError] = useState('');
  const live = useRef<Run>(undefined), ms = useRef(0), session = useRef<Session>(undefined), seen = useRef(new Set<string>()), n = useRef(0);
  const saving = useRef<Promise<unknown>>(Promise.resolve()), region = useRef<HTMLDivElement>(null);
  useEffect(() => disposeRefuteEngine, []);

  const keep = useCallback((r: Run) => { live.current = r; setRun(r); return saveRun(r).catch(() => {}); }, []);
  const save = useCallback(() => { if (live.current && !live.current.over) saveRun((live.current = { ...live.current, ms: ms.current })).catch(() => {}); }, []);
  const end = useCallback(() => {
    if (!live.current) return;
    const done = { ...live.current, ms: ms.current, over: true as const };
    void keep(done);
    if (isOver(done.ms, done)) markDone(Date.now()).catch(() => {});
  }, [keep]);

  /** The next position: from the part the clock is in, or from the one after it when that has nothing left. */
  const advance = useCallback(async () => {
    setError('');
    try {
      const r = live.current!, first = partAt(ms.current, r, r.parts.length);
      for (let i = 0; i < r.parts.length; i++) {
        const part = (first + i) % r.parts.length, step = await nextStep(r.parts[part], session.current!, seen.current);
        if (!step) continue;
        const from = await aboutOf(step, t).catch(() => undefined);
        seen.current.add(stepId(step));
        setAbout(from); setJudged(false); setNow({ step, part, n: ++n.current });
        return;
      }
      setNow(null);
    } catch { setError(t('plan.run.failed')); }
  }, [t]);

  // runs again when the page is come back to: a session dropped by the Start button begins anew, one taken up again after its ending goes on, one under way stays as it is
  useEffect(() => {
    let alive = true;
    (async () => {
      const kept = await loadRun();
      if (!alive || (kept && live.current && (kept.over || !live.current.over))) return;
      const [s, minutes] = await Promise.all([loadSession(), getBudget()]);
      if (!alive) return;
      const r = kept ?? newRun(minutes, s.parts);
      session.current = s; ms.current = r.ms; seen.current = new Set(r.answers.map((a) => a.id));
      setNow(undefined); setOver(isOver(r.ms, r));
      await keep(r);
      if (alive && !r.over) await advance();
    })().catch((e) => { if (alive) setError(String(e?.message ?? e)); });
    return () => { alive = false; };
  }, [advance, keep]);

  function answer(solved: boolean, r?: Result) {
    if (!now || !live.current || judged) return;
    setJudged(true);
    const { step, part, n: at } = now, id = 'memory' in step ? `memory:${at}` : stepId(step);
    if ('item' in step && r) {
      const it = step.item;
      if (it.kind === 'cards') saving.current = settleMistake(it.id, r);
      else if (it.kind === 'critical') saving.current = settleCritical(it.id, r);
      else if (it.kind === 'missed') saving.current = settleMissed(it.missed, r);
      else if (it.kind === 'lines') saving.current = reviewLine(it.line, r.solved, r.timeMs);
    } else if ('puzzle' in step && r) saving.current = settlePuzzle(step.puzzle, step.mode, r);
    saving.current.then(sendSetEnd, () => {}); // the header counts again; <SaveFailed> says what failed
    void keep({ ...live.current, ms: ms.current, answers: [...live.current.answers, { part, id, solved, as: standIn(live.current.parts[part], step) }] });
    if (solved || 'memory' in step) return;
    const item = 'item' in step ? step.item : { kind: 'missed' as const, id: step.puzzle.id, at: 0, missed: { id: step.puzzle.id, puzzle: step.puzzle, due: 0, fresh: false } };
    const more = (a: Partial<Answer>) => { if (live.current) void keep({ ...live.current, answers: live.current.answers.map((x) => (x.id === id ? { ...x, ...a } : x)) }); };
    void saving.current.then(() => nextVisit(item)).then((back) => more({ back, ...drawn(item) }), () => {});
  }

  function next() {
    if (live.current && isOver(ms.current, live.current)) return end();
    region.current?.focus({ preventScroll: true });
    void advance();
  }
  function goOn() {
    const r = { ...live.current! }; delete r.over;
    const more = isOver(r.ms, r);
    setOver(false); setNow(undefined);
    void keep(more ? { ...r, extra: Math.max(0, Math.round(r.ms / 60_000) - r.minutes) + 5 } : r);
    void (async () => { session.current ??= await loadSession(); await advance(); })();
  }

  const title = <h1 className="sr-only">{t('plan.run.title')}</h1>;
  if (run?.over) return <main className={MAIN}><RunEnd run={run} onMore={goOn} /></main>;
  if (error) return <main className={MAIN}>{title}<LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => { if (live.current && session.current) void advance(); else location.reload(); }} /></main>;
  if (now === null) return (
    <main className={MAIN}>{title}
      <section className="space-y-4" data-testid="run-none">
        <p className="text-title font-bold">{t('plan.run.none')}</p>
        {run?.answers.length ? <Button variant="primary" onClick={end}>{t('plan.run.see')}</Button> : <ButtonLink variant="primary" href="/plan">{t('plan.title')}</ButtonLink>}
      </section>
    </main>
  );
  if (!run || !now) return <main className={MAIN}>{title}<Placeholder label={t('home.loading')} className="h-[32rem] rounded-md" /></main>;

  const { step, part } = now, it = 'item' in step ? step.item : undefined;
  const as = standIn(run.parts[part], step), nextText = over ? t('plan.run.see') : undefined;
  const lead = (
    <div data-session-lead className="space-y-2 pb-1">
      <p className="text-ink-soft">{about?.name ? <T k="home.puzzle.from" vars={{ name: about.name }} components={{ name: (s) => <bdi>{s}</bdi> }} /> : t(as ? `plan.part.${as}` : partName(run.parts[part]))}</p>
      <h2 className="text-headline font-bold text-balance">
        {it?.kind === 'lines' ? t('home.session.line') : it?.kind === 'missed' ? t(it.missed.fresh ? 'home.session.fresh' : 'home.session.missed')
          : about?.found ? t('home.session.found') : about?.move ? <T k="home.session.played" vars={{ move: about.move }} components={SAN} /> : t('puzzles.goal.general')}
      </h2>
    </div>
  );
  const onJudged = (id: string, j: { bestListed: boolean; missedKinds: string[] }) => void saving.current.then(() => addJudging(id, j)).catch(() => {});
  const onDone = (r: Result) => answer(r.solved, r);

  return (
    <main className={MAIN}>
      {title}
      <RunClock run={run} ms={ms} save={save} onOver={() => setOver(true)} onStop={end} />
      <SaveFailed />
      <div ref={region} tabIndex={-1} className="c-plan-step outline-none" data-testid="run-step" data-part={run.parts[part].kind}>
        {it ? <QueueItem key={now.n} item={it} onDone={onDone} onJudged={onJudged} onNext={next} onHandOff={() => {}} lead={lead} nextText={nextText} />
          : 'puzzle' in step ? <PuzzleBoard key={now.n} id={step.puzzle.id} start={toSessionStart(step.puzzle)} themes={step.puzzle.themes} game={step.puzzle.game} onDone={onDone} onJudged={onJudged} onNext={next} lead={lead} plain nextText={nextText} comesBack={judged} />
            : <MemoryStep key={now.n} onDone={() => answer(true)} onFail={() => setError(t('plan.run.failed'))} next={<Button variant="primary" onClick={next}>{nextText ?? t('puzzles.board.next')}</Button>} />}
      </div>
    </main>
  );
}
