'use client';

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Chess } from 'chess.js';
import { db } from '@/lib/db';
import { recordBlindfold } from '@/lib/blindfold/runs';
import { STAGES, stageNumber, type StageSlug } from '@/lib/blindfold/stages';
import type { BlindfoldRunRow } from '@/lib/types';
import { say, speechSupported } from '@/lib/speech/voice';
import SpeechToggles from '@/components/speech/SpeechToggles';
import { legend, pill } from '@/components/play/OpponentPicker';
import { useT } from '@/components/i18n/I18nProvider';
import { Button, ButtonLink, PageHeader } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { figurines } from '@/components/chess/San';
import type { T } from '@/lib/i18n/t';
import { saveResult } from '@/lib/saving';

export const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
// Wide screens: the board on the left across both rows, the rest on the right. DOM order is unchanged.
// --board-max (read by every board here) keeps the board, its page title and the bar on one screen.
export const SPLIT = 'board-side grid gap-4 [--board-max:max(17rem,min(480px,100svh_-_var(--board-above,17rem)))] xl:[--board-max:max(17rem,min(600px,100svh_-_var(--board-above,17rem)))] lg:grid-cols-[minmax(0,var(--board-max))_minmax(0,1fr)] side:grid-rows-[auto_1fr] lg:gap-x-10';
export const LEFT = 'side:col-start-1 side:row-span-2 side:row-start-1';
export const RIGHT = 'min-w-0 space-y-5 side:col-start-2';
export type Mode = 'hidden' | 'coords' | 'lastMove';
const noop = () => () => {};

/** A stage's title, its lead, and the way back to the path. In a run (no lead) it is the puzzle pages' low row. */
export function StageHeader({ slug, lead, skip }: { slug: StageSlug; lead?: string; skip?: () => void }) {
  const t = useT();
  const head = {
    title: t('blindfold.stageTitle', { n: stageNumber(slug), name: t(`blindfold.stage.${slug}.name`) }),
    actions: <>
      {skip && <Button variant="quiet" onClick={skip}>{t('blindfold.skip')}</Button>}
      <ButtonLink variant="quiet" href="/blindfold">{t('blindfold.backToPath')}</ButtonLink>
    </>,
  };
  return lead ? <PageHeader {...head} lead={lead} /> : <DrillHeader {...head} />;
}

/** "Read moves aloud" (saved, shared with /play) and "Use voice" (this page only), plus a polite announcer. */
export function useSpeech() {
  const [readAloud, setReadAloud] = useState(false);
  const [voice, setVoice] = useState(false);
  const [message, setMessage] = useState('');
  const canListen = useSyncExternalStore(noop, speechSupported, () => false);
  const readRef = useRef(readAloud);
  const readTouched = useRef(false); // the stored value must not overwrite a choice made before it loads
  useEffect(() => {
    readRef.current = readAloud;
  });
  useEffect(() => {
    let alive = true;
    db.settings.get('readAloud').then((r) => alive && !readTouched.current && setReadAloud(r?.value === true), () => {});
    return () => { alive = false; };
  }, []);

  function announce(text: string) {
    setMessage(text);
    if (readRef.current) say(text);
  }

  /** Aloud only, for text a screen reader already gets by focus. */
  const read = (text: string) => { if (readRef.current) say(text); };

  const toggles = (
    <SpeechToggles readAloud={readAloud} voice={voice} setVoice={setVoice} canListen={canListen} setReadAloud={(on) => {
      readTouched.current = true;
      setReadAloud(on);
      db.settings.put({ key: 'readAloud', value: on }).catch(() => {});
    }} />
  );
  const live = <p role="status" aria-live="polite" data-testid="blindfold-announce" className="sr-only">{message}</p>;
  return { announce, read, voice: voice && canListen, toggles, live };
}

export function ModePicker({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const t = useT();
  return (
    <fieldset>
      <legend className={legend}>{t('blindfold.display')}</legend>
      <div className="flex flex-wrap gap-2">
        {(['hidden', 'coords', 'lastMove'] as const).map((v) => (
          <label key={v} className={pill}>
            <input type="radio" name="display" checked={mode === v} onChange={() => onChange(v)} />
            {t(`blindfold.mode.${v}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The opponent's reply, the line the position in your head is carried on from, under your own last move. */
export function Reply({ name, mine, reply, wait }: { name: string; mine?: string; reply?: string; wait?: string }) {
  const t = useT();
  return (
    // the same height while the opponent thinks, so the move box under it stays put
    <div data-testid="blindfold-reply" className="min-h-[4.75rem]">
      <p className="min-h-[1.625rem] text-ink-soft">{mine && figurines(t('blindfold.yourLast', { move: mine }), true)}</p>
      {wait || !reply
        ? <p className="text-title text-ink-soft">{wait ?? t('blindfold.hiddenYourMove')}</p>
        : <p key="reply" className="text-section font-semibold sm:text-headline">{figurines(`${name}: ${reply}`, true)}</p>}
    </div>
  );
}

/** From and to squares of a SAN or UCI move played in `fen`. */
export function fromTo(fen: string, move: string): [string, string] {
  const m = new Chess(fen).move(move.length >= 4 && /^[a-h][1-8][a-h][1-8]/.test(move) ? { from: move.slice(0, 2), to: move.slice(2, 4), promotion: move[4] } : move);
  return [m.from, m.to];
}

export const passText = (t: T, score: number, of: number, need: number) =>
  score >= need ? t('blindfold.passed', { score, of }) : t('blindfold.notYet', { score, of, need });

/** Records a finished run; a failed write only loses the ladder stat, so it is logged, not shown. */
export const save = (r: Omit<BlindfoldRunRow, 'id' | 'at'>) =>
  saveResult(recordBlindfold({ ...r, at: Date.now() })).catch(() => {}); // <SaveFailed> says it

// a round's result: the verdict says the score. After a pass (`after`: the stage passed) the next stage leads,
// otherwise another try; then the way back to the path
export function End({ text, again, againLabel, after, children }: { text: string; again: () => void; againLabel?: string; after?: StageSlug; children?: ReactNode }) {
  const t = useT();
  const next = after && STAGES[stageNumber(after)];
  return (
    <ResultBlock className="max-w-[40rem]" verdict={text} verdictTestid="blindfold-result" actions={<>
      {next && <ButtonLink variant="primary" href={next.href}>{t('blindfold.nextStage', { name: t(`blindfold.stage.${next.slug}.name`) })}</ButtonLink>}
      <Button variant={next ? 'secondary' : 'primary'} onClick={again}>{againLabel ?? t(next ? 'blindfold.another' : 'blindfold.tryAgain')}</Button>
      <ButtonLink variant="quiet" href="/blindfold">{t('blindfold.backToPath')}</ButtonLink>
    </>}>{children}</ResultBlock>
  );
}
