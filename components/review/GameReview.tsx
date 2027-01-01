'use client';

import { formatResult, tagValue } from '@/lib/games/filter';
import { PanelArt } from '@/components/comic/Panel';
import { mainTag } from '@/lib/analysis/tags';
import { badEnding, newEnding } from '@/lib/comic/story';
import { againstBot, displayName } from '@/lib/names';
import { trainHref } from '@/lib/puzzles/targets';
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import Board from '@/components/Board';
import { winPct } from '@/lib/analysis/classify';
import { formatScore } from '@/lib/analysis/score';
import { annotatedPgn, downloadPgn, pgnFileName } from '@/lib/pgn/export';
import type { GameRow, MistakeRow, MoveRow } from '@/lib/types';
import EvalBar from './EvalBar';
import EvalGraph from './EvalGraph';
import MoveList from './MoveList';
import { useLines } from './useLines';
import PositionPanel from './PositionPanel';
import EnginePanel, { useLiveEngine } from './EnginePanel';
import { GLYPH, MARK } from './classes';
import MoveSign, { markOn } from './MoveSign';
import Overview from './Overview';
import { badOf, markOf, type Kind } from '@/lib/analysis/mark';
import { drop as lossOf, grade, mateNote, moveNotes } from '@/lib/analysis/notes';
import ExplorerPanel from '@/components/masters/ExplorerPanel';
import { Button, ButtonLink } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { listGames } from '@/lib/games';
import { calmPlies } from '@/lib/review/calm';
import { nextGame } from '@/lib/review/next';
import { CalmReview, setReviewAll, useReviewAll } from '@/lib/solo';
import { selectPlayouts } from '@/lib/puzzles/playout';
import { fenPly, moveNo } from '@/lib/puzzles/line';
import { moveWords } from '@/lib/speech/moves';
import { useFormat, useLocale, useT } from '@/components/i18n/I18nProvider';
import type { T as Translate } from '@/lib/i18n/t';
import type { Locale } from '@/lib/i18n/config';
import { T } from '@/components/i18n/T';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import CoachTip from '@/components/coach/CoachTip';
import { TAG_TIP } from '@/lib/coach/tips';
import type { MsgKey } from '@/lib/i18n/t';
import Link from '@/components/LocaleLink';
import SelfResult from './SelfResult';
import Moments, { MomentsTrace, topMoments } from './Moments';
import { isMine, type SelfReview } from '@/lib/review/self';
import { keyIs } from '@/lib/keys';
import { figurines, San, sanTag } from '@/components/chess/San';
import OpeningRepair from './OpeningRepair';
import GameLine from './GameLine';
import { describePosition } from '@/lib/puzzles/describe';
import { reviewedForCheck } from '@/lib/plan/tournament';
import { isolated, ltr } from '@/lib/i18n/t';

/** Tags whose sentence only says what may have happened: no reason to give beside one mistake. */
const VAGUE: readonly string[] = ['wrong_trade', 'pawn_break'];

const M = { m: sanTag };
const CHECK_MS = 2 * 60_000, CHECK_TICK_MS = 15_000; // the opening check: two minutes of time shown on the review

function bestSan(fen: string, uci: string): string {
  try {
    return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san;
  } catch {
    return uci;
  }
}

// "Knight f3, then pawn takes e5, then queen d4." German nouns keep their capital.
const lineWords = (sans: string[], t: Translate, locale: Locale) =>
  sans.map((s, i) => { const w = moveWords(s, t); return i && locale !== 'de' ? w[0].toLowerCase() + w.slice(1) : w; }).join(t('review.then')) + '.';

// "It takes the knight on e5." for a plain capture; any other move is read out.
const moveSays = (fen: string, uci: string, t: Translate, locale: Locale) => {
  const san = bestSan(fen, uci);
  const sq = uci.slice(2, 4);
  const taken = !san.endsWith('#') && san.includes('x') && new Chess(fen).get(sq as Square)?.type; // nothing stands there en passant
  return taken ? t(`review.calm.takes.${taken as 'p' | 'n' | 'b' | 'r' | 'q'}`, { sq }) : lineWords([san], t, locale);
};

// "28. Kd2 Nf4 29. Bxf4": SAN moves numbered from the ply of the first one.
const numbered = (sans: string[], ply: number) =>
  sans.map((s, i) => { const p = ply + i; return p % 2 ? `${(p + 1) / 2}. ${s}` : i === 0 ? `${p / 2}... ${s}` : s; }).join(' ');

// ?ply=N: clamped to [0, n]; anything that isn't an integer is ignored.
const startPly = (raw: string, n: number) => {
  const v = Number(raw);
  return Number.isInteger(v) ? Math.min(n, Math.max(0, v)) : 0;
};

// self: your saved self-review of this game; onSelfReview: start one (the page swaps this review for it).
export default function GameReview({ game, moves, mistakes, initialPly, self, onSelfReview }: { game: GameRow; moves: MoveRow[]; mistakes: Map<number, MistakeRow>; initialPly?: string | null; self?: SelfReview; onSelfReview?: () => void }) {
  const read = moves.some((m) => m.score); // else the engine has not been through it: no bar, no graph that would say "even" (352)
  const calm = !useReviewAll() && !self && read; // one mistake at a time; the list, the graph and the engine wait behind "Show all details"
  // The user's flagged plies, for [ and ] and the biggest-mistake jump; the calm review stops only where it cost something.
  const flagged = useMemo(() => moves.filter((m) => isMine(game, m) && m.cls && MARK[m.cls]), [game, moves]);
  const stops = useMemo(() => (calm ? calmPlies(flagged) : flagged.map((m) => m.ply)), [calm, flagged]);
  // without a move in the address the review opens where it starts: on its first mistake, or with all details on the position before its first moment
  const [opening] = useState(() => (calm ? stops[0] ?? 0 : self ? 0 : (topMoments(mistakes)[0]?.ply ?? 1) - 1));
  const [ply, setPly] = useState(() => {
    if (!initialPly) return opening;
    const p = startPly(initialPly, moves.length);
    return calm && flagged.some((m) => m.ply === p + 1) ? p + 1 : p; // links lead to the position before a mistake; here the mistake itself is the start
  });
  const [inWords, setInWords] = useState<boolean | null>(null); // null: the level's default
  const [flipped, setFlipped] = useState(game.userColor === 'black');
  const root = useRef<HTMLDivElement>(null), boardBox = useRef<HTMLDivElement>(null);
  const n = moves.length;
  const t = useT();
  const locale = useLocale();
  const fmt = useFormat();
  const prefs = usePrefs();
  // Before prefs load this is the default, club, which is today's review.
  const level = prefs.level;
  const words = inWords ?? level === 'new';

  // fens[i] = position after ply i (P0..Pn)
  const fens = useMemo(() => {
    const c = new Chess(moves[0].fen);
    const out = [c.fen()];
    for (const m of moves) { c.move(m.san); out.push(c.fen()); }
    return out;
  }, [moves]);
  const wins = useMemo(
    () => [moves[0].winBefore ?? 50, ...moves.map((m) => (m.score ? winPct(m.score) : 50))],
    [moves],
  );

  // Your own lines, saved per game; `line` is the one shown, with `at` of its moves played.
  const L = useLines(game.id, fens);
  const line = L.line ? { from: L.line.from, moves: L.line.moves, at: L.at } : null;
  const inLine = line !== null && line.at > 0;
  const shown = inLine ? line.moves[line.at - 1].fen : fens[line?.from ?? ply];
  // the board in words for screen readers, as the drills give it, with the check the board only shows as a red square
  const said = useMemo(() => {
    const c = new Chess(shown);
    return `${describePosition(shown, t)}${c.isCheckmate() ? ` ${t('review.mate')}` : c.inCheck() ? ` ${t('review.check')}` : ''}`;
  }, [shown, t]);
  const engine = useLiveEngine(shown);
  const notes = useMemo(() => moves.map((_, i) => moveNotes(moves, i, level)), [moves, level]);
  // Game navigation leaves your line.
  const go = (p: number) => { L.leave(); setPly(p); };
  // a number pressed in the overview: the links under the board walk that kind until another move is chosen
  const [chosen, setChosen] = useState<{ ply: number; kind: Kind; plies: number[] }>();
  const walk = chosen?.ply === ply ? chosen : undefined;
  const pick = (p: number, kind: Kind, plies: number[]) => { go(p); setChosen({ ply: p, kind, plies }); };
  // from a list beside or under the board: focus back on the review, and the board in sight on a phone
  const jump = (p: number) => { go(p); root.current?.focus({ preventScroll: true }); boardBox.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); };
  // A move on the board: the game's own next move steps the game; anything else starts or extends your line.
  const play = (from: string, to: string, promotion?: string) => {
    const c = new Chess(shown);
    let m;
    try { m = c.move({ from, to, promotion }); } catch { return; }
    const uci = m.from + m.to + (m.promotion ?? '');
    const base = line ? line.from : ply;
    if ((!line || line.at === 0) && base < n && moves[base].uci === uci) { go(base + 1); return; }
    L.play(ply, { san: m.san, uci, fen: c.fen() });
  };
  useEffect(() => { root.current?.focus({ preventScroll: true }); }, []);
  // Play it out positions of this game, by mistake ply (the list page applies the same pick across games).
  const playouts = useMemo(() => {
    const win = new Map(moves.flatMap((m) => (m.winBefore === undefined ? [] : [[`${game.id}:${m.ply}`, m.winBefore] as const])));
    return new Map(selectPlayouts([...mistakes.values()], win).map((p) => [p.ply, p.id]));
  }, [game.id, moves, mistakes]);
  const [after, setAfter] = useState<GameRow>();
  // The moments keep their better move back until you ask for it: look at the position first.
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const moments = useMemo(() => new Set(topMoments(mistakes).map((m) => m.ply)), [mistakes]);
  const held = (p: number) => moments.has(p) && !opened.has(p);
  const [told, setTold] = useState<number>(); // the moment opened last: its better move is read out with the position
  // the pressed button goes with the question, so focus goes to the review, where the arrow keys work
  const reveal = (p: number) => {
    setOpened((s) => new Set(s).add(p)); setTold(p); root.current?.focus({ preventScroll: true });
    if (!calm) return;
    setPly(p - 1); // the better move is drawn where it could still be played
    if (walk) setChosen({ ...walk, ply: p - 1 });
    boardBox.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  };
  const answer = calm && !line && told === ply + 1 ? moves[ply] : undefined;
  // V12: two minutes on the review, while shown, are the plan's opening check of this game (if it is today's round game)
  useEffect(() => {
    let seen = 0;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      seen += CHECK_TICK_MS;
      if (seen < CHECK_MS) return;
      clearInterval(timer);
      void reviewedForCheck(game, Date.now()).catch(() => {});
    }, CHECK_TICK_MS);
    return () => clearInterval(timer);
  }, [game]);
  const nextLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    let alive = true;
    listGames().then((gs) => alive && setAfter(nextGame(gs, game)), () => {});
    return () => { alive = false; };
  }, [game]);
  // Keep the URL on the shown move without adding history entries. The one it opens on needs no ?ply.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (ply !== opening) url.searchParams.set('ply', String(ply)); else url.searchParams.delete('ply');
    if (url.href !== window.location.href) window.history.replaceState(null, '', url);
  }, [ply, opening]);

  const at = answer?.ply ?? ply; // past the mistake whose better move is shown
  const prevMistake = stops.findLast((p) => p < ply);
  const nextMistake = stops.find((p) => p > at);
  // the two links under the board: your mistakes, or the kind just pressed in the overview
  const back = walk ? walk.plies.findLast((p) => p < ply) : prevMistake, on = walk ? walk.plies.find((p) => p > at) : nextMistake;
  const step = (p?: number) => { if (p === undefined) return; if (walk) pick(p, walk.kind, walk.plies); else go(p); };
  const biggest = flagged.reduce<MoveRow | undefined>((b, m) =>
    (m.winBefore ?? 0) - (m.winAfter ?? 0) > (b ? (b.winBefore ?? 0) - (b.winAfter ?? 0) : -Infinity) ? m : b, undefined)?.ply;

  // On the window, so the keys still work after a click on the page margin; not while typing, not with a modifier, and
  // not for a key a control already used (a radio group's arrows)
  const onKeyDown = useEffectEvent((e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
    if ((e.target as HTMLElement).closest?.('input, textarea, select, [contenteditable]')) return;
    const k = e.key;
    if (line && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Escape')) {
      // inside your line the arrows walk it; left from its start, or Escape, returns to the game
      if (k === 'ArrowRight') L.select(L.line!.id, Math.min(line.moves.length, line.at + 1));
      else if (k === 'ArrowLeft' && line.at > 0) L.select(L.line!.id, line.at - 1);
      else go(line.from);
    }
    else if (k === 'ArrowLeft') go(Math.max(0, ply - 1));
    else if (k === 'ArrowRight') go(Math.min(n, ply + 1));
    else if (k === 'Home') go(0);
    else if (k === 'End') go(n);
    else if (keyIs(e, 'f')) setFlipped((f) => !f);
    else if (keyIs(e, 'l') && !calm) engine.toggle();
    else if (keyIs(e, '[') && prevMistake !== undefined) go(prevMistake);
    else if (keyIs(e, ']') && nextMistake !== undefined) go(nextMistake);
    else if (keyIs(e, 'n') && nextLink.current) nextLink.current.click();
    else return;
    e.preventDefault();
  });
  useEffect(() => {
    const h = (e: KeyboardEvent) => onKeyDown(e);
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);

  const cur = ply > 0 ? moves[ply - 1] : undefined;
  // The best move is legal only before the mistake, so the arrow goes on the position preceding it.
  const next = ply < n && moves[ply].cls && MARK[moves[ply].cls!] && moves[ply].bestUci ? moves[ply] : undefined;
  let nextBest: string | undefined;
  if (next) {
    try {
      nextBest = new Chess(fens[ply]).move({ from: next.bestUci!.slice(0, 2), to: next.bestUci!.slice(2, 4), promotion: next.bestUci![4] }).san;
    } catch { /* illegal here: no arrow */ }
  }
  // before a moment the note asks about the coming move; the one just played keeps its colour, sign and name above the question (439)
  const asking = !calm && next && nextBest && held(next.ply) ? next : undefined;
  // the move the panel is about: the one just played, or a moment opened on the position before it
  const about = calm ? answer ?? cur : !line && ply < n && moments.has(ply + 1) && opened.has(ply + 1) ? moves[ply] : asking ? undefined : cur;
  const ahead = !!about && about !== cur;
  const bad = about?.cls && MARK[about.cls] ? about : undefined;
  // a moment whose better move was asked for is drawn: how the move played ends, where the stored reply proves it, and the new ending
  // (alone it is a wide panel, which needs more of the board)
  const asked = bad && moments.has(bad.ply) && opened.has(bad.ply) ? bad : undefined;
  const drawn = useMemo(() => {
    if (!asked?.bestUci) return [];
    const was = badEnding(asked.fen, asked.uci, moves[asked.ply]?.bestLine ?? []), now = newEnding(asked.fen, asked.bestUci), no = moveNo(asked.fen);
    return [...(was?.bang ? [{ p: was, cap: `${no} ${asked.san}` }] : []), ...(now ? [{ p: was?.bang ? now : { ...now, span: 6 }, cap: `${no} ${bestSan(asked.fen, asked.bestUci)}` }] : [])];
  }, [asked, moves]);
  const drop = bad && bad.winBefore !== undefined && bad.winAfter !== undefined ? Math.round(bad.winBefore - bad.winAfter) : undefined;
  const lastUci = inLine ? line.moves[line.at - 1].uci : line ? moves[line.from - 1]?.uci : cur?.uci;
  const lastMove = lastUci ? [lastUci.slice(0, 2), lastUci.slice(2, 4)] as [string, string] : undefined;
  const g = cur && !line ? grade(cur) : undefined;
  const loss = cur ? Math.round(lossOf(cur)) : 0;
  // the move just played, when the page may say what it was worth
  const good = cur && !line && !ahead ? markOf(cur, moves[ply - 2]) : undefined;
  const flaw = asking && cur?.cls && MARK[cur.cls] ? cur : bad;
  // a small loss has no panel of its own, but the same sign and name as an inaccuracy (491)
  const badKind = flaw ? badOf(flaw) : cur && !line && !ahead ? badOf(cur) : undefined, badSign = badKind && GLYPH[badKind];
  const sign = good ?? (ahead || inLine ? undefined : badSign);
  const mate = cur && g && g !== 'best' && !flaw ? mateNote(cur) : undefined;
  const word = good ? t(`grade.${good}`) : mate ? t(`grade.${mate}`) : badKind ? t(`cls.${badKind}`) : g ? t(`grade.${g as 'best' | 'good'}`) : '';
  const curNotes = ply > 0 && !line && !ahead && !asking ? notes[ply - 1] : [];
  // Not on the mistake itself: there the better move can no longer be played (the panel names it).
  // With the engine on, its top move is the only arrow: the stored ones belong to other positions.
  const top = engine.live?.lines[0]?.pv[0];
  // the calm review's mistake, until its better move is shown: why it was bad, and the opponent's best answer as the arrow (449)
  const slip = calm && bad && !line && !answer ? bad : undefined;
  const reply = slip && isMine(game, slip) ? moves[slip.ply]?.bestUci : undefined;
  const arrows = (calm ? [answer?.bestUci ?? reply] : engine.on || line ? [top] : [next && nextBest && !held(next.ply) ? next.bestUci : undefined])
    .filter((u): u is string => !!u).map((u) => ({ from: u.slice(0, 2), to: u.slice(2, 4) }));
  const acc = game.accuracy;
  const blunders = (side: 'w' | 'b') => t('games.blunders', { count: moves.filter((m) => badOf(m) === 'blunder' && m.fen.split(' ')[1] === side).length });
  const tags = (about ? mistakes.get(about.ply) : undefined)?.tags;
  const aheadTag = asking && mainTag(mistakes.get(asking.ply)?.tags ?? []), practise = aheadTag && trainHref(aheadTag) ? aheadTag : undefined;
  const playoutId = about && playouts.get(about.ply);
  const before = bad && bad.ply > 1 ? moves[bad.ply - 2].score : undefined;
  const announce = inLine ? line.moves[line.at - 1].san : cur
    ? `${moveNo(cur.fen)} ${cur.san}${(badKind || good) && !ahead ? `, ${word}` : ''}${(ahead ? [] : tags ?? []).map((tag) => `, ${t(`tag.${tag}`)}`).join('')}`
    : t('review.start');
  const best = about && about.ply === told && about.bestUci && !line
    ? `${ahead ? `. ${moveNo(about.fen)} ${about.san}` : ''}: ${t('review.moments.best')} ${bestSan(about.fen, about.bestUci)}` : '';

  const event = againstBot(game) ? undefined : tagValue(game.event), round = tagValue(game.round), tc = tagValue(game.timeControl); // V21: the header's meta line
  const quiet = 'inline-flex min-h-11 items-center link';

  if (calm) {
    const why = slip && mainTag((tags ?? []).filter((tag) => !VAGUE.includes(tag)));
    const onward = (primary: boolean) => on !== undefined
      ? <Button variant={primary ? 'primary' : 'quiet'} className="min-h-11" onClick={() => { step(on); root.current?.focus({ preventScroll: true }); boardBox.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }}>{t(walk ? `review.kinds.next.${walk.kind}` : 'review.nextMistake')}</Button>
      : after && <ButtonLink ref={nextLink} variant={primary ? 'primary' : 'quiet'} className="min-h-11" href={`/games/${encodeURIComponent(after.id)}`}>{t('review.nextGame')}</ButtonLink>;
    return (
      <div ref={root} tabIndex={-1} style={{ outline: 'none' }} className="px-4 pb-16 sm:px-6" data-testid="review">
        <CalmReview />
        <h1 className="sr-only">{t('games.vs', { white: displayName(game.white, t), black: displayName(game.black, t) })}</h1>
        <p className="sr-only" aria-live="polite" data-testid="move-announce">{announce}{best}</p>
        <div className="c-solo-bar">
          <Link data-stop="" href="/games">{t('review.calm.back')}</Link>
          <button type="button" data-testid="review-all" onClick={() => setReviewAll(true)}>{t('review.calm.all')}</button>
        </div>
        <div className="board-roomy board-side grid grid-cols-[minmax(0,1fr)] gap-6 lg:gap-x-10">
          <div>
            <div ref={boardBox} className="scroll-mt-4">
              <Board fen={shown} orientation={flipped ? 'black' : 'white'} onMove={play} announce={false} lastMove={lastMove} arrows={arrows} mark={markOn(lastMove, sign)} />
            </div>
            <p className="sr-only" data-testid="review-position">{said}</p>
          </div>
          <div className="space-y-6">
            <GameLine game={game} />
            <div className="box space-y-3 bg-surface px-5 py-5 sm:px-6" data-testid="mistake-panel">
              {line ? <Button variant="quiet" className="min-h-11" onClick={() => go(line.from)}>{t('review.line.back')}</Button> : (
                <>
                  <p className="text-[1.375rem] font-bold leading-snug">
                    {sign && <MoveSign sign={sign} className="me-2 inline-block size-[1.875rem] align-[-0.35em]" />}
                    {answer?.bestUci ? <T k="review.calm.better" vars={{ san: bestSan(answer.fen, answer.bestUci) }} components={M} />
                      : slip ? <T k={`review.calm.${badKind!}`} vars={{ san: slip.san }} components={M} />
                      : cur ? <><San>{`${moveNo(cur.fen)} ${cur.san}`}</San>{g && ` ${word}`}</>
                      : t('review.start')}
                  </p>
                  {answer?.bestUci && <p data-testid="line-words">{moveSays(answer.fen, answer.bestUci, t, locale)}</p>}
                  {slip && <p data-testid="why">{t(why ? `tag.${why}.text` : `review.calm.why.${badKind!}`)}</p>}
                  {slip && reply && <p><T k="review.calm.reply" vars={{ san: bestSan(moves[slip.ply].fen, reply) }} components={M} /></p>}
                  {!flagged.length && <p>{t('review.noMistakes')}</p>}
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                    {slip?.bestUci && <Button variant="primary" onClick={() => reveal(slip.ply)}>{t('review.moments.showBest')}</Button>}
                    {onward(!slip?.bestUci)}
                  </div>
                </>
              )}
            </div>
            <Overview game={game} moves={moves} ply={line ? -1 : at} onSelect={(p, kind, plies) => { pick(p, kind, plies); boardBox.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }} />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div ref={root} tabIndex={-1} style={{ outline: 'none' }} className="review-fit px-4 pb-16 pt-4 sm:px-6" data-testid="review">
      <p className="sr-only" aria-live="polite" data-testid="move-announce">{announce}{best}</p>
      <DrillHeader title={<>{t('games.vs', { white: displayName(game.white, t), black: displayName(game.black, t) })} <span className="whitespace-nowrap">{formatResult(game.result)}</span></>}
        lead={(event || round || tc || acc) && <>
          {event && <span className="me-4"><bdi>{event}</bdi></span>}
          {round && <span className="me-4">{isolated(t('games.round', { round: ltr(round) }))}</span>}
          {tc && <span className="me-4">{isolated(t('games.timeControl', { tc: ltr(tc) }))/* <bdi>: keeps 40/5400+30 in order in Hebrew, no marks in copied text */}</span>}
          {acc && <span>{t('review.accuracy', { wb: blunders('w'), bb: blunders('b'), white: displayName(game.white, t), wa: fmt.number(acc.white, { minimumFractionDigits: 1, maximumFractionDigits: 1 }), black: displayName(game.black, t), ba: fmt.number(acc.black, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}</span>}
        </>}
        actions={<>
          {game.url && <a className={quiet} href={game.url} target="_blank" rel="noreferrer">{t('review.source')}</a>}
          <button type="button" className={quiet} onClick={() => downloadPgn(annotatedPgn(game, moves, self?.notes), pgnFileName(game.id))}>{t('review.export')}</button>
          {read && !self && <button type="button" className={quiet} onClick={() => { if (engine.on) engine.toggle(); setReviewAll(false); }}>{t('review.calm.one')}</button>}
              {onSelfReview && <button type="button" className={quiet} onClick={onSelfReview}>{t(self ? 'self.again' : 'self.start')}</button>}
        </>} />
      {/* DOM order is the phone order (board and steps, the note, the moves, the graph, then the engine and the rest), so
          reading and Tab follow the screen. Wide screens: the board, the moments with the note, and the moves fill the
          first screen, sized by the window's height (.review-fit in globals.css); the graph and the engine stand under
          them. The moves scroll in what is left beside the board: under the note, or on a wide, low window (wide-low), whose board leaves the room, in a column of their own. */}
      <div className="board-roomy board-side grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,var(--board-max))_minmax(0,1fr)] side:grid-rows-[auto_1fr_auto] side:items-start lg:gap-x-10 side:gap-y-4 wide-low:grid-cols-[minmax(0,var(--board-max))_minmax(0,1fr)_17rem]">
          <div className="w-full max-w-[var(--board-max,520px)] side:col-start-1 side:row-span-2 side:row-start-1">
          <div ref={boardBox} className="flex scroll-mt-16 gap-2">
            {read && <EvalBar flipped={flipped} win={line ? (engine.live?.lines[0] ? winPct(engine.live.lines[0].score) : wins[line.from]) : wins[ply]} />}
            <div className="min-w-0 flex-1">
              <Board fen={shown} orientation={flipped ? 'black' : 'white'} onMove={play} announce={false} lastMove={lastMove} arrows={arrows} mark={markOn(lastMove, sign)} />
            </div>
          </div>
          <p className="sr-only" data-testid="review-position">{said}</p>
          {/* aria-disabled, not disabled: a focused button that disabled itself would drop keyboard focus to the page */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2" data-testid="review-steps" data-keep>
            <div className="flex gap-1">
              {([['review.first', '«', 0], ['review.prev', '‹', Math.max(0, ply - 1)], ['review.nextMove', '›', Math.min(n, ply + 1)], ['review.last', '»', n]] as const).map(([k, glyph, to]) => (
                <Button key={k} className="min-w-11 !px-0 text-title" aria-label={t(k)} title={t(k)} aria-disabled={to === ply && !line} onClick={() => go(to)}>
                  <span aria-hidden="true" className="inline-block rtl:-scale-x-100">{glyph}</span>
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-x-5">
              <Button variant="quiet" aria-disabled={back === undefined} onClick={() => step(back)}>{t(walk ? `review.kinds.prev.${walk.kind}` : 'review.prevMistake')}</Button>
              <Button variant="quiet" aria-disabled={on === undefined} onClick={() => step(on)}>{t(walk ? `review.kinds.next.${walk.kind}` : 'review.nextMistake')}</Button>
            </div>
          </div>
          {line && (
            <div data-testid="line-tools" data-keep className="mt-3 flex flex-wrap items-center gap-x-5">
              <Button variant="quiet" onClick={() => go(line.from)}>{t('review.line.back')}</Button>
              <Button variant="quiet" className="text-danger" onClick={() => { const from = line.from; L.remove(L.line!.id); setPly(from); }}>{t('review.line.deleteThis')}</Button>
            </div>
          )}
          <div data-testid="review-actions" className="mt-3 flex flex-wrap items-center gap-x-5">
            {!line && playoutId && <ButtonLink variant="quiet" href={`/puzzles/playout?id=${encodeURIComponent(playoutId)}`}>{t('review.playOut')}</ButtonLink>}
            {!line && ply === n && after && <ButtonLink ref={nextLink} variant="quiet" href={`/games/${encodeURIComponent(after.id)}`}>{t('review.nextGame')}</ButtonLink>}
          </div>
          </div>
          {/* D12: beside the board, the moments that decided the game stand above the move's note; the counts come after the note, whose
              height holds still so that a number stays under the pointer from one press to the next */}
          <div className="min-w-0 space-y-5 side:col-start-2 side:row-start-1 wide-low:row-span-2">
          {self && <SelfResult game={game} moves={moves} self={self} mistakes={mistakes} onSelect={jump} />}
          <Moments game={game} moves={moves} mistakes={mistakes} ply={line ? -1 : ply} onSelect={jump} />
          <div data-testid="mistake-panel" className="box min-h-12 side:min-h-32 space-y-1 bg-surface p-4">
            {line ? <p className="text-ink-soft">{t('review.line.hint')}</p> : <>
            {ply === 0 && <p className="text-ink-soft">{t('review.hint')}</p>}
            {ply === 0 && biggest !== undefined && !moments.size && <Button variant="quiet" onClick={() => jump(biggest)}>{t('review.biggest')}</Button>}
            {cur && !bad && g && !asking && (
              <p data-testid="grade">
                {sign && <MoveSign sign={sign} className="me-1.5 inline-block size-6 align-[-0.4em]" />}
                <strong>{word}</strong>
                {loss >= 1 && figurines(t('review.drop', { drop: loss }))}.
                {cur.bestUci && cur.bestUci !== cur.uci && g !== 'best' && <T k="review.best" vars={{ move: bestSan(cur.fen, cur.bestUci) }} components={M} />}
              </p>
            )}
            {drawn.length > 0 && (
              <div key={asked!.ply} data-testid="review-endings" className="c-endings">
                {drawn.map((d) => <div key={d.p.tone} className="c-panel c-new"><PanelArt p={d.p} cap={d.cap} /></div>)}
              </div>
            )}
            {bad && level === 'new' && <p data-testid="explain">{t(`review.explain.${badKind!}`)}</p>}
            {bad && (
              <p>
                {ahead && <><San className="font-semibold">{`${moveNo(bad.fen)} ${bad.san}`}</San>{' '}</>}
                {badSign && <MoveSign sign={badSign} className="me-1.5 inline-block size-6 align-[-0.4em]" />}
                <strong className="me-1">{t(`cls.${badKind!}`)}</strong>
                {drop !== undefined && figurines(t('review.drop', { drop }))}
                {bad.depth !== undefined && <span data-testid="verdict-depth" className="text-ink-soft">{t('review.depth', { depth: bad.depth })}</span>}.
                {bad.bestUci && !held(bad.ply) && <T k="review.best" vars={{ move: bestSan(bad.fen, bad.bestUci) }} components={M} />}
                {!held(bad.ply) && level !== 'new' && bad.bestLine && bad.bestLine.length > 0 && <T k="review.line" vars={{ line: numbered(bad.bestLine, fenPly(bad.fen)) }} components={M} />}
              </p>
            )}
            {bad?.bestUci && held(bad.ply) && <Button onClick={() => reveal(bad.ply)}>{t('review.moments.showBest')}</Button>}
            {bad && level === 'strong' && before && bad.score && (
              <p data-testid="eval-change" className="tabular-nums"><T k="review.evalChange" vars={{ before: formatScore(before), after: formatScore(bad.score) }} components={M} /></p>
            )}
            {level !== 'strong' && bad?.bestLine && !held(bad.ply) && bad.bestLine.length > 0 && (
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-2 pb-2 pt-1">
                <Button variant="secondary" aria-pressed={words} onClick={() => setInWords(!words)}>{t('review.inWords')}</Button>
                {words && <p data-testid="line-words">{lineWords(bad.bestLine, t, locale)}</p>}
              </div>
            )}
            {bad && tags && (tags.length > 0 ? (
              <ul data-testid="mistake-tags" className="space-y-1 text-sm">
                {tags.map((tag) => (
                  <li key={tag}>
                    {level === 'new'
                      ? <Link className="link" href={`/learn#${tag}`}>{t(`tag.${tag}`)}</Link>
                      : <strong>{t(`tag.${tag}`)}</strong>}
                    {level !== 'strong' && <>: {t(`tag.${tag}.text`)}</>}
                    {trainHref(tag) && <>{' '}<Link className="whitespace-nowrap link" href={trainHref(tag)!}>{t('review.practise')}<span className="sr-only">: {t(`tag.${tag}`)}</span></Link></>}
                  </li>
                ))}
              </ul>
            ) : (
              <p data-testid="mistake-tags" className="text-sm">{bad.bestUci
                ? t('review.missedBest')
                : t('review.noPattern')}</p>
            ))}
            {bad && tags && tags.length > 0 && prefs.loaded && prefs.tips && level !== 'strong' && (
              <p data-testid="tag-tip" className="text-sm"><span className="font-medium">{t('coach.fix')}</span> <span className="text-ink-soft">{t(TAG_TIP[tags[0]] as MsgKey)}</span></p>
            )}
            {about && self?.notes?.[about.ply] && (
              <p data-testid="your-note" className="whitespace-pre-line"><span className="font-medium">{t('self.yourNote')}</span> {self.notes[about.ply]}</p>
            )}
            {curNotes.length > 0 && (
              <ul data-testid="move-notes" className="space-y-1 text-sm">
                {curNotes.map((k) => <li key={k}><span className="font-medium">{t('review.note')}</span> {t(`note.${k}`)}</li>)}
              </ul>
            )}
            {asking && (
              <>
                {cur && sign && (
                  <p data-testid="played">
                    <San className="font-semibold">{`${moveNo(cur.fen)} ${cur.san}`}</San>{' '}
                    <MoveSign sign={sign} className="me-1.5 inline-block size-6 align-[-0.4em]" />
                    <strong>{word}</strong>
                  </p>
                )}
                <p data-testid="moment-ask"><T k="review.moments.ask" vars={{ san: asking.san }} components={M} /></p>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                  <Button onClick={() => reveal(asking.ply)}>{t('review.moments.showBest')}</Button>
                  {practise && <Link className="inline-flex min-h-11 items-center link" href={trainHref(practise)!}>{t('review.practise')}<span className="sr-only">: {t(`tag.${practise}`)}</span></Link>}
                </div>
              </>
            )}
            {next && nextBest && !ahead && !held(next.ply) && (
              <p><T k={`review.next.${badOf(next)!}`} vars={{ san: next.san, best: nextBest }} components={M} /></p>
            )}
            </>}
          </div>
          <Overview game={game} moves={moves} ply={line ? -1 : ply} onSelect={(p, kind, plies) => { pick(p, kind, plies); boardBox.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); }} />
          </div>
          <div className="min-w-0 side:relative side:col-start-2 side:row-start-2 side:min-h-44 side:self-stretch side:[&>ol]:absolute side:[&>ol]:inset-0 side:[&>ol]:max-h-none wide-low:col-start-3 wide-low:row-span-2 wide-low:row-start-1">
            <MoveList moves={moves} ply={ply} onSelect={go} evals={level === 'strong'} noted={notes}
              vars={{ lines: L.lines, active: L.line ? { id: L.line.id, at: L.at } : null, onSelect: (from, id, at) => { setPly(from); L.select(id, at); } }} />
          </div>
          <div className="w-full box max-w-[var(--board-max,520px)] space-y-3 bg-surface p-4 side:col-start-1 side:row-start-3 side:mt-2">
            {read && <><EvalGraph wins={wins} moves={moves} ply={ply} onSelect={go} />
            <p className="text-sm text-ink-soft">{t('review.legend')}</p></>}
            <p className="text-sm text-ink-soft pointer-coarse:hidden">{t('review.keys')}</p>
            <MomentsTrace game={game} moves={moves} mistakes={mistakes} ply={ply} />
          </div>
        <div className="min-w-0 space-y-4 side:col-start-2 side:row-start-3 wide-low:col-span-2">
          <OpeningRepair game={game} moves={moves} mistakes={mistakes} held={held} onSelect={jump} />
          <EnginePanel fen={shown} engine={engine} />
          <PositionPanel fen={shown} me={game.userColor === 'white' ? 'w' : 'b'} online={engine.settings.cloud}
            sans={[...moves.slice(0, line ? line.from : ply).map((m) => m.san), ...(line ? line.moves.slice(0, line.at).map((m) => m.san) : [])]} />
          <ExplorerPanel fen={fens[ply]} played={moves[ply]?.san} online={engine.settings.cloud} />
        </div>
      </div>
      <CoachTip area="review" />
    </div>
  );
}
