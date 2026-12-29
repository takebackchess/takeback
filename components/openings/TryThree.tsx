'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Board from '@/components/Board';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import MoveInput from '@/components/play/MoveInput';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { Button, ButtonLink } from '@/components/ui';
import { botName, displayName } from '@/lib/names';
import { hint, made, taste, TASTE, tasted } from '@/lib/openings/find';
import { after, guide, loadGuide, type GuideId, type GuideText } from '@/lib/openings/guides';
import { addPicks, TRIO } from '@/lib/openings/picks';
import { toSan, turn, type Side } from '@/lib/play/game';
import { onLine, stateOf, type OpeningGame } from '@/lib/play/openingGame';
import { createOpponent, type Opponent } from '@/lib/play/opponents';
import { saveResult } from '@/lib/saving';
import { PlanList } from './GuideView';
import { Split } from './parts';

export type Words = Record<GuideId, { name: string; suits: string }>;
const BOOK_MS = 600; // a main-line reply comes at once: wait, so the move is seen

/** Three openings of one colour, a few moves of each, then the one to start with. `few`: no games here to read a taste from. */
export default function TryThree({ side, words, few }: { side: Side; words: Words; few: boolean }) {
  const t = useT();
  const trio = TRIO[side];
  const [i, setI] = useState(0);
  const [liked, setLiked] = useState<GuideId[]>([]);
  const [pick, setPick] = useState<GuideId>();
  const choose = (id: GuideId) => { setPick(id); saveResult(addPicks({ [side]: id })).catch(() => {}); };
  const say = (yes: boolean) => {
    const all = yes ? [...liked, trio[i]] : liked;
    setLiked(all);
    setI(i + 1);
    if (i + 1 === trio.length && all.length === 1) choose(all[0]);
  };
  const again = () => { setI(0); setLiked([]); setPick(undefined); };
  const title = <h1 className="font-display text-section font-bold text-balance">{t('openings.find.title')}</h1>;
  if (i < trio.length) return <Taste key={trio[i]} id={trio[i]} n={i + 1} total={trio.length} name={words[trio[i]].name} title={title} onSay={say} />;

  const shown = pick ?? liked[0] ?? trio[0], pos = after(guide(shown)!.line);
  const other = side === 'w' ? 'b' : 'w';
  const more = <ButtonLink variant="quiet" href={`/openings/find?try=${other}`}>{t(`openings.find.now.${other}`)}</ButtonLink>;
  return (
    <Split label={t('openings.find.title')} head={title}
      board={<Board fen={pos.fen} lastMove={pos.lastMove} orientation={side === 'w' ? 'white' : 'black'} interactive={false} announce={false} />}>
      {pick ? (
        <ResultBlock key="pick" testid="find-pick" verdict={t(`openings.find.yours.${side}`, { name: words[pick].name })} actions={(
          <>
            <ButtonLink variant="primary" href={`/openings/${pick}`}>{t('openings.find.learn')}</ButtonLink>
            <ButtonLink variant="secondary" href={`/openings/play?opening=${pick}`}>{t('openings.playBot')}</ButtonLink>
            {more}
          </>
        )}>
          <p className="max-w-[40rem]">{t('openings.find.why')} {words[pick].suits}</p>
          {few && <p className="mt-2 max-w-[40rem] text-ink-soft">{t('openings.find.bring')}</p>}
        </ResultBlock>
      ) : liked.length ? (
        <ResultBlock key="which" testid="find-which" verdict={t('openings.find.which')} actions={liked.map((id) => <Button key={id} onClick={() => choose(id)}>{words[id].name}</Button>)}>
          <ul className="max-w-[40rem]">{liked.map((id) => <li key={id} className="border-b border-rule-soft py-2"><b>{words[id].name}</b>: {words[id].suits}</li>)}</ul>
        </ResultBlock>
      ) : (
        <ResultBlock key="none" testid="find-none" verdict={t('openings.find.none')} actions={(
          <>
            <ButtonLink variant="primary" href="/openings#guides-h">{t('openings.all')}</ButtonLink>
            <Button variant="quiet" onClick={again}>{t('openings.try.again')}</Button>
            {more}
          </>
        )}><p className="max-w-[40rem]">{t('openings.find.noneText')}</p></ResultBlock>
      )}
    </Split>
  );
}

/** A few moves from an opening against the easiest bot. Any legal move will do; the guide's is said and drawn while the game follows it. */
function Taste({ id, n, total, name, title, onSay }: { id: GuideId; n: number; total: number; name: string; title: React.ReactNode; onSay: (yes: boolean) => void }) {
  const t = useT(), locale = useLocale();
  const [game, setGame] = useState<OpeningGame>(() => taste(id));
  const [text, setText] = useState<GuideText>();
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const bot = useRef<Opponent | null>(null);
  const top = useRef<HTMLParagraphElement>(null), ask = useRef<HTMLHeadingElement>(null);
  useEffect(() => () => { bot.current?.dispose(); bot.current = null; }, []);
  useEffect(() => {
    let live = true;
    loadGuide(locale, id).then((x) => live && setText(x), () => {}); // offline: the board goes on without the words
    return () => { live = false; };
  }, [id, locale]);
  const state = useMemo(() => stateOf(game), [game]);
  const done = tasted(game), yours = !done && turn(state) === game.you;
  const { next, left } = onLine(game), show = yours ? hint(game) : undefined;
  // the buttons that led here are gone: the keyboard goes on from the new opening's name, then from the question
  useEffect(() => { if (n > 1) { scrollTo(0, 0); top.current?.focus({ preventScroll: true }); } }, [n]);
  useEffect(() => { if (done) ask.current?.focus({ preventScroll: true }); }, [done]);
  useEffect(() => {
    if (done || yours) return;
    let live = true;
    const reply = async () => {
      if (next && left === undefined) { await new Promise((r) => setTimeout(r, BOOK_MS)); return next; }
      const uci = await (bot.current ??= createOpponent(game.spec, t)).move(state.fen), san = uci && toSan(state.fen, uci);
      if (!san) throw new Error(`bad bot move: ${uci}`);
      return san;
    };
    reply().then((san) => { if (live) setGame({ ...game, moves: [...game.moves, san] }); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [game, state, done, yours, next, left, t, tries]);
  const play = (san: string | null) => { if (san && yours) setGame({ ...game, moves: [...game.moves, san] }); };
  const pos = after(game.moves), to = show && after([...game.moves, show]).lastMove;
  return (
    <Split label={name} head={(
      <>
        {title}
        <p ref={top} tabIndex={-1} data-testid="find-which-one" className="mt-1 text-title font-bold outline-none">{t('openings.find.count', { n, total, name })}</p>
      </>
    )} board={(
      <Board fen={state.fen} lastMove={pos.lastMove} orientation={game.you === 'w' ? 'white' : 'black'} interactive={yours} announce={false}
        arrows={to ? [{ from: to[0], to: to[1] }] : []} onMove={(from, dest, promo) => play(toSan(state.fen, from + dest + (promo ?? '')))} />
    )}>
      {done ? (
        <div className="max-w-[40rem] space-y-4">
          <h2 ref={ask} tabIndex={-1} className="text-title font-bold outline-none">{t('openings.find.ask')}</h2>
          <div className="flex flex-wrap gap-3">
            <Button data-testid="find-yes" onClick={() => onSay(true)}>{t('openings.find.yes')}</Button>
            <Button data-testid="find-no" onClick={() => onSay(false)}>{t('openings.find.no')}</Button>
          </div>
          {text && <div><h3 className="font-bold">{t('openings.find.plan')}</h3><PlanList items={text.plans[game.you]} /></div>}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="max-w-[40rem]">{t('openings.find.rule', { total: TASTE })}</p>
          {/* the idea stays up while the bot answers, so the column does not jump */}
          <p aria-live="polite" data-testid="find-idea" className="min-h-14 max-w-[40rem] text-title font-bold">
            {left !== undefined ? t('openings.find.own') : text?.moves[yours ? game.moves.length : game.moves.length - 1]?.[0]}
          </p>
          <MoveInput fen={state.fen} onMove={play} disabled={!yours} />
          <p className="min-h-6 text-ink-soft">{yours ? t('openings.find.move', { n: made(game) + 1, total: TASTE }) : !failed && t('play.thinking', { name: displayName(botName(1), t) })}</p>
          {failed && (
            <div role="alert" className="space-y-2">
              <p className="font-bold text-danger">{t(navigator.onLine ? 'play.botFailed' : 'play.botOffline')}</p>
              <Button onClick={() => { setFailed(false); setTries((x) => x + 1); }}>{t('play.tryAgain')}</Button>
            </div>
          )}
          <Button variant="quiet" onClick={() => onSay(false)}>{t('openings.find.skip')}</Button>
        </div>
      )}
    </Split>
  );
}
