'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import Board, { type Promotion } from '@/components/Board';
import { San } from '@/components/chess/San';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { markOn } from '@/components/review/MoveSign';
import { Button } from '@/components/ui';
import { badEnding, newEnding, type Panel } from '@/lib/comic/story';
import type { Judged } from '@/lib/home/story';
import type { MsgKey } from '@/lib/i18n/t';
import { tryMove } from '@/lib/puzzles/line';
import { whyWrong } from '@/lib/puzzles/why';

/** `none`: not the move, and nothing sure to say about why. */
export type Verdict = Omit<Judged, 'q'> & { q: Judged['q'] | 'none' };
type Shown = { fen: string; last: [string, string] };
type Over = { q: Verdict['q'] | 'shown'; uci: string; san: string; why?: MsgKey; reply?: string; mate?: boolean; took: number };

type Props = {
  fen: string;
  uci: string; // the move the game went wrong with
  best: string;
  worry?: string; // the square it left alone
  judge: (uci: string) => Verdict | Promise<Verdict>;
  onEnd: (p: Panel | undefined) => void; // the strip's last panel, drawn again; undefined puts the old one back
  /** under the board once the better move is there */
  after: (o: { solved: boolean; took: number }) => ReactNode;
  /** beside "Show the answer" */
  also?: ReactNode;
  whose?: 'friend' | 'story'; // someone else's game, or a built-in one; without it, the visitor's own
};

/** The strip's last panel: the board, one plain line about the move, and the way on. Keyed by the position. */
export default function LastPanel({ fen, uci, best, worry, judge, onEnd, after, also, whose }: Props) {
  const t = useT();
  const { animation } = usePrefs();
  const start = new Chess(fen), side = start.turn(), played = tryMove(start, uci)!;
  const [shown, setShown] = useState<Shown>();
  const [over, setOver] = useState<Over>();
  const [busy, setBusy] = useState(false);
  const since = useRef(0), run = useRef(0);
  useEffect(() => { since.current = Date.now(); return () => { run.current++; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps -- a counter, not a node

  async function play(u: string, shownOnly = false) {
    const token = ++run.current, live = () => token === run.current;
    const c = new Chess(fen), m = tryMove(c, u);
    if (!m) return;
    const took = Date.now() - since.current;
    setShown({ fen: m.after, last: [m.from, m.to] });
    setBusy(true);
    const j: Verdict = shownOnly ? { q: 'good', line: [], ...(whose === 'story' && { why: (await judge(u)).why }) } : await judge(u);
    if (!live()) return;
    setBusy(false);
    if (j.q === 'good') {
      onEnd(newEnding(fen, u, worry));
      return setOver({ q: shownOnly ? 'shown' : 'good', uci: u, san: m.san, why: j.why, took });
    }
    const why = whyWrong(fen, u, j.line), first = j.line[0] ? tryMove(new Chess(m.after), j.line[0]) : undefined;
    const bad = badEnding(fen, u, j.line);
    // the replies up to the one that shows it, played out on the board
    const upTo = bad ? j.line.findIndex((_, i) => { const x = new Chess(m.after); return j.line.slice(0, i + 1).map((v) => tryMove(x, v)).at(-1)?.after === bad.fen; }) + 1 : 0;
    setOver({ q: j.q, uci: u, san: m.san, why: j.why ?? (why && ('piece' in why ? `puzzles.why.${why.k}.${why.piece}` : `puzzles.why.${why.k}`) as MsgKey), reply: j.q === 'half' ? undefined : first?.san, mate: bad?.bang === 'mate', took });
    for (const v of j.line.slice(0, upTo)) {
      await new Promise((r) => { setTimeout(r, animation ? 420 : 0); });
      if (!live()) return;
      const r = tryMove(c, v);
      if (r) setShown({ fen: r.after, last: [r.from, r.to] });
    }
    if (bad) onEnd(bad);
  }
  function back() {
    run.current++;
    setShown(undefined); setOver(undefined); setBusy(false);
    onEnd(undefined);
  }

  const good = over && (over.q === 'good' || over.q === 'shown');
  const same = over?.uci === uci;
  // your move in its colour, until the replies play on; the engine could not judge a 'none'
  const mark = over && over.q !== 'none' && shown?.last.join('') === over.uci.slice(0, 4) ? markOn(shown.last, good ? 'right' : over.q === 'half' ? '?!' : 'wrong') : undefined;
  const title = busy ? t('comic.looking') : !over ? t(`comic.you.${side}`)
    : t(over.q === 'shown' ? 'comic.shown' : over.q === 'good' ? 'comic.works' : same ? 'comic.same' : over.q === 'half' ? 'comic.playable' : over.q === 'lost' ? 'comic.loses' : 'comic.other', { move: over.san });
  const text = busy ? '' : !over ? t(whose === 'story' ? `comic.try.story.${side}` : whose ? 'comic.try.friend' : 'comic.try', { move: played.san })
    : good ? t(over.why ?? 'comic.works.best') : over.q === 'half' ? t('comic.playable.text')
      : same && over.why?.startsWith('comic.story') ? t(over.why)
        : [over.reply && t(`comic.answer.${side === 'w' ? 'b' : 'w'}`, { move: over.reply }), over.mate ? t('comic.answer.mate') : over.why && t(over.why), over.q === 'none' && t('comic.other.text')].filter(Boolean).join(' ');
  return (
    <div className="c-box c-play" data-testid="comic-last">
      <h2 className="c-ask">{t(!over || busy ? 'comic.ask' : good ? 'comic.ask.right' : over.q === 'half' || over.q === 'none' ? 'comic.ask.half' : 'comic.ask.wrong')}</h2>
      <div className="c-board">
        <Board fen={shown?.fen ?? fen} lastMove={shown?.last} mark={mark} orientation={side === 'w' ? 'white' : 'black'} interactive={!shown} announce={false}
          onMove={(from: string, to: string, promotion?: Promotion) => void play(from + to + (promotion ?? ''))} />
      </div>
      <div className="c-status">
        <div role="status" data-testid="comic-says"><b><San>{title}</San></b>{text && <span className="block"><San>{text}</San></span>}</div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {good ? after({ solved: over.q === 'good', took: over.took })
            : over && !busy ? <Button variant="primary" onClick={back}>{t('comic.takeback')}</Button>
              : !busy && <><Button variant="quiet" onClick={() => void play(best, true)}>{t('comic.show')}</Button>{also}</>}
        </div>
      </div>
    </div>
  );
}
