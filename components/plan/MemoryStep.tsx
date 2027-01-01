'use client';

import dynamic from 'next/dynamic';
import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { shapesFor } from '@/components/memory/shapes';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { Button } from '@/components/ui';
import { describePieces } from '@/lib/puzzles/describe';
import { ownPosition, realPosition, type Placement } from '@/lib/memory/positions';
import { reduce } from '@/lib/memory/run';
import { loadSettings, recordRun } from '@/lib/memory/runs';
import { diffText, type Setting } from '@/lib/memory/score';

const square = () => <div className="aspect-square w-full bg-surface-2" />;
const Board = dynamic(() => import('@/components/Board'), { loading: square });
const EditorBoard = dynamic(() => import('@/components/memory/EditorBoard'), { loading: square });
const SPLIT = 'board-side grid gap-[var(--gutter)] [--board-max:max(17rem,min(41.25rem,100svh_-_15rem))] lg:grid-cols-[minmax(0,var(--board-max))_minmax(0,1fr)]';

/** One round of the memory trainer inside a session, with the setting last used there. */
export function MemoryStep({ onDone, onFail, next }: { onDone: () => void; onFail: (e: unknown) => void; next: ReactNode }) {
  const t = useT();
  const [run, send] = useReducer(reduce, { phase: 'settings' });
  const [setting, setSetting] = useState<Setting>(), [answer, setAnswer] = useState<Placement>({});
  const pending = useRef<(() => Placement | null) | null>(null), fail = useRef(onFail);
  useEffect(() => { fail.current = onFail; });

  useEffect(() => {
    let alive = true;
    (async () => {
      const s = await loadSettings();
      const pos = (s.source === 'own' && (await ownPosition(s.pieces))) || (await realPosition(s.pieces));
      if (!alive) return;
      setSetting(s);
      send({ type: 'start', fen: pos.fen, count: pos.count, seconds: s.seconds });
    })().catch((e) => { if (alive) fail.current(e); });
    return () => { alive = false; };
  }, []);
  const timed = run.phase === 'study' && run.left !== undefined;
  useEffect(() => {
    if (!timed) return;
    const id = setInterval(() => send({ type: 'tick' }), 1000);
    return () => clearInterval(id);
  }, [timed]);

  function submit() {
    if (run.phase !== 'rebuild' || !setting) return;
    const placed = pending.current ? pending.current() : answer;
    if (!placed) return; // the typed list says what it can't read
    const after = reduce(run, { type: 'submit', answer: placed });
    send({ type: 'submit', answer: placed });
    if (after.phase === 'result') recordRun({ pieces: after.count, seconds: setting.seconds, source: setting.source, accuracy: after.diff.accuracy, at: Date.now() }).catch(() => {});
    onDone();
  }

  if (run.phase === 'settings') return <div className={SPLIT}>{square()}</div>;
  if (run.phase === 'study') return (
    <div className={SPLIT}>
      <div data-testid="study-board" data-fen={run.fen}><Board fen={run.fen} interactive={false} announce={false} /></div>
      <p className="sr-only">{describePieces(run.fen, t)}</p>
      <div className="c-plan-say min-w-0 space-y-4">
        <h2 className="text-headline font-bold text-balance">{t('memory.study')}</h2>
        {run.left !== undefined && <p className="text-headline font-bold tabular-nums">{t('memory.secondsCount', { count: run.left })}</p>}
        <Button variant="primary" onClick={() => send({ type: 'ready' })}>{t('memory.ready')}</Button>
      </div>
    </div>
  );
  if (run.phase === 'rebuild') return (
    <div className={SPLIT}>
      <EditorBoard key="rebuild" value={answer} onChange={setAnswer} pendingRef={pending} interactive boardClass="" toolsClass="c-plan-say min-w-0 space-y-4">
        <Button variant="primary" onClick={submit}>{t('memory.submit')}</Button>
      </EditorBoard>
    </div>
  );
  return (
    <div className={SPLIT}>
      <div className="min-w-0"><EditorBoard key="result" value={run.answer} onChange={() => {}} shapes={shapesFor(run.diff)} interactive={false} /></div>
      <ResultBlock className="c-plan-say min-w-0" verdict={t('memory.accuracy', { accuracy: run.diff.accuracy })} verdictTestid="memory-accuracy" actions={next}>
        <p>{diffText(run.diff, t)}</p>
      </ResultBlock>
    </div>
  );
}
