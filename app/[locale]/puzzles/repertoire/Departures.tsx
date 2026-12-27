'use client';

import { Fragment, useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import { Button, SectionHead } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { addLine, type loadRepertoire } from '@/lib/openings/repertoire';
import { fenMove, loadLeft, replyChoices, type LeftFile, type Reply } from '@/lib/openings/leftFile';
import { getEngine } from '@/lib/settings';
import { yourScore } from '@/lib/analysis/score';
import { figurines, San } from '@/components/chess/San';
import { errorLine } from '@/lib/saving';

type Data = Awaited<ReturnType<typeof loadRepertoire>>;
const SHOWN = 10;
const MARK = '\u0001'; // where the move's link goes in the translated sentence

/** "Prepare this position": your answer to the opponent's move out of the file, picked from the move you played and
 *  the engine's top moves (replyChoices), then added to your file. */
function Prepare({ l, onAdded, onError }: { l: LeftFile; onAdded: (r: Reply) => void; onError: (m: string) => void }) {
  const t = useT();
  const [choices, setChoices] = useState<Reply[]>();
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    getEngine().then((s) => replyChoices(l, s.cloud)).then((c) => alive && setChoices(c), () => alive && setChoices([]));
    return () => { alive = false; };
  }, [l]);
  // one live region for loading and for an empty choice (the analysis could not be read)
  if (!choices?.length) return <p role="status" className="pb-3 text-sm text-ink-soft">{t(choices ? 'puzzles.rep.choice.none' : 'puzzles.rep.choice.loading')}</p>;
  const add = () => {
    const r = choices[pick];
    setBusy(true);
    addLine(l.color, l.before, l.uci, r.uci, t('puzzles.rep.added')).then(() => onAdded(r), (e) => { setBusy(false); onError(errorLine(e)); });
  };
  return (
    <fieldset data-testid="rep-choose" className="space-y-1 pb-4">
      <legend className="mb-1 font-medium">{figurines(t('puzzles.rep.choice.title', { move: fenMove(l.before, l.san) }))}</legend>
      {choices.map((r, i) => (
        <label key={r.uci} className="flex min-h-11 items-center gap-3">
          <input type="radio" name={`rep-reply-${l.gameId}`} checked={pick === i} onChange={() => setPick(i)} className="size-5 shrink-0 accent-[var(--accent)]" />
          <span>
            <San className="font-medium">{fenMove(l.yours!.fen, r.san)}</San>
            <span className="text-sm text-ink-soft">
              {' '}{r.played ? t('puzzles.rep.choice.game') : t('puzzles.rep.choice.engine')}
              {r.score && <>{' · '}<bdi dir="ltr" className="tabular-nums">{yourScore(r.score, l.color, t)}</bdi></>}
              {r.depth !== undefined && <>{' · '}{t('puzzles.rep.choice.depth', { depth: r.depth })}</>}
            </span>
          </span>
        </label>
      ))}
      <Button className="mt-2" onClick={add} disabled={busy}>{t('puzzles.rep.choice.add')}</Button>
    </fieldset>
  );
}

/** U16: where your newest games left your imported files, and whose move it was; a position the opponent took out of
 *  the file can be prepared as a new line. */
export default function Departures({ data, onChange }: { data: Data; onChange: () => void }) {
  const t = useT();
  const fmt = useFormat();
  const [list, setList] = useState<LeftFile[]>();
  const [say, setSay] = useState('');
  const [open, setOpen] = useState<string>(); // the game whose answer is being picked
  const { games, files } = data;
  useEffect(() => {
    let alive = true;
    loadLeft(games, files).then((l) => alive && setList(l), () => alive && setList([]));
    return () => { alive = false; };
  }, [games, files]);
  if (!list?.length && !say) return null; // the status stays once its game has left the list
  const added = (l: LeftFile, r: Reply) => {
    setOpen(undefined);
    setSay(t('puzzles.rep.prepared', { answer: fenMove(l.yours!.fen, r.san), move: fenMove(l.before, l.san) }));
    onChange();
  };
  const failed = (m: string) => setSay(m === 'total' ? t('puzzles.rep.book.total') : m === 'size' ? t('puzzles.rep.addedFull') : t('puzzles.rep.book.failed', { error: m }));
  return (
    <section aria-labelledby="dep-h" className="mt-6 space-y-3">
      <SectionHead id="dep-h">{t('puzzles.rep.gamesH')}</SectionHead>
      <ul role="list" className="border-y-[1.5px] border-ink divide-y divide-rule-soft">
        {(list ?? []).slice(0, SHOWN).map((l) => {
          const move = (
            <Link className="link" href={`/games/${encodeURIComponent(l.gameId)}?ply=${l.ply}`}>
              <San>{fenMove(l.before, l.san)}</San>
            </Link>
          );
          return (
            <li key={l.gameId} data-testid="rep-dep">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
                <p className="min-w-0 break-words">
                  <span className="text-ink-soft">{t('puzzles.rep.vs', { opponent: l.opponent, date: fmt.day(l.date) })} </span>
                  {/* the move is a link inside the translated sentence, wherever the language puts it */}
                  {(l.who === 'you' ? t('puzzles.rep.youLeft', { move: MARK, file: l.file.map((s) => fenMove(l.before, s)).join(', ') }) : t('puzzles.rep.theyLeft', { move: MARK }))
                    .split(MARK).flatMap((part, i) => [...(i ? [<span key={i}>{move}</span>] : []), <Fragment key={`t${i}`}>{figurines(part)}</Fragment>])}
                </p>
                {/* opens the choice of your answer (Prepare) */}
                {l.who === 'them' && l.yours && (
                  <Button aria-expanded={open === l.gameId} onClick={() => setOpen(open === l.gameId ? undefined : l.gameId)}>{t('puzzles.rep.prepare')}</Button>
                )}
              </div>
              {open === l.gameId && <Prepare l={l} onAdded={(r) => added(l, r)} onError={failed} />}
            </li>
          );
        })}
      </ul>
      <p role="status" data-testid="rep-dep-status" className="min-h-6 text-sm">{figurines(say)}</p>
    </section>
  );
}
