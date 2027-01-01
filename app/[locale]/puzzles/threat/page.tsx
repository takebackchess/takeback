'use client';

import Blank from '@/components/comic/Blank';
import ResetOnHide from '@/components/ResetOnHide';
import FromDue from '@/components/puzzle/FromDue';
import { useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from '@/components/Board';
import { describePosition } from '@/lib/puzzles/describe';
import MoveInput from '@/components/play/MoveInput';
import DrillResult, { useDrillLine } from '@/components/puzzle/DrillResult';
import { buttonClass, SectionHead } from '@/components/ui';
import DrillHeader from '@/components/puzzle/DrillHeader';
import { COL_HEAD, ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { disposeRefuteEngine } from '@/lib/puzzles/refute';
import { gradeThreat, loadThreat, nextThreat, SESSION, threatProgress, type Grade, type Threat, type ThreatCandidate, type ThreatStats } from '@/lib/puzzles/threat';
import { toSan } from '@/lib/play/game';
import { recordAttempt } from '@/lib/srs';
import type { AttemptRow } from '@/lib/types';
import { figurines } from '@/components/chess/San';
import { BOARD_COLS } from '@/components/puzzle/PuzzleBoard';
import SoloBar from '@/components/puzzle/SoloBar';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

type Result = { grade: Grade; uci?: string; played?: string /* SAN; none when the player asked to be shown */ };

function sanToUci(fen: string, san: string): string | undefined {
  try { const m = new Chess(fen).move(san); return m.from + m.to + (m.promotion ?? ''); } catch { return undefined; }
}

function ThreatPage() {
  const t = useT();
  const format = useFormat();
  const [list, setList] = useState<ThreatCandidate[] | null>(null);
  const [attempts, setAttempts] = useState<AttemptRow[]>([]);
  const [now, setNow] = useState(0);
  const [error, setError] = useState('');
  const [threat, setThreat] = useState<Threat | null>(null);
  const [cursor, setCursor] = useState(0); // the next candidate to search
  const [shown, setShown] = useState(0); // positions asked this session
  const [looking, setLooking] = useState(false);
  const [checked, setChecked] = useState(0);
  const [grading, setGrading] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [over, setOver] = useState(false);
  const [say, setSay] = useState('');
  const started = useRef(0);
  const search = useRef<AbortController | null>(null);
  const region = useRef<HTMLDivElement>(null);

  async function find(l: ThreatCandidate[], from: number) {
    search.current?.abort();
    const ac = new AbortController();
    search.current = ac;
    setThreat(null);
    setResult(null);
    setChecked(0);
    setLooking(true);
    try {
      const r = await nextThreat(l, from, undefined, ac.signal, setChecked);
      if (ac.signal.aborted) return;
      setCursor(r.next);
      setThreat(r.threat ?? null);
      if (!r.threat) return setOver(true);
      started.current = Date.now();
      setShown((n) => n + 1);
      setSay(t(r.threat.userColor === 'white' ? 'puzzles.threat.prompt.black' : 'puzzles.threat.prompt.white', { san: r.threat.lastSan }));
    } catch {
      if (!ac.signal.aborted) setError(t('puzzles.threat.engineFailed'));
    } finally {
      if (!ac.signal.aborted) setLooking(false);
    }
  }

  useEffect(() => {
    let alive = true;
    loadThreat().then((d) => {
      if (!alive) return;
      setList(d.list);
      setAttempts(d.attempts);
      setNow(Date.now());
      void find(d.list, 0);
    }, (e) => alive && setError(t('puzzles.couldNotLoad', { error: (e as Error).message })));
    return () => { alive = false; search.current?.abort(); };
  }, [t]); // eslint-disable-line react-hooks/exhaustive-deps -- loads once (again only if the language changes)
  useEffect(() => () => disposeRefuteEngine(), []);

  const line = useDrillLine(result ? threat?.nullFen : undefined, threat?.line,
    result?.uci ? { uci: result.uci, sign: result.grade === 'unknown' ? undefined : result.grade === 'missed' ? 'wrong' : 'right' } : undefined);

  async function guess(uci?: string) {
    const th = threat;
    if (!th || result || grading) return;
    setGrading(true);
    if (uci) setSay(t('puzzles.threat.checking'));
    const grade = await gradeThreat(th, uci);
    const played = uci && (toSan(th.nullFen, uci) ?? uci);
    const at = Date.now();
    const a: AttemptRow = { puzzleId: th.id, mode: 'threat', solved: grade !== 'missed', timeMs: at - started.current, at };
    setGrading(false);
    setResult({ grade, uci, played });
    setNow(at);
    setSay(outcomeText(th, { grade, played }));
    // a guess the engine couldn't judge isn't a miss: shown, not counted
    if (grade !== 'unknown') {
      void recordAttempt(a).then(() => setAttempts((xs) => [...xs, a]), () => {}); // not stored: not in the list, <SaveFailed> says it
    }
  }

  function outcomeText(th: Threat, r: Result) {
    if (r.grade === 'exact') return t('puzzles.threat.found', { san: th.san });
    if (r.grade === 'also') return t('puzzles.threat.also', { played: r.played ?? '', san: th.san });
    if (r.grade === 'unknown') return t('puzzles.threat.unknown', { played: r.played ?? '', san: th.san });
    return r.played ? t('puzzles.threat.missed', { played: r.played, san: th.san }) : t('puzzles.threat.shown', { san: th.san });
  }

  function next() {
    if (!list || looking) return;
    if (shown >= SESSION) {
      setThreat(null);
      setOver(true);
    } else void find(list, cursor);
    requestAnimationFrame(() => region.current?.focus({ preventScroll: true }));
  }

  // no clock reads while rendering (prerendering forbids them): `now` is set when attempts load or are added
  const progress = threatProgress(attempts, now);
  const cell = (s: ThreatStats) => (s.n ? format.percent(s.foundPct / 100) : '—');
  const score = (
    <section aria-labelledby="threat-progress" className="mt-12">
      <SectionHead id="threat-progress">{t('puzzles.threat.progress')}</SectionHead>
      {progress.recent.n + progress.before.n === 0 ? <p className="mt-2 text-ink-soft">{t('puzzles.threat.noAttempts')}</p> : (
        <Sheet data-testid="threat-progress" className="mt-4 max-w-[30rem] text-start tabular-nums">
          <thead>
            <tr>
              <th scope="col" className={`${COL_HEAD} text-start`}>{t('puzzles.threat.period')}</th>
              <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.threat.positions')}</th>
              <th scope="col" className={`${COL_HEAD} text-end`}>{t('puzzles.threat.foundPct')}</th>
            </tr>
          </thead>
          <tbody>
            {([['week', progress.recent], ['before', progress.before]] as const).map(([k, s]) => (
              <tr key={k} className={ROW_CELLS}>
                <th scope="row" className="pe-2 text-start font-medium">{t(`puzzles.threat.${k}`)}</th>
                <td className={`${ROW_FIGURE} text-end`}>{s.n}</td>
                <td className={`${ROW_FIGURE} text-end`}>{cell(s)}</td>
              </tr>
            ))}
          </tbody>
        </Sheet>
      )}
    </section>
  );

  let body;
  if (error) body = <p role="alert">{error}</p>;
  else if (!list) body = <p className="text-ink-soft">{t('puzzles.loading')}</p>;
  else if (looking) body = <p className="text-ink-soft" data-testid="threat-looking">{t('puzzles.threat.looking', { n: checked })}</p>;
  else if (over || !threat) body = <Blank done={!!(shown || list.length)}>{t(shown || list.length ? 'puzzles.threat.done' : 'puzzles.threat.none')}</Blank>;
  else {
    const th = threat;
    const them = th.userColor === 'white' ? 'black' : 'white';
    body = (
      <><SoloBar />
      <div className={BOARD_COLS}>
        <div className="min-w-0">
          {/* the board holds the passed position, so the opponent's pieces are the ones that move */}
          <p className="sr-only" data-testid="threat-position">{describePosition(line.view?.fen ?? th.nullFen, t)}</p>
          <Board fen={line.view?.fen ?? th.nullFen} orientation={th.userColor} lastMove={line.view?.last ?? th.lastMove} mark={line.mark} interactive={!result && !grading} announce={false}
            arrows={result && result.uci !== th.uci && !line.at ? [{ from: th.uci.slice(0, 2), to: th.uci.slice(2, 4) }] : undefined}
            onMove={(from, to, promotion) => void guess(from + to + (promotion ?? ''))} />
        </div>
        <div className="min-w-0 space-y-5">
          <div className="min-w-0 space-y-1">
            <p className="solo-off text-sm text-ink-soft tabular-nums">{t('puzzles.threat.count', { n: shown })}</p>
            <h2 className="text-title font-semibold" data-testid="threat-prompt">{figurines(t(`puzzles.threat.prompt.${them}`, { san: th.lastSan }))}</h2>
            {!result && <p>{t('puzzles.threat.how')}</p>}
          </div>
          {!result ? (
            <div className="space-y-3">
              <MoveInput tap={false} key={th.id} fen={th.nullFen} disabled={grading} label={t('puzzles.threat.theirMove')}
                onMove={(san) => { const uci = sanToUci(th.nullFen, san); if (uci) void guess(uci); }} />
              <button type="button" className={buttonClass()} disabled={grading} onClick={() => void guess()}>{t('puzzles.threat.show')}</button>
              {grading && <p className="text-ink-soft">{t('puzzles.threat.checking')}</p>}
            </div>
          ) : (
            <DrillResult testid="threat-result" verdict={outcomeText(th, result)} line={line} lineLabel={t('puzzles.threat.line')} orientation={th.userColor}
              played={toSan(th.fen, th.played) ?? undefined} cost={th.cost} win={th.winBefore - (th.cost ?? 0)}
              gameHref={`/games/${encodeURIComponent(th.gameId)}?ply=${th.ply}`} nextLabel={t('puzzles.threat.next')} onNext={next}>
              {th.punished && <p>{t('puzzles.threat.punished')}</p>}
            </DrillResult>
          )}
        </div>
      </div></>
    );
  }

  return (
    // overflow-x-clip: chessground file coords overhang the board by ~1 px at 375 px
    <main className={`${MAIN} overflow-x-clip`}>
      <DrillHeader title={t('puzzles.threat.title')} lead={t('puzzles.threat.intro')} actions={<FromDue />} />
      <div ref={region} tabIndex={-1} className="outline-none">{body}</div>
      <p aria-live="polite" className="sr-only" data-testid="threat-say">{say}</p>
      {score}
    </main>
  );
}

/** Coming back loads a new set: a kept answer or place in the old one would show on a position you never saw. */
export default function Page() {
  return <ResetOnHide><ThreatPage /></ResetOnHide>;
}
