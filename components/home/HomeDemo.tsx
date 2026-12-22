'use client';

import { useEffect, useState } from 'react';
import Link from '@/components/LocaleLink';
import Board from '@/components/Board';
import { Button } from '@/components/ui';
import { T } from '@/components/i18n/T';
import { useT } from '@/components/i18n/I18nProvider';
import { San } from '@/components/chess/San';

// A missed fork, the kind of move Takeback finds in your games: Nc7+ hits e8 and a8.
export const DEMO_FEN = 'r3k2r/1p3ppp/p7/3N4/8/8/PP3PPP/3R2K1 w - - 0 1';
const ANSWER = { from: 'd5', to: 'c7' };

type State = 'idle' | 'wrong' | 'solved';

export default function HomeDemo() {
  const t = useT();
  const [state, setState] = useState<State>('idle');
  const [attempt, setAttempt] = useState(0);

  // A wrong move stays on the board for a moment, then the position comes back.
  useEffect(() => {
    if (state !== 'wrong') return;
    const h = setTimeout(() => setAttempt((a) => a + 1), 900);
    return () => clearTimeout(h);
  }, [state, attempt]);

  const solved = state === 'solved';
  const answer = <><strong className="font-semibold">{t('tag.missed_fork')}.</strong>{' '}<T k="home.demo.solved" components={{ b: (x) => <strong className="tabular-nums"><San>{x}</San></strong> }} /></>;
  return (
    <section aria-labelledby="demo-h" className="w-full">
      <h2 id="demo-h" className="sr-only">{t('home.demo.title')}</h2>
      {/* When solved, the arrow draws on and the forked e8 and a8 are ringed (a 150ms fade, after the arrow). */}
      <div dir="ltr" className={`relative w-full max-w-[480px] ${solved ? 'demo-solved' : ''}`}>
        <Board key={attempt} fen={DEMO_FEN} interactive={!solved} announce={false}
          arrows={solved ? [ANSWER] : undefined}
          onMove={(from, to) => {
            const right = from === ANSWER.from && to === ANSWER.to;
            setState(right ? 'solved' : 'wrong');
          }} />
        {solved && <span aria-hidden="true" className="board-over pointer-events-none">{['start-1/2', 'start-0'].map((x) => (
          <span key={x + attempt}
            className={`absolute top-0 size-[12.5%] animate-[fade-in_var(--dur-fast)_var(--ease-out)_400ms_both] border-[3px] border-accent ${x}`} />
        ))}</span>}
      </div>
      {/* the answer is laid out from the start, unseen, so the board and the headline beside it stay put when it shows */}
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] items-start [&>*]:col-start-1 [&>*]:row-start-1">
        <div aria-hidden="true" className="invisible"><p>{answer}</p><p className="h-11" /></div>
        <div>
        <p role="status" data-testid="demo-status" className={solved ? '' : 'text-ink-soft'}>
          {solved ? answer : state === 'wrong' ? t('home.demo.wrong')
            : <T k="home.demo.prompt" components={{ link: (s) => <Link className="link" href="/learn#exchange">{s}</Link> }} />}
        </p>
        <Button variant="quiet" onClick={() => { setState(solved ? 'idle' : 'solved'); setAttempt((a) => a + 1); }}>
          {t(solved ? 'home.demo.again' : 'home.demo.show')}
        </Button>
        </div>
      </div>
    </section>
  );
}
