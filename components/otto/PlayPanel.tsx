'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { Button } from '@/components/ui';
import { takeTaps } from '@/lib/earlySubmit';
import type { MsgKey } from '@/lib/i18n/t';
import { mates, moved, movesOf, piecesOf, reachOf, replyTo, type Piece, type Place } from '@/lib/otto/play';
import { WEEK } from '@/lib/otto/story';
import { playMove } from '@/lib/sound';
import { Cut, pieceKey, Squares, type CutProps } from './Cut';

const wait = (ms: number) => new Promise((r) => { setTimeout(r, ms); });
type Over = { right: boolean; text: string; small: string; heard?: string };

/** One panel of the comic: the picture is the board, one sentence says what to do. A wrong move is answered on the board and taken back. */
export default function PlayPanel({ place: [d, i], again, first, last, focus, ready, cap, onMiss, onNext }: {
  place: Place;
  again: boolean; // it comes back from an earlier day
  first: boolean; // the very first panel: how to move is said too
  last: boolean;
  focus: boolean; // it follows another panel: the keyboard goes on from its board
  ready: boolean; // the book is read: this is the panel to play
  cap?: string; // instead of the panel's own caption
  onMiss: () => void;
  onNext: () => void;
}) {
  const t = useT();
  const { sound, animation } = usePrefs();
  const p = WEEK[d][i], k = (s: string) => `otto.${d + 1}.${i + 1}.${s}` as MsgKey;
  const legal = useMemo(() => movesOf(p), [p]), reach = useMemo(() => reachOf(p), [p]);
  const [pieces, setPieces] = useState<Piece[]>(() => piecesOf(p));
  const [from, setFrom] = useState<string>();
  const [show, setShow] = useState<Partial<CutProps>>({});
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState<Over>();
  const [misses, setMisses] = useState(0);
  const [note, setNote] = useState<'notThere' | 'yours' | 'stuck'>(); // a tap that moves nothing is answered too (339)
  const run = useRef(0), root = useRef<HTMLDivElement>(null);
  const hero = p.best.slice(0, 2);
  useEffect(() => () => { run.current++; }, []);
  useEffect(() => { if (focus) root.current?.querySelector<HTMLElement>('.o-squares [tabindex="0"]')?.focus({ preventScroll: true }); }, [focus]);
  // the way on takes the focus the board had
  useEffect(() => { if (over) { const b = root.current?.querySelector<HTMLElement>('.o-acts button'); b?.focus({ preventScroll: true }); b?.scrollIntoView({ block: 'nearest' }); } }, [over]);

  async function go(uci: string) {
    const token = ++run.current, live = () => token === run.current, ms = (n: number) => wait(animation ? n : 0);
    const step = (all: Piece[], u: string, word: string) => {
      const hit = all.some((x) => !x.gone && x.sq === u.slice(2, 4)), next = moved(all, u);
      setPieces(next); setShow({ last: u, bang: hit && animation ? { sq: u.slice(2, 4), word } : undefined });
      if (sound) playMove(hit ? 'capture' : 'move');
      return next;
    };
    setFrom(undefined); setNote(undefined); setBusy(true);
    const now = step(pieces, uci, t('otto.chomp'));
    await ms(560);
    if (!live()) return;
    if (uci === p.best) {
      setShow({ last: uci, tone: 'sun', beams: p.beams, say: { sq: p.who, text: t(k('say')) }, fall: mates(p) });
      setBusy(false);
      return setOver({ right: true, text: t(k('learn')), small: '' });
    }
    setMisses((n) => n + 1);
    onMiss();
    if (!legal[uci.slice(0, 2)]?.includes(uci.slice(2))) {
      const king = now.some((x) => x.k === 'wK' && x.sq === uci.slice(2));
      setShow({ last: uci, tone: 'red' });
      setOver({ right: false, text: t(king ? 'otto.5.2.miss' : 'otto.exposed'), small: t('otto.retry') });
      return setBusy(false);
    }
    const r = replyTo(p, uci);
    if (r) {
      const otto = now.find((x) => x.id === 0)!.sq === r.to;
      step(now, r.from + r.to, t('otto.gulp'));
      await ms(560);
      if (!live()) return;
      setShow({ last: r.from + r.to, tone: 'red', say: { sq: r.to, text: t('otto.thanks') } });
      setOver({ right: false, text: t(otto ? 'otto.gone' : 'otto.lost'), small: '',
        heard: t('otto.took', { to: r.to, from: r.from, piece: t(pieceKey(now.find((x) => !x.gone && x.sq === r.from)!)) }) });
    } else {
      setShow({ last: uci, tone: 'red' });
      setOver({ right: false, text: t(k('miss')), small: t('otto.retry') });
    }
    setBusy(false);
  }
  function back() {
    run.current++;
    setPieces(piecesOf(p)); setShow({}); setOver(undefined); setFrom(undefined);
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.o-squares [tabindex="0"]')?.focus({ preventScroll: true }));
  }
  const pick = (s: string, held = from) => {
    if (held && reach[held].includes(s)) return void go(held + s);
    const on = pieces.find((x) => !x.gone && x.sq === s)?.k[0];
    if (reach[s]) { setFrom(s === held ? undefined : s); return setNote(undefined); }
    setFrom(held);
    setNote(on === 'w' ? 'stuck' : held ? 'notThere' : on ? 'yours' : undefined);
  };
  useEffect(() => {
    if (!ready) return;
    let held: string | undefined;
    const taps = takeTaps();
    if (!first || run.current) return;
    for (const s of taps) { if (held && reach[held].includes(s)) return void go(held + s); if (reach[s]) held = s; }
    if (held) setFrom(held);
  }, [ready]); // eslint-disable-line react-hooks/exhaustive-deps -- once
  const turn = !busy && !over;
  return (
    <div ref={root} className="contents">
      <div className="c-box o-panel" data-testid="otto-panel" data-state={over ? (over.right ? 'right' : 'wrong') : 'turn'}>
        <p className="o-cap">{cap ?? t(k('cap'))}{again && <span> {t('otto.again')}</span>}</p>
        <Cut at={p.at} pieces={pieces} lift={from} bob={turn && !from && ((d === 0 && i === 0) || misses > 1) ? hero : undefined} {...show}>
          {turn && <Squares at={p.at} pieces={pieces} from={from} to={from ? reach[from] : []} start={hero} reach={reach} onPick={pick} onDrag={(f, s) => pick(s, f)} />}
        </Cut>
      </div>
      <div className="o-words" role="status" data-testid="otto-ask">
        {over?.heard && <p className="sr-only">{over.heard}</p>}
        <p>{over ? over.text : t(k('ask'))}</p>
        {(over ? over.small : note || first) && <p className="o-small">{over ? over.small : t(note ? `otto.${note}` : 'otto.how')}</p>}
      </div>
      <div className="o-acts">
        {over && (over.right
          ? <Button variant="primary" onClick={onNext}>{t(last ? 'otto.last' : 'otto.next')}</Button>
          : <Button variant="secondary" onClick={back}>{t('comic.takeback')}</Button>)}
        {turn && misses > 1 && <Button variant="quiet" onClick={() => void go(p.best)}>{t('otto.showMe')}</Button>}
      </div>
    </div>
  );
}
