'use client';

import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Link from '@/components/LocaleLink';
import Board from '@/components/Board';
import MiniBoard from '@/components/openings/MiniBoard';
import { useT } from '@/components/i18n/I18nProvider';
import { usePrefs } from '@/components/prefs/PrefsProvider';
import { MIDGAME } from '@/lib/home/story';

const line = (sans: string[], from?: string) => { const c = new Chess(from); return [{ fen: c.fen(), last: undefined as [string, string] | undefined }, ...sans.map((s) => { const m = c.move(s); return { fen: m.after, last: [m.from, m.to] as [string, string] | undefined }; })]; };
const OPENING = line(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']);
const OPERA = line(['Qb8+', 'Nxb8', 'Rd8#'], '4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 16'); // the opera game, 1858
const PUZZLE = line(['Rd8#'], '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1');
const BOT = line(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5']);
const MEMORY = '6k1/5pp1/8/3N4/8/5Q2/6PP/6K1 w - - 0 1';

/** The position with only its last `keep` pieces, in board order. */
function thin(fen: string, gone: number) {
  let i = 0;
  const board = fen.split(' ')[0].replace(/[a-z]/gi, (p) => (i++ < gone ? '1' : p));
  return `${board} w - - 0 1`;
}
const PIECES = (fen: string) => fen.split(' ')[0].replace(/[^a-z]/gi, '').length;
const hold = <T,>(xs: T[], i: number, wait: number) => xs[Math.min(i % (xs.length + wait), xs.length - 1)];

/** What there is to train, shown: six small boards that do what the drill asks. Still under reduced motion, and off screen. */
export default function TrainBoards() {
  const t = useT();
  const { animation } = usePrefs();
  const [i, setI] = useState(0);
  const el = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!animation || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let seen = false;
    const io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; });
    io.observe(el.current!);
    const h = setInterval(() => { if (seen && !document.hidden) setI((x) => x + 1); }, 900);
    return () => { io.disconnect(); clearInterval(h); };
  }, [animation]);

  const mid = MIDGAME, all = PIECES(mid);
  const blind = Math.min(i % (all / 2 + 3), all / 2) * 2;
  const m = i % 16, few = PIECES(MEMORY);
  const op = hold(OPENING, i, 3), game = hold(OPERA.flatMap((x) => [x, x]), i, 3);
  const still = (fen: string) => <MiniBoard fen={fen} />;
  const moving = (p: (typeof OPENING)[number]) => <Board fen={p.fen} lastMove={p.last} interactive={false} silent announce={false} />;
  const items = [
    ['puzzles', '/puzzles/rated', moving(PUZZLE[i % 6 > 2 ? 1 : 0])],
    ['play', '/openings/play', moving(hold(BOT, i, 3))],
    ['blindfold', '/blindfold', still(thin(mid, blind))],
    // looked at, gone, then put back one by one
    ['memory', '/memory', still(m < 6 ? MEMORY : thin(MEMORY, Math.max(0, few - Math.max(0, m - 7))))],
    ['openings', '/openings', moving(op)],
    ['masters', '/masters', moving(game)],
  ] as const;
  return (
    <ul ref={el} className="grid grid-cols-2 gap-x-4 gap-y-10 sm:gap-x-8 sm:grid-cols-3 xl:grid-cols-6 xl:gap-x-6">
      {items.map(([key, href, board]) => (
        <li key={key} data-testid={`train-${key}`}>
          <div aria-hidden="true" inert className="[--board-max:100%]">{board}</div>
          <h3 className="mt-4 border-t-2 border-ink pt-2.5 text-title font-bold"><Link href={href} className="text-ink no-underline hover:underline">{t(`home.train.${key}`)}</Link></h3>
          <p className="mt-1 text-ink-soft">{t(`home.train.${key}.text`)}</p>
        </li>
      ))}
    </ul>
  );
}
