'use client';

import { useRef, useState } from 'react';
import Board from '@/components/Board';
import { figurines } from '@/components/chess/San';
import { useT } from '@/components/i18n/I18nProvider';
import MoveInput from '@/components/play/MoveInput';
import SoloBar from '@/components/puzzle/SoloBar';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { markOn } from '@/components/review/MoveSign';
import { Button, ButtonLink } from '@/components/ui';
import { after, BASICS, judgeBasics, type BasicsText } from '@/lib/openings/guides';
import { toSan } from '@/lib/play/game';
import { Split, useFlash } from './parts';

/** How to play any opening: five ideas, each with its position and one move to make. */
export default function BasicsView({ text }: { text: BasicsText }) {
  const t = useT();
  const [k, setK] = useState(0);
  const [played, setPlayed] = useState('');
  const [wrong, setWrong] = useState<'loses' | 'other'>();
  const [flash, setFlash] = useFlash();
  const heading = useRef<HTMLHeadingElement>(null);
  const over = k === BASICS.length;
  const b = BASICS[Math.min(k, BASICS.length - 1)], words = text.steps[b.id];
  const start = after(b.line);
  const view = flash ?? (played ? after([...b.line, played]) : over ? after([...b.line, b.accept[0]]) : start);
  const answer = (san: string | null) => {
    if (!san || played || flash) return;
    const how = judgeBasics(b, san);
    if (how === 'right') { setWrong(undefined); setPlayed(san); return; }
    setWrong(how);
    setFlash(after([...b.line, san]));
  };
  const next = () => { setK(k + 1); setPlayed(''); heading.current?.focus(); };
  return (
    <>{!over && <SoloBar />}
    <Split label={text.name} head={<h1 className="solo-off font-display text-section font-bold text-balance">{text.name}</h1>} board={(
      <Board fen={view.fen} lastMove={view.lastMove} mark={markOn(view.lastMove, flash ? 'wrong' : played ? 'right' : undefined)} arrows={played || flash || over ? [] : b.marks} interactive={!played && !flash && !over} announce={false}
        onMove={(from, to, promo) => answer(toSan(start.fen, from + to + (promo ?? '')))} />
    )}>
      {over ? (
        <ResultBlock testid="basics-done" verdict={t('openings.basics.done')} actions={(
          <>
            <ButtonLink variant="primary" href="/openings">{t('openings.basics.choose')}</ButtonLink>
            <Button variant="quiet" onClick={() => setK(0)}>{t('openings.try.again')}</Button>
          </>
        )}><p className="max-w-[40rem]">{t('openings.basics.doneText')}</p></ResultBlock>
      ) : (
        <>
          <div className="max-w-[40rem] space-y-1 border-t-[1.5px] border-ink pt-3">
            <p className="solo-off text-ink-soft tabular-nums">{t('openings.basics.step', { n: k + 1, total: BASICS.length })}</p>
            <h2 ref={heading} tabIndex={-1} className="text-title font-bold outline-none">{words.title}</h2>
            <p>{figurines(words.text)}</p>
          </div>
          {!played && <p data-testid="basics-ask" className="max-w-[40rem] text-title font-bold">{words.ask}</p>}
          <p role="status" className="max-w-[40rem]">{played ? words.good : wrong === 'loses' ? t('openings.basics.loses') : wrong ? `${t('openings.basics.wrong')} ${words.hint}` : ''}</p>
          {played
            ? <Button variant="primary" onClick={next}>{t(k === BASICS.length - 1 ? 'openings.basics.finish' : 'openings.basics.next')}</Button>
            : <MoveInput fen={start.fen} onMove={answer} disabled={!!flash} />}
        </>
      )}
    </Split></>
  );
}
