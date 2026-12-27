'use client';

import { useEffect, useMemo, useState } from 'react';
import { getMoves } from '@/lib/games';
import { getEngine } from '@/lib/settings';
import { displayName } from '@/lib/names';
import { Chess } from 'chess.js';
import Board, { type Promotion } from '@/components/Board';
import ExplorerPanel from '@/components/masters/ExplorerPanel';
import MoveInput from '@/components/play/MoveInput';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import { Button } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { figurines } from '@/components/chess/San';
import { posKey, type loadRepertoire } from '@/lib/openings/repertoire';
import { movesByPosition, movesText, type Side } from '@/lib/prep';

type Data = Awaited<ReturnType<typeof loadRepertoire>>;
type Played = { san: string; from: string; to: string };

/** A free board: drag pieces from the start and see, in each position, the moves of your games with your score after
 *  them, your repertoire's move, and the masters' moves. Or pick one of your games and step through it: each move of the
 *  game beside your score after it and the masters' moves with their results. Only the games of `side` (the page's
 *  choice), so a position's moves are all yours or all the opponent's: no column says whose. */
export default function Explore({ data, side }: { data: Data; side: Side }) {
  const t = useT();
  const f = useFormat();
  const [line, setLine] = useState<Played[]>([]);
  const [online, setOnline] = useState(false); // until the "Use online sources" switch has been read, nothing is asked
  useEffect(() => {
    let alive = true;
    getEngine().then((s) => alive && setOnline(s.cloud), () => {});
    return () => { alive = false; };
  }, []);
  const [flip, setFlip] = useState(side === 'black');
  const [game, setGame] = useState<{ id: string; color: 'white' | 'black'; sans: string[] } | null>(null);
  const games = useMemo(() => data.games.filter((g) => g.userColor === side).sort((a, b) => b.date - a.date), [data, side]);
  const index = useMemo(() => movesByPosition(games, data.moves), [games, data.moves]);
  const fen = useMemo(() => {
    const c = new Chess();
    for (const m of line) c.move(m.san);
    return c.fen();
  }, [line]);
  const key = posKey(fen);
  const turn = fen.split(' ')[1] === 'w' ? 'white' : 'black';
  const here = index.get(key) ?? [];
  const rep = turn === side ? data.lines.find((l) => l.color === side && posKey(l.fen) === key) : undefined;
  // every move your files give here is your repertoire, not only the one a card asks for (157)
  const repSans = rep && [...new Set([rep.san, ...(data.files.get(`${side}:${key}`)?.values() ?? [])])];
  const last = line.at(-1);
  // on the game's path: Next plays its move, and the tables mark it
  const onGame = !!game && line.length < game.sans.length && line.every((m, i) => m.san === game.sans[i]);
  const next = onGame ? game.sans[line.length] : undefined;
  const mine = next && game && turn === game.color;
  const yourScore = next && here.find((m) => m.san === next && m.yours === !!mine);
  const pick = (id: string) => {
    const g = games.find((x) => x.id === id);
    setLine([]);
    if (!g) { setGame(null); return; }
    getMoves(g.id).then((ms) => { setGame({ id: g.id, color: g.userColor, sans: ms.map((m) => m.san) }); setFlip(g.userColor === 'black'); }, () => setGame(null));
  };

  const play = (move: { from: string; to: string; promotion?: string } | string) => {
    try {
      const m = new Chess(fen).move(move);
      setLine((l) => [...l, { san: m.san, from: m.from, to: m.to }]);
    } catch { /* an illegal drop: the board snaps back */ }
  };

  return (
    <div className={`${BOARD_COLS} items-start`}>
      <Board fen={fen} orientation={flip ? 'black' : 'white'} lastMove={last && [last.from, last.to]}
        onMove={(from: string, to: string, promotion?: Promotion) => play({ from, to, promotion })} />
      <div className="min-w-0 space-y-4">
        <div className="space-y-3">
          <p data-testid="rep-board-line" dir="ltr" className="min-h-6 text-sm tabular-nums">
            {line.length ? figurines(movesText(line.map((m) => m.san))) : <span className="text-ink-soft">{t('puzzles.rep.board.hint')}</span>}
          </p>
          {/* typed moves for the keyboard, either side's: the board itself only takes the mouse */}
          <MoveInput fen={fen} onMove={play} label={t('puzzles.rep.board.move')} />
          <div className="flex flex-wrap gap-2">
            {game && <Button variant="primary" onClick={() => next && play(next)} disabled={!next}>{t('puzzles.rep.board.next')}</Button>}
            <Button onClick={() => setLine((l) => l.slice(0, -1))} disabled={!line.length}>{t('puzzles.rep.board.back')}</Button>
            <Button onClick={() => setLine([])} disabled={!line.length}>{t('puzzles.rep.board.reset')}</Button>
            <Button onClick={() => setFlip((x) => !x)}>{t('puzzles.rep.board.flip')}</Button>
          </div>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            {t('puzzles.rep.board.game')}
            <select data-testid="rep-board-game" value={game?.id ?? ''} onChange={(e) => pick(e.target.value)} className="!w-auto max-w-full min-h-11">
              <option value="">{t('puzzles.rep.board.noGame')}</option>
              {games.map((g) => <option key={g.id} value={g.id}>{f.day(g.date)} · {t(g.userColor === 'white' ? 'puzzles.rep.board.vsWhite' : 'puzzles.rep.board.vsBlack', { name: displayName(g.userColor === 'white' ? g.black : g.white, t) })} · {g.result}</option>)}
            </select>
          </label>
        </div>
        <section aria-labelledby="board-yours-h" className="space-y-2 text-sm">
          <h2 id="board-yours-h" className="text-base font-medium">{t('puzzles.rep.board.yours')}</h2>
          {next && (
            <p data-testid="rep-board-game-move" className="font-medium">
              {figurines(t(mine ? 'puzzles.rep.board.youPlayed' : 'puzzles.rep.board.theyPlayed', { san: next }))}
              {yourScore && <span className="font-normal text-ink-soft"> · {t('puzzles.rep.board.yourScore', { score: f.percent(yourScore.score), count: yourScore.games })}</span>}
              {mine && repSans && !repSans.includes(next) && <span className="font-normal text-danger"> · {figurines(t('puzzles.rep.board.notRep', { san: repSans.join(', ') }))}</span>}
            </p>
          )}
          {game && !onGame && line.length > 0 && <p className="text-ink-soft">{t('puzzles.rep.board.offGame')}</p>}
          {repSans && <p data-testid="rep-board-line-move">{figurines(t('puzzles.rep.board.repMove', { san: repSans.join(', ') }))}</p>}
          {here.length ? (
            <div className="overflow-x-auto">
              <table data-testid="rep-board-moves" className="w-full tabular-nums">
                <thead className="text-ink-soft">
                  <tr className="border-b border-rule">
                    <th scope="col" className="py-1 pe-3 text-start font-normal">{t('masters.explorer.move')}</th>
                    <th scope="col" className="py-1 pe-3 text-end font-normal">{t('masters.explorer.games')}</th>
                    <th scope="col" className="py-1 text-end font-normal">{t('puzzles.rep.board.score')}</th>
                  </tr>
                </thead>
                <tbody>
                  {here.map((m) => (
                    <tr key={`${m.yours}:${m.san}`} aria-current={m.san === next && m.yours === !!mine ? 'true' : undefined}
                      className={`border-b border-rule-soft last:border-0 ${m.san === next && m.yours === !!mine ? 'bg-surface-2' : ''}`}>
                      <th scope="row" className="py-1 pe-3 text-start">
                        {/* a move of the table plays on the board, as a drag would */}
                        <button type="button" onClick={() => play(m.san)} className="min-h-8 font-bold underline-offset-4 hover:underline">{figurines(m.san)}</button>
                      </th>
                      <td className="font-num py-1 pe-3 text-end text-lg">{f.number(m.games)}</td>
                      <td className="font-num py-1 text-end text-lg">{f.percent(m.score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-ink-soft">{t('puzzles.rep.board.none')}</p>}
        </section>
        <ExplorerPanel fen={fen} played={next} online={online} />
      </div>
    </div>
  );
}
