'use client';

import { formatResult, tagValue } from '@/lib/games/filter';
import { againstBot, displayName } from '@/lib/names';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from '@/components/Board';
import MoveList from './MoveList';
import { Button, Field, PageHeader } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';
import { NOTE_MAX, REASONS, asksLeft, dropDraft, isMine, saveDraft, saveSelf, type Notes, type Reasons, type SelfReview as Saved } from '@/lib/review/self';
import type { GameRow, MoveRow } from '@/lib/types';
import { keyIs } from '@/lib/keys';
import { figurines } from '@/components/chess/San';
import { isolated, ltr } from '@/lib/i18n/t';

/**
 * The game with every engine mark hidden: no eval bar, graph, grades or arrows. You mark the moves you think were
 * your mistakes, and note what you were thinking on any move, then compare (`onDone`, after saving) or skip straight
 * to the engine (`onSkip`, nothing saved). `saved`: an earlier self-review or draft of this game, to start from.
 * W1: every change is kept in a draft (lib/review/self.ts saveDraft) as you go, so nothing typed is lost; `onLater`
 * after "save and continue later". W6: `analysing`, the engine hasn't finished: compare waits for it.
 * A marked move may also ask why it happened (lib/review/self.ts REASONS): one tap or none, a few moves a day.
 */
export default function SelfReview({ game, moves, saved, analysing = false, onDone, onSkip, onLater }:
  { game: GameRow; moves: MoveRow[]; saved?: Saved; analysing?: boolean; onDone: () => void; onSkip: () => void; onLater: () => void }) {
  const t = useT();
  const [ply, setPly] = useState(0);
  const [marked, setMarked] = useState<ReadonlySet<number>>(() => new Set(saved?.marked));
  const [notes, setNotes] = useState<Notes>(() => ({ ...saved?.notes }));
  const [reasons, setReasons] = useState<Reasons>(() => ({ ...saved?.reasons }));
  const [asks, setAsks] = useState(0); // marked moves that may still ask for a reason today
  const [flipped, setFlipped] = useState(game.userColor === 'black');
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false); // skipping would throw marks and notes away
  const root = useRef<HTMLDivElement>(null);
  const n = moves.length;
  const fens = useMemo(() => {
    const c = new Chess(moves[0].fen);
    return [c.fen(), ...moves.map((m) => { c.move(m.san); return c.fen(); })];
  }, [moves]);
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { let alive = true; asksLeft(game.id).then((n) => alive && setAsks(n), () => {}); return () => { alive = false; }; }, [game.id]);

  // W1, the draft: written a moment after the last change, and at once when the page is hidden or left
  const start = useRef({ marked, notes, reasons });
  const unsaved = useRef<{ marked: number[]; notes: Notes; reasons: Reasons } | null>(null);
  const closed = useRef(false); // compared or skipped: no draft after that
  const flush = useCallback(() => {
    const u = unsaved.current;
    unsaved.current = null;
    return u && !closed.current ? saveDraft(game.id, u.marked, u.notes, undefined, u.reasons) : Promise.resolve();
  }, [game.id]);
  useEffect(() => {
    if (marked === start.current.marked && notes === start.current.notes && reasons === start.current.reasons) return; // opened, not changed
    unsaved.current = { marked: [...marked], notes, reasons };
    const timer = setTimeout(() => void flush().catch(() => {}), 800);
    return () => clearTimeout(timer);
  }, [marked, notes, reasons, flush]);
  useEffect(() => {
    const save = () => void flush().catch(() => {});
    const hide = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', hide);
    return () => { window.removeEventListener('pagehide', save); document.removeEventListener('visibilitychange', hide); save(); };
  }, [flush]);

  const cur = ply > 0 ? moves[ply - 1] : undefined;
  const mine = cur !== undefined && isMine(game, cur);
  const on = cur !== undefined && marked.has(cur.ply);
  const toggle = () => {
    if (!cur || !mine) return;
    const next = new Set(marked);
    if (on) next.delete(cur.ply); else next.add(cur.ply);
    setMarked(next);
  };
  const compare = () => {
    if (analysing) return;
    closed.current = true;
    saveSelf(game.id, [...marked], notes, undefined, reasons).then(onDone, (e) => { closed.current = false; setError((e as Error).message); });
  };
  const later = () => { unsaved.current = { marked: [...marked], notes, reasons }; flush().then(onLater, (e) => setError((e as Error).message)); };
  const skip = () => { closed.current = true; void dropDraft(game.id).catch(() => {}); onSkip(); };
  const any = marked.size > 0 || Object.values(notes).some((v) => v.trim());
  const note = cur ? notes[ply] ?? '' : '';
  // the first few moves marked ask, and one already answered keeps its answer in reach
  const asked = on && (reasons[ply] !== undefined || [...marked].indexOf(ply) < asks);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).closest('input, textarea, select')) return; // typing a note
    const k = e.key;
    if (k === 'ArrowLeft') setPly(Math.max(0, ply - 1));
    else if (k === 'ArrowRight') setPly(Math.min(n, ply + 1));
    else if (k === 'Home') setPly(0);
    else if (k === 'End') setPly(n);
    else if (keyIs(e, 'f')) setFlipped((f) => !f);
    else if (keyIs(e, 'm')) toggle();
    else return;
    e.preventDefault();
  };

  const uci = cur?.uci;
  const event = againstBot(game) ? undefined : tagValue(game.event), round = tagValue(game.round), tc = tagValue(game.timeControl); // V21: the header's meta line
  const announce = cur ? `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${cur.san}${on ? `, ${t('self.markedShort')}` : ''}` : t('review.start');
  return (
    <div ref={root} tabIndex={-1} style={{ outline: 'none' }} onKeyDown={onKeyDown} className="space-y-6 px-4 pb-16 pt-10 sm:px-6 sm:pt-14" data-testid="self-review">
      <p className="sr-only" aria-live="polite">{announce}</p>
      <PageHeader title={<>{t('games.vs', { white: displayName(game.white, t), black: displayName(game.black, t) })} <span className="whitespace-nowrap">{formatResult(game.result)}</span></>}
        lead={<>
          {(event || round || tc) && <span className="mb-2 block">
            {event && <span className="me-4"><bdi>{event}</bdi></span>}
            {round && <span className="me-4">{isolated(t('games.round', { round: ltr(round) }))}</span>}
            {tc && <span>{isolated(t('games.timeControl', { tc: ltr(tc) }))}</span>}
          </span>}
          {t('self.intro')}
        </>} />
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <div className="w-full max-w-[520px] xl:max-w-[624px]">
          {/* view only: moving pieces here would start lines, which belong to the engine review */}
          <Board fen={fens[ply]} orientation={flipped ? 'black' : 'white'} announce={false} interactive={false}
            lastMove={uci ? [uci.slice(0, 2), uci.slice(2, 4)] : undefined} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1">
              {([['review.first', '«', 0], ['review.prev', '‹', Math.max(0, ply - 1)], ['review.nextMove', '›', Math.min(n, ply + 1)], ['review.last', '»', n]] as const).map(([k, glyph, to]) => (
                <Button key={k} className="min-w-11 !px-0 text-title" aria-label={t(k)} title={t(k)} aria-disabled={to === ply} onClick={() => setPly(to)}>
                  <span aria-hidden="true" className="inline-block rtl:-scale-x-100">{glyph}</span>
                </Button>
              ))}
            </div>
            <Button aria-pressed={on} aria-disabled={!mine} onClick={toggle} data-testid="self-mark">{t('self.mark')}</Button>
          </div>
          <p className="mt-2 min-h-6 text-sm text-ink-soft">{cur && !mine ? t('self.notYours') : <span className="pointer-coarse:hidden">{t('self.keys')}</span>}</p>
          {asked && (
            <div className="mt-2" data-testid="self-reason">
              <p id="self-reason-h" className="text-sm text-ink-soft">{t('self.reason.ask')}</p>
              <div role="group" aria-labelledby="self-reason-h" className="mt-2 flex flex-wrap gap-2">
                {REASONS.map((r) => (
                  <Button key={r} className="text-start text-sm" aria-pressed={reasons[ply] === r}
                    onClick={() => setReasons(reasons[ply] === r ? Object.fromEntries(Object.entries(reasons).filter(([k]) => Number(k) !== ply)) : { ...reasons, [ply]: r })}>
                    {t(`self.reason.${r}`)}
                  </Button>
                ))}
              </div>
            </div>
          )}
          {cur && (
            <div className="mt-4">
              <Field label={figurines(t('self.note', { move: `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${cur.san}` }))} hint={t('self.noteHint')}>
                {/* grows with its text where field-sizing is supported; three rows elsewhere */}
                <textarea key={ply} rows={3} maxLength={NOTE_MAX} value={note} data-testid="self-note" className="field-sizing-content min-h-20"
                  onChange={(e) => setNotes({ ...notes, [ply]: e.target.value })} />
              </Field>
              {note.length > NOTE_MAX - 200 && <p className="mt-1 text-sm tabular-nums text-ink-soft" data-testid="self-note-left">{t('self.noteLeft', { count: NOTE_MAX - note.length })}</p>}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-4">
          <MoveList moves={moves} ply={ply} onSelect={setPly} marked={marked} />
          <p className="tabular-nums" data-testid="self-count">{t('self.count', { n: marked.size })}</p>
          {analysing && <p role="status" data-testid="self-analysing">{t('self.analysing')}</p>}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Button variant="primary" aria-disabled={analysing} onClick={compare}>{t('self.compare')}</Button>
            <Button variant="quiet" onClick={later}>{t('self.later')}</Button>
            <Button variant="quiet" aria-expanded={asking} onClick={() => (any ? setAsking(!asking) : skip())}>{t('self.skip')}</Button>
          </div>
          {asking && (
            <div className="space-y-2" data-testid="self-skip-ask">
              <p className="font-bold">{t('self.skipAsk')}</p>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                <Button onClick={skip}>{t('self.skipYes')}</Button>
                <Button variant="quiet" onClick={() => setAsking(false)}>{t('self.skipNo')}</Button>
              </div>
            </div>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      </div>
    </div>
  );
}
