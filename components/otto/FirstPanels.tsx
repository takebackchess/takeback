'use client';

import { Chess } from 'chess.js';
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import Board from '@/components/Board'; // not loaded late: a connection lost before the game would leave it without its board (397)
import { San } from '@/components/chess/San';
import { useT } from '@/components/i18n/I18nProvider';
import MoveInput from '@/components/play/MoveInput';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { markOn } from '@/components/review/MoveSign';
import { Button } from '@/components/ui';
import { Position, uci as uciOf } from '@/lib/bot/board';
import { chooseMove } from '@/lib/bot/levels';
import { search } from '@/lib/bot/search';
import type { MsgKey } from '@/lib/i18n/t';
import { EXAMPLE, findMistake, gameOver, graded, OWN_MOVES, replay, type Own } from '@/lib/otto/first';
import { tryMove } from '@/lib/puzzles/line';
import { analyseFen, disposeRefuteEngine, everyMove } from '@/lib/puzzles/refute';
import { whyWrong } from '@/lib/puzzles/why';

const ends = (u: string): [string, string] => [u.slice(0, 2), u.slice(2, 4)];

/** Into view, and the whole board with it, with its caption where there is room: the board wins where not all of it fits (398, 399). */
function bring(el: HTMLElement) {
  el.scrollIntoView({ block: 'nearest' });
  const panel = el.closest('.o-frame')?.querySelector('.o-panel'), board = panel?.querySelector('.board-frame');
  if (!panel || !board) return;
  const top = (e: Element) => e.getBoundingClientRect().top, bottom = (e: Element) => e.getBoundingClientRect().bottom, bar = Math.max(0, document.querySelector('.site-nav')?.getBoundingClientRect().bottom ?? 0);
  const room = window.innerHeight - Math.max(bottom(el), bottom(board)); // beside each other on a phone held sideways
  window.scrollBy(0, -Math.max(bar - top(board), Math.min(Math.max(0, bar - top(panel)), room)));
}
/** The board takes no keys: every move can be typed as well, out of the way of those who tap. */
function Typed({ fen, onMove }: { fen: string; onMove: (uci: string) => void }) {
  const t = useT();
  const box = useRef<HTMLDetailsElement>(null);
  const see = () => { if (box.current?.open) bring(box.current); };
  useEffect(see, [fen]); // the words above it may be longer now
  return (
    <details ref={box} className="o-type" onToggle={see}>
      <summary>{t('otto.type')}</summary>
      <MoveInput fen={fen} onMove={(san) => { const m = tryMove(new Chess(fen), san); if (m) onMove(m.from + m.to + (m.promotion ?? '')); }} />
    </details>
  );
}
/** The button before is gone: the keyboard goes on from this panel. */
function useWayOn(root: RefObject<HTMLDivElement | null>, on: unknown, what: string) {
  useEffect(() => { if (on) { const b = root.current?.querySelector<HTMLElement>(what); b?.focus({ preventScroll: true }); if (what === 'summary' && b) bring(b); else b?.scrollIntoView({ block: 'nearest' }); } }, [on]); // eslint-disable-line react-hooks/exhaustive-deps -- when it turns
}

const ENGINE_MS = 2500; // offline, or on a slow phone, the page's own search has the last word

/** Eight moves of a real game against Sprout. Every move is stored, so a reload goes on from here. */
export function GamePanel({ moves, ready, focus, onMoves, onOver }: {
  moves: string[]; ready: boolean; focus: boolean; onMoves: (moves: string[]) => void; onOver: (own: Own) => void;
}) {
  const t = useT(), { animation } = usePrefs();
  const root = useRef<HTMLDivElement>(null), found = useRef<Promise<Own | undefined>>(undefined), out = useRef({ onMoves, onOver });
  const [looking, setLooking] = useState(false);
  const c = useMemo(() => replay(moves) ?? new Chess(), [moves]), fen = c.fen();
  const over = gameOver(moves), mine = ready && !over && !looking && c.turn() === 'w', last = moves[moves.length - 1];
  useEffect(() => { out.current = { onMoves, onOver }; });
  useEffect(() => {
    if (!ready || over || looking || c.turn() === 'w') return;
    const id = setTimeout(() => { const u = chooseMove(fen, 1, Math.random); if (u) out.current.onMoves([...moves, u]); }, animation ? 700 : 0);
    return () => clearTimeout(id);
  }, [ready, over, looking, c, fen, moves, animation]);
  const begun = moves.length > 0;
  useEffect(() => { if (begun) { void analyseFen(new Chess().fen(), 1); return disposeRefuteEngine; } }, [begun]); // started now, the engine is ready at the end
  const look = () => (found.current ??= findMistake(moves).then(async (own) => own && graded(own,
    await Promise.race([everyMove(own.fen), new Promise<undefined>((r) => { setTimeout(r, ENGINE_MS); })]))).catch(() => undefined));
  useEffect(() => { if (over) void look(); }, [over]); // eslint-disable-line react-hooks/exhaustive-deps -- while the last line is read
  useWayOn(root, over, '.o-acts button');
  useWayOn(root, focus && ready && !moves.length, 'summary');
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  async function on() {
    setLooking(true);
    const own = await look();
    if (live.current) out.current.onOver(own ?? EXAMPLE);
  }
  return (
    <div ref={root} className="contents">
      <div className="c-box o-panel" data-testid="otto-panel" data-state={over ? 'right' : mine ? 'turn' : 'wait'}>
        <p className="o-cap">{t('otto.game.cap')}</p>
        <Board fen={fen} lastMove={last ? ends(last) : undefined} interactive={mine} onMove={(f, to, p) => onMoves([...moves, f + to + (p ?? '')])} />
      </div>
      <div className="o-words" data-testid="otto-ask">
        <p role="status">{t(looking ? 'otto.game.look' : !over ? 'otto.game.ask' : c.isCheckmate() ? (c.turn() === 'b' ? 'otto.game.won' : 'otto.game.lost') : c.isGameOver() ? 'otto.game.draw' : 'otto.game.done')}</p>
        {!looking && <p className="o-small">{over ? t('otto.game.next') : <><b className="num">{t('otto.game.move', { n: Math.min(OWN_MOVES, Math.floor(moves.length / 2) + 1), total: OWN_MOVES })}</b> {t('otto.game.stopText')}</>}</p>}
        {!over && !looking && <Typed fen={fen} onMove={(u) => { if (mine) onMoves([...moves, u]); }} />}
      </div>
      <div className="o-acts">
        <Button variant={over ? 'primary' : 'secondary'} disabled={looking || !ready} onClick={() => void on()}>{t(over ? 'otto.next' : 'otto.game.stop')}</Button>
      </div>
    </div>
  );
}

/** A mistake out of the reader's own game, or out of another one: seen first, then taken back and played better. */
export function OwnPanel({ own, again, last, focus, onMiss, onNext }: {
  own: Own; again: boolean; last: boolean; focus: boolean; onMiss: () => void; onNext: () => void;
}) {
  const t = useT();
  const root = useRef<HTMLDivElement>(null);
  const [bad, setBad] = useState<{ uci: string; line: string[] } | undefined>({ uci: own.played, line: own.line }); // on the board, with Black's answer
  const [right, setRight] = useState<{ uci: string; shown: boolean }>();
  const [misses, setMisses] = useState(0);
  const played = right?.uci ?? bad?.uci;
  const { after, san, answer, why } = useMemo(() => {
    const g = new Chess(own.fen), m = played ? tryMove(g, played) : null, after = g.fen();
    const reply = bad?.line[0] ? tryMove(g, bad.line[0]) : null;
    return { after, san: m?.san ?? '', answer: reply?.san, why: bad && whyWrong(own.fen, bad.uci, bad.line) };
  }, [own.fen, played, bad]);
  const turn = !bad && !right, seen = !!bad && !misses;
  useWayOn(root, right ?? (focus || misses ? bad : undefined), '.o-acts button');
  useWayOn(root, turn, 'summary');
  function go(u: string) {
    if (own.good.includes(u)) return setRight({ uci: u, shown: false });
    const g = new Chess(own.fen);
    if (!tryMove(g, u)) return;
    setBad({ uci: u, line: g.isGameOver() ? [] : search(Position.fromFen(g.fen()), { depth: 3, top: 1, maxMs: 400 }).pv.map(uciOf) });
    setMisses((n) => n + 1);
    onMiss();
  }
  const reason = why ? t(`puzzles.why.${why.k}${'piece' in why ? `.${why.piece}` : ''}` as MsgKey) : t('comic.other.text');
  return (
    <div ref={root} className="contents">
      <div className="c-box o-panel" data-testid="otto-panel" data-state={right ? 'right' : bad ? 'wrong' : 'turn'}>
        <p className="o-cap">{t(own.example ? 'otto.own.capEx' : 'otto.own.cap')}{again && <span> {t('otto.again')}</span>}</p>
        <Board fen={played ? after : own.fen} lastMove={played ? ends(played) : undefined} interactive={turn}
          mark={played ? markOn(ends(played), right ? 'right' : 'wrong') : undefined}
          arrows={bad?.line[0] ? [{ from: bad.line[0].slice(0, 2), to: bad.line[0].slice(2, 4) }] : undefined} onMove={(f, to, p) => go(f + to + (p ?? ''))} />
      </div>
      <div className="o-words" data-testid="otto-ask">
        <div role="status">
          {turn && <p>{t('otto.own.ask')}</p>}
          {right && <p><San>{t(right.shown ? 'comic.shown' : 'comic.works', { move: san })}</San></p>}
          {bad && <p><San>{t(seen ? (own.example ? 'otto.own.example' : 'otto.own.mine') : 'comic.other', { move: san })}</San></p>}
          {bad && <p className="o-small"><San>{`${answer ? `${t('comic.answer.b', { move: answer })} ` : ''}${reason}`}</San></p>}
          {(seen || right) && <p className="o-small">{t(right ? 'otto.own.right' : own.example ? 'otto.own.backEx' : 'otto.own.back')}</p>}
        </div>
        {turn && <Typed fen={own.fen} onMove={go} />}
      </div>
      <div className="o-acts">
        {right && <Button variant="primary" onClick={onNext}>{t(last ? 'otto.last' : 'otto.next')}</Button>}
        {bad && <Button variant={seen ? 'primary' : 'secondary'} onClick={() => setBad(undefined)}>{t('comic.takeback')}</Button>}
        {turn && misses > 1 && <Button variant="quiet" onClick={() => setRight({ uci: own.good[0], shown: true })}>{t('otto.showMe')}</Button>}
      </div>
    </div>
  );
}
