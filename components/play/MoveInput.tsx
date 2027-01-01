'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { asQueen, toSan } from '@/lib/play/game';
import { sanFromLocal } from '@/lib/play/notation';
import { parseSpoken } from '@/lib/speech/moves';
import { listen, speechSupported } from '@/lib/speech/voice';
import { buttonClass } from '@/components/ui';
import { typeMoves, useSolo, useTypeMoves } from '@/lib/solo';
import { useLocale, useT } from '@/components/i18n/I18nProvider';

type Props = { fen: string; onMove: (san: string) => void; disabled?: boolean; voice?: boolean; label?: string /* default: "Your move" */;
  note?: string; // shown in the status line while it is empty: a move refused on the board
  tap?: boolean; // on a cleared page, say how to move on the board; off where the page says it itself
  children?: ReactNode; // more buttons in the row
};


/** Typed SAN/UCI (Enter submits), an optional voice button, and a polite status line. */
export default function MoveInput({ fen, onMove, disabled = false, voice = false, label, note, tap = true, children }: Props) {
  const tr = useT();
  const locale = useLocale();
  const [text, setText] = useState('');
  const [status, setStatus] = useState('');
  const [listening, setListening] = useState(false);
  const [seen, setSeen] = useState(fen);
  if (seen !== fen) { // the move was made another way (on the board): what was typed belongs to the old position
    setSeen(fen);
    setText('');
    setStatus('');
  }
  const typeBox = useTypeMoves(), solo = useSolo(), input = useRef<HTMLInputElement>(null);
  const latest = useRef({ fen, onMove, disabled });
  const stopRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    latest.current = { fen, onMove, disabled };
  });
  useEffect(() => () => stopRef.current?.(), []);
  useEffect(() => {
    if (!voice) stopRef.current?.();
  }, [voice]);

  function submit() {
    const t = text.trim();
    if (!t) return setStatus(''); // an empty Enter is not a move: no old error comes back
    if (disabled) return;
    const typed = sanFromLocal(t, locale), san = toSan(fen, typed); // Sf3 on /de, Cf3 on /es
    if (!san) {
      const queen = asQueen(fen, typed);
      return setStatus(queen ? tr('play.whichPiece', { move: queen }) : tr('play.notLegal', { move: t }));
    }
    setText('');
    setStatus('');
    onMove(san);
  }

  function speak() {
    stopRef.current?.();
    let live = true; // results after stop or unmount are dropped
    const end = () => {
      live = false;
      setListening(false);
    };
    setStatus(tr('play.listening'));
    setListening(true);
    const stop = listen(
      (said) => {
        if (!live) return;
        end();
        const { fen: f, onMove: move, disabled: off } = latest.current;
        if (off) return setStatus('');
        const r = parseSpoken(said, f);
        if (r.ok) {
          setStatus('');
          move(r.san);
        } else if (r.reason === 'ambiguous' && r.options) setStatus(tr('play.whichOne', { options: r.options.join(tr('play.or')) }));
        else setStatus(tr('play.didntCatch', { said }));
      },
      (err) => {
        if (!live) return;
        end();
        setStatus(err === 'no-speech' ? tr('play.didntHear') : tr('play.voiceFailed', { error: err }));
      },
      () => {
        if (!live) return; // ended with no result and no error
        end();
        setStatus(tr('play.didntHear'));
      },
    );
    stopRef.current = () => {
      if (live) end();
      stop();
    };
  }

  const line = <p role="status" aria-live="polite" className="min-h-[1.55em]">{status || note}</p>;
  // on a cleared page the board is the way to answer; the box is one press away, as in PuzzleBoard
  if (solo && !typeBox)
    return (
      <div className="space-y-2">
        {tap && <p>{tr('puzzles.board.tap')}</p>}
        <button type="button" data-testid="type-instead" className="min-h-11 cursor-pointer font-bold underline underline-offset-4 hover:text-accent"
          onClick={() => { flushSync(typeMoves); input.current?.focus(); }}>{tr('puzzles.board.typeInstead')}</button>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
        {line}
      </div>
    );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 font-bold">
          <span>{label ?? tr('play.yourMove')}</span>
          <input
            ref={input}
            value={text}
            readOnly={disabled} // not `disabled`: a disabled input drops focus while the bot thinks
            aria-disabled={disabled}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} // the same press must not reach a button that takes the focus
            placeholder={tr('play.movePlaceholder')}
            autoComplete="off"
            spellCheck={false}
            className={`min-h-11 w-40 rounded-sm border border-ink-soft bg-surface px-3 py-2 font-normal text-ink placeholder:text-ink-soft aria-disabled:opacity-50 ${children ? "max-sm:w-[9.25rem] max-sm:px-2" : ""}`}
          />
        </label>
        <button type="button" className={buttonClass('primary')} disabled={disabled} onClick={submit}>{tr('play.playMove')}</button>
        {voice && speechSupported() && (
          <button type="button" className={buttonClass()} disabled={disabled && !listening} aria-pressed={listening}
            onClick={() => (listening ? stopRef.current?.() : speak())}>
            {tr(listening ? 'play.stopListening' : 'play.speakMove')}
          </button>
        )}
        {children}
      </div>
      {line}
    </div>
  );
}
