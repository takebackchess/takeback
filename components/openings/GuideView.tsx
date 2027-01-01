'use client';

import { useEffect, useState } from 'react';
import Board from '@/components/Board';
import { San, figurines } from '@/components/chess/San';
import { useT } from '@/components/i18n/I18nProvider';
import Link from '@/components/LocaleLink';
import MoveInput from '@/components/play/MoveInput';
import ResultBlock from '@/components/puzzle/ResultBlock';
import { markOn } from '@/components/review/MoveSign';
import ResetOnHide from '@/components/ResetOnHide';
import { Button, ButtonLink } from '@/components/ui';
import { TabPanel, Tabs } from '@/components/ui/Tabs';
import { after, guide as guideById, numbered, type Guide, type GuideId, type GuideText } from '@/lib/openings/guides';
import { toSan } from '@/lib/play/game';
import { LineMoves, Split, useFlash, useOwnGames } from './parts';

const TABS = ['moves', 'plans', 'traps', 'try'] as const;
type Tab = (typeof TABS)[number];
type Part = { g: Guide; text: GuideText; head: React.ReactNode; go: (tab: Tab) => void };

/** One opening's guide: the main line move by move, the plans, the mistakes, then the line from memory. One board for all. */
export default function GuideView({ id, text }: { id: GuideId; text: GuideText }) {
  const t = useT();
  const g = guideById(id)!;
  const [tab, setTab] = useState<Tab>('moves');
  const games = useOwnGames()[id];
  // the button that leads on goes away with its part: focus moves to the part it opened
  const go = (next: Tab) => { setTab(next); document.getElementById(`guide-${next}`)?.focus(); };
  const head = (
    <div className="space-y-2">
      <h1 className="font-display text-section font-bold text-balance">{text.name}</h1>
      <Tabs id="guide" label={t('openings.tabs')} value={tab} onChange={setTab} tabs={TABS.map((x) => ({ value: x, label: t(`openings.tab.${x}`) }))} />
    </div>
  );
  const part = { g, text, head, go };
  return (
    <>
      <TabPanel id="guide" value={tab}>
        {tab === 'moves' ? <Moves {...part} /> : tab === 'plans' ? <Plans {...part} /> : tab === 'traps' ? <Traps {...part} />
          : <ResetOnHide><TryLine {...part} /></ResetOnHide>}
      </TabPanel>
      <div className="mt-10 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-rule pt-3">
        <Link href="/openings" className="link min-h-11 content-center">{t('openings.all')}</Link>
        <Link href={`/openings/play?opening=${id}`} className="link min-h-11 content-center">{t('openings.playBot')}</Link>
        {games?.map((x) => (
          <Link key={x.name} href={`/games?opening=${encodeURIComponent(x.name)}`} data-testid="guide-games" className="link min-h-11 content-center">
            {games.length > 1 && `${x.name}: `}{t('openings.yours', { count: x.count })}
          </Link>
        ))}
      </div>
    </>
  );
}

const side = (g: Guide) => (g.side === 'w' ? 'white' : 'black');

function Moves({ g, text, head, go }: Part) {
  const t = useT();
  const [at, setAt] = useState(0);
  const pos = after(g.line, at);
  const end = at === g.line.length;
  return (
    <Split label={t('openings.tab.moves')} head={head}
      board={<Board fen={pos.fen} lastMove={pos.lastMove} arrows={at ? g.marks[at - 1] : []} orientation={side(g)} interactive={false} announce={false} />}>
      <div className="flex flex-wrap gap-3">
        <Button aria-disabled={!at} onClick={() => at && setAt(at - 1)}>{t('review.prev')}</Button>
        <Button variant="primary" data-testid="guide-next" onClick={() => (end ? go('plans') : setAt(at + 1))}>{t(end ? 'openings.toPlans' : 'review.nextMove')}</Button>
      </div>
      {/* a fixed height for the words, so the line under them holds still from move to move */}
      <div aria-live="polite" data-testid="guide-move" className="max-w-[40rem] space-y-1 sm:min-h-44">
        {at ? (
          <>
            <p className="font-num text-[2.25rem] leading-10 font-bold"><San>{numbered(g.line, at - 1)}</San></p>
            <p className="text-title font-bold">{text.moves[at - 1][0]}</p>
            <p>{figurines(text.moves[at - 1][1])}</p>
          </>
        ) : (
          <>
            <p className="text-title font-bold">{text.suits}</p>
            <p>{t('openings.first')}</p>
          </>
        )}
      </div>
      <LineMoves label={t('play.movesLabel')} line={g.line} at={at} go={setAt} />
    </Split>
  );
}

/** A list of plain sentences on an ink rule. */
export function PlanList({ items }: { items: string[] }) {
  return (
    <ul className="mt-1 border-t-[1.5px] border-ink">
      {items.map((x) => <li key={x} className="border-b border-rule-soft py-2">{x}</li>)}
    </ul>
  );
}

function Plans({ g, text, head, go }: Part) {
  const t = useT();
  const pos = after(g.line);
  return (
    <Split label={t('openings.tab.plans')} head={head} board={<Board fen={pos.fen} lastMove={pos.lastMove} orientation={side(g)} interactive={false} announce={false} />}>
      {(g.side === 'w' ? ['w', 'b'] as const : ['b', 'w'] as const).map((s) => (
        <div key={s} className="max-w-[40rem]">
          <h2 className="text-title font-bold">{t(`openings.plan.${s}`)}</h2>
          <PlanList items={text.plans[s]} />
        </div>
      ))}
      <Button variant="primary" onClick={() => go('traps')}>{t('openings.toTraps')}</Button>
    </Split>
  );
}

function Traps({ g, text, head, go }: Part) {
  const t = useT();
  const [k, setK] = useState(0);
  const trap = g.traps[k], words = text.traps[trap.id], first = trap.bad - 1;
  const [at, setAt] = useState(first);
  const pos = after(trap.line, at);
  const end = at === trap.line.length, last = k === g.traps.length - 1;
  const next = () => {
    if (!end) return setAt(at + 1);
    if (last) return go('try');
    setK(k + 1);
    setAt(g.traps[k + 1].bad - 1);
  };
  return (
    <Split label={t('openings.tab.traps')} head={head} board={<Board fen={pos.fen} lastMove={pos.lastMove} orientation={side(g)} interactive={false} announce={false} />}>
      <div className="flex flex-wrap gap-3">
        <Button aria-disabled={at <= first} onClick={() => at > first && setAt(at - 1)}>{t('review.prev')}</Button>
        <Button variant="primary" onClick={next}>{t(!end ? 'review.nextMove' : last ? 'openings.toTry' : 'openings.trap.next')}</Button>
      </div>
      <div className="max-w-[40rem] space-y-1">
        <h2 className="text-title font-bold">{words.title} <span className="font-normal text-ink-soft tabular-nums">{t('openings.trap.count', { n: k + 1, total: g.traps.length })}</span></h2>
        <p>{words.text}</p>
      </div>
      <LineMoves label={t('play.movesLabel')} line={trap.line} at={at} go={setAt} from={first} bad={trap.even ? undefined : trap.bad} />
      <p aria-live="polite" className={`min-h-6 font-medium ${trap.even ? '' : 'text-danger'}`}>{at === trap.bad ? t(trap.even ? 'openings.trap.even' : 'openings.trap.here') : ''}</p>
      <div className="max-w-[40rem] border-y-[1.5px] border-ink py-3">
        <h3 className="font-bold">{t('openings.trap.instead')}</h3>
        <p className="mt-1">{words.fix}</p>
      </div>
    </Split>
  );
}

const REPLY_MS = 600;

/** The main line from memory: your side's moves, prompted by their ideas; the other side answers by itself. */
function TryLine({ g, text, head }: Part) {
  const t = useT();
  const [n, setN] = useState(0);
  const [shown, setShown] = useState(false); // the move's arrow is on the board
  const [wrong, setWrong] = useState('');
  const [helped, setHelped] = useState<ReadonlySet<number>>(new Set()); // plies that took a hint or a second try
  const [flash, setFlash] = useFlash();
  const pos = after(g.line, n);
  const over = n === g.line.length;
  const mine = !over && (n % 2 ? 'b' : 'w') === g.side;
  useEffect(() => {
    if (over || mine) return;
    const timer = setTimeout(() => setN(n + 1), REPLY_MS);
    return () => clearTimeout(timer);
  }, [n, over, mine]);

  const total = Math.floor((g.line.length + (g.side === 'w' ? 1 : 0)) / 2);
  const help = () => setHelped((h) => new Set(h).add(n));
  const answer = (san: string | null) => {
    if (!san || !mine || flash) return;
    if (san === g.line[n]) {
      setN(n + 1);
      setShown(false);
      setWrong('');
      return;
    }
    help();
    setWrong(san);
    setFlash(after([...g.line.slice(0, n), san]));
  };
  const usual = after(g.line, n + (over ? 0 : 1)).lastMove;
  const view = flash ?? pos;
  return (
    <Split label={t('openings.tab.try')} head={head} board={(
      <Board fen={view.fen} lastMove={view.lastMove} mark={markOn(view.lastMove, flash ? 'wrong' : n && (n % 2 ? 'w' : 'b') === g.side ? 'right' : undefined)} orientation={side(g)} interactive={mine && !flash} announce={false}
        arrows={shown && !flash && usual ? [{ from: usual[0], to: usual[1] }] : []} onMove={(from, to, promo) => answer(toSan(pos.fen, from + to + (promo ?? '')))} />
    )}>
      {over ? (
        <ResultBlock testid="try-result" verdict={t('openings.try.done')} actions={(
          <>
            <ButtonLink variant="primary" href={`/openings/play?opening=${g.id}`}>{t('openings.playBot')}</ButtonLink>
            <Button variant="quiet" onClick={() => { setN(0); setHelped(new Set()); }}>{t('openings.try.again')}</Button>
          </>
        )}><p>{t('openings.try.count', { n: total - helped.size, total })}</p></ResultBlock>
      ) : (
        <div className="space-y-4">
          {n < 2 && <p className="max-w-[40rem] text-ink-soft">{t(`openings.try.${g.side}`)}</p>}
          {/* the prompt stays up while the other side answers, so the column does not jump */}
          <p aria-live="polite" data-testid="try-idea" className={`min-h-14 max-w-[40rem] text-title font-bold ${mine ? '' : 'invisible'}`}>{text.moves[mine ? n : n - 1]?.[0]}</p>
          <MoveInput fen={pos.fen} onMove={answer} disabled={!mine || !!flash} />
          <p role="status" className="min-h-6 max-w-[40rem]">{wrong && figurines(t('openings.try.wrong', { san: wrong }))}</p>
          <Button aria-disabled={!mine || shown} onClick={() => { if (mine) { help(); setShown(true); } }}>{t('openings.try.show')}</Button>
        </div>
      )}
    </Split>
  );
}
