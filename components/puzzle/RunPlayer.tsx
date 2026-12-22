'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import { pickPuzzle, type Puzzle } from '@/lib/puzzles/data';
import { keepMiss } from '@/lib/puzzles/missed';
import { ladder } from '@/lib/puzzles/runs/ladder';
import { toSessionStart } from '@/lib/puzzles/session';
import { Button } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';

type Props = {
  mode: 'streak' | 'storm' | 'race';
  startRating: number;
  onResult: (r: { solved: boolean; puzzleId: string }) => void;
  /** A puzzle is ready (the run's clock starts with the first one); false: time is up, so it isn't shown. */
  onShown: (p: Puzzle) => boolean;
  onExhausted: () => void;
  stopped: boolean;
  /** A streak's result, once it ends: beside its last board (under it on phones), so the board stays where it is. */
  result?: ReactNode;
};

const SOLVED_MS = 400;
const MISSED_MS = 800; // long enough to see the arrow

// Plays ladder puzzles one after another until stopped, a streak miss, or the shards run out.
export default function RunPlayer({ mode, startRating, onResult, onShown, onExhausted, stopped, result }: Props) {
  const t = useT();
  const [puzzle, setPuzzle] = useState<Puzzle | null>(null);
  const [n, setN] = useState(0); // index on the ladder of the puzzle to load
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const seen = useRef(new Set<string>());
  const settled = useRef(new Set<string>());
  const [refocus, setRefocus] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const props = useRef({ onResult, onShown, onExhausted, stopped });
  useEffect(() => { props.current = { onResult, onShown, onExhausted, stopped }; });

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (props.current.stopped) return;
    let alive = true;
    pickPuzzle(['mix'], ladder(startRating, n), seen.current).then((p) => {
      if (!alive || props.current.stopped) return;
      if (!p) return props.current.onExhausted();
      seen.current.add(p.id);
      if (props.current.onShown(p)) setPuzzle(p);
    }, () => alive && setFailed(true));
    return () => { alive = false; };
  }, [n, startRating, retry]);

  function onDone(p: Puzzle, r: { solved: boolean }) {
    const id = p.id;
    if (settled.current.has(id) || props.current.stopped) return; // a repeated settle, or after time-up
    settled.current.add(id);
    setRefocus(document.activeElement instanceof HTMLInputElement);
    props.current.onResult({ solved: r.solved, puzzleId: id });
    if (!r.solved) keepMiss(p).catch((e) => console.error('Missed puzzle:', e)); // it comes back in Due today; the run goes on
    if (!r.solved && mode === 'streak') return;
    timer.current = setTimeout(() => setN((k) => k + 1), r.solved ? SOLVED_MS : MISSED_MS);
  }

  if (failed)
    return (
      <div role="alert" className="space-y-3">
        <p>{t('puzzles.loadFailed')}</p>
        <Button onClick={() => { setFailed(false); setRetry((k) => k + 1); }}>{t('puzzles.tryAgain')}</Button>
      </div>
    );
  if (!puzzle) return <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  return (
    <PuzzleBoard
      id={puzzle.id}
      start={toSessionStart(puzzle)}
      fast
      plain={stopped} // the run is over: no dead move box under its last board
      lead={result}
      autoFocus={refocus}
      onDone={(r) => onDone(puzzle, r)}
    />
  );
}
