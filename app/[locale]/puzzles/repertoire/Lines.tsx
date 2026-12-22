'use client';

import { useState } from 'react';
import { Chess } from 'chess.js';
import PuzzleBoard from '@/components/puzzle/PuzzleBoard';
import { triesTree } from '@/components/puzzle/repertoireCard';
import { Button } from '@/components/ui';
import { useT } from '@/components/i18n/I18nProvider';
import { learnNow, posKey, reviewLine, type Chapter, type loadRepertoire, type RepLine } from '@/lib/openings/repertoire';

type Data = Awaited<ReturnType<typeof loadRepertoire>>;
export type Playing = { ch: Chapter; i: number; n: number };
const parseUci = (u: string) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

/** Your moves' line ids along one of a chapter's lines, in order. */
export function yourIds(ch: Chapter, path: Chapter['paths'][number]): string[] {
  const c = new Chess(path.from);
  return path.moves.flatMap((u) => { const id = `${ch.color}:${posKey(c.fen())}`; const mine = c.turn() === ch.color[0]; c.move(parseUci(u)); return mine ? [id] : []; });
}
/** The chapter's lines that hold a move of yours. */
const playable = (ch: Chapter) => ch.paths.filter((p) => yourIds(ch, p).length > 0);

/** Each imported file's chapters, with "Play through a line" and "Learn this chapter now". */
export function ChapterList({ data, onPlay, onChange }: { data: Data; onPlay: (p: Playing) => void; onChange: () => void }) {
  const t = useT();
  const [say, setSay] = useState('');
  const due = new Set(data.due.map((l) => l.id));
  const cards = new Set(data.lines.map((l) => l.id)); // past a book's depth, moves are no cards (W21)
  const rows = data.books.flatMap((b) => b.chapters.map((ch, k) => ({
    ch, label: b.chapters.length === 1 ? b.name : t('puzzles.rep.chapter', { book: b.name, name: ch.name ?? t('puzzles.rep.chapterN', { n: k + 1 }) }),
  }))).filter(({ ch }) => playable(ch).length > 0);
  if (!rows.length) return null;
  const play = (ch: Chapter) => {
    const paths = playable(ch);
    const i = Math.max(0, paths.findIndex((p) => yourIds(ch, p).some((id) => due.has(id)))); // a line with something due first
    onPlay({ ch: { ...ch, paths }, i, n: 0 });
  };
  const learn = (ch: Chapter, label: string, ids: string[]) =>
    void learnNow(ids).then(() => { setSay(t('puzzles.rep.learnDone', { name: label, count: ids.length })); onChange(); }, (e) => setSay(t('puzzles.saveFailed', { error: (e as Error).message })));
  return (
    <div className="border-t border-rule pt-3">
      <h3 className="font-semibold">{t('puzzles.rep.chapters')}</h3>
      <ul role="list" className="divide-y divide-rule">
        {rows.map(({ ch, label }) => {
          const fresh = ch.ids.filter((id) => cards.has(id) && !data.cards[id] && !due.has(id));
          return (
            <li key={ch.key} data-testid="rep-chapter" className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
              <p className="min-w-0 break-words"><bdi className="font-medium">{label}</bdi> <span className="text-sm text-ink-soft tabular-nums">{t('puzzles.rep.newLeft', { count: fresh.length })}</span></p>
              <span className="flex flex-wrap gap-x-5 gap-y-2">
                <Button onClick={() => play(ch)}>{t('puzzles.rep.playLine')}</Button>
                {fresh.length > 0 && <Button variant="quiet" onClick={() => learn(ch, label, fresh)}>{t('puzzles.rep.learnNow')}</Button>}
              </span>
            </li>
          );
        })}
      </ul>
      <p role="status" data-testid="rep-learn-status" className="min-h-6 text-sm">{say}</p>
    </div>
  );
}

/** Line mode: one of the chapter's lines from its start to its end, the opponent's moves played for you; it stops at
 *  your first move the file doesn't give, and that move's card counts as failed. */
export function LineDrill({ playing, lines, cards, onNext, onStop }: { playing: Playing; lines: RepLine[] /* the files' */; cards: RepLine[]; onNext: () => void; onStop: () => void }) {
  const t = useT();
  const [note, setNote] = useState<string>();
  const [saveError, setSaveError] = useState('');
  const { ch, i, n } = playing;
  const path = ch.paths[i];
  const ids = yourIds(ch, path);
  const byId = new Map(lines.map((l) => [l.id, l]));
  const { from, moves } = path;
  const yoursFirst = from.split(' ')[1] === ch.color[0];
  const after = yoursFirst ? from : (() => { const c = new Chess(from); c.move(parseUci(moves[0])); return c.fen(); })();
  const start = yoursFirst ? { fen: from, solution: moves } : { before: from, opening: moves[0], fen: after, solution: moves.slice(1) };
  const onDone = (r: { solved: boolean; timeMs: number; depth?: number }) => {
    if (r.solved) return;
    const id = ids[r.depth ?? 0];
    if (!id) return;
    setNote(byId.get(id)?.comment);
    const card = cards.find((l) => l.id === id);
    if (!card) return; // past the book's depth: no card to fail
    // no time: the whole line's time would read as one slow move in the pace estimate (plan/estimate.ts paceMs, which
    // skips 0); and a line never drilled as a card is not let in as a new one, so it leaves the day's new-line room alone
    void reviewLine(card, false, 0, Date.now(), false).catch((e) => setSaveError(t('puzzles.saveFailed', { error: (e as Error).message })));
  };
  // the file's other moves of yours in a position count too (a transposition keeps its first move as the answer)
  const alternative = async (uci: string, fen: string) => { const l = byId.get(`${ch.color}:${posKey(fen)}`); return !!l && (l.answer === uci || !!l.alts?.includes(uci)); };
  const tree = triesTree(t, (uci, played) => {
    const c = new Chess(start.fen);
    for (const u of played) c.move(parseUci(u));
    return byId.get(`${ch.color}:${posKey(c.fen())}`)?.tries?.[uci];
  });
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-baseline gap-x-4">
        <span className="font-medium">{t('puzzles.rep.lineOf', { n: i + 1, total: ch.paths.length })}</span>
        <Button variant="quiet" className="text-sm" onClick={onStop}>{t('puzzles.rep.stopLine')}</Button>
      </p>
      <PuzzleBoard kind="file" key={`${ch.key}:${i}:${n}`} id={`line:${ch.key}:${i}`} start={start} themes={[]} onDone={onDone}
        onNext={() => { setNote(undefined); setSaveError(''); onNext(); }} alternative={alternative} tree={tree}
        review={note && <p data-testid="rep-note" className="max-w-[40rem] break-words"><span className="font-medium">{t('puzzles.rep.note')}</span> {note}</p>} />
      {saveError && <p role="alert" className="font-bold text-danger">{saveError}</p>}
    </div>
  );
}
