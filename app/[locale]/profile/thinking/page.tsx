'use client';

import { db } from '@/lib/db';
import { depthSplit } from '@/lib/puzzles/line';
import { dailyBests } from '@/lib/puzzles/runs/progress';
import { candidateStats } from '@/lib/puzzles/candidates';
import { clockOf, MIN_MOVES } from '@/lib/clock';
import { timeTable } from '@/lib/difficulty';
import { selfTotals } from '@/lib/review/self';
import { calcSplit, endgameLearned, thinkingRows } from '@/lib/thinking';
import { calcAnswer, candsAnswer, clockAnswer, depthAnswer, drillsAnswer, rushAnswer, selfAnswer, side } from '@/lib/thinkingAnswers';
import { loadCards } from '@/lib/endgames/progress';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import type { ReactNode } from 'react';
import Link from '@/components/LocaleLink';
import { ROW_CELLS, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';
import ClockSplit from '@/components/profile/ClockSplit';
import Question, { Figure, type Asked } from '@/components/profile/Question';
import TimeDifficulty from '@/components/profile/TimeDifficulty';
import RunChart from '@/components/profile/RunChart';
import ThinkingTable from '@/components/profile/ThinkingTable';
import { OttoSays } from '@/components/mascot/OttoSays';
import ProfileFrame, { loadBase } from '@/components/profile/ProfileFrame';

async function load() {
  const base = await loadBase();
  // think-time totals are kept on each game at analysis, so no moves are read here
  const [attempts, clock, self, runs, cards] = await Promise.all([
    db.puzzleAttempts.toArray(), clockOf(base.done), selfTotals(), db.puzzleRuns.toArray(), loadCards(),
  ]);
  return { base, attempts, clock, self, runs, cards, now: Date.now() /* read once here, not in render */ };
}
type Data = Awaited<ReturnType<typeof load>>;

export default function ProfileThinking() {
  const t = useT();
  const fmt = useFormat();
  // the title's fact: the error rate on critical moves against routine ones, once each has enough timed moves
  const title = ({ clock: { critical: c, routine: r } }: Data) =>
    c.moves >= MIN_MOVES && r.moves >= MIN_MOVES
      ? t('profile.thinking.fact', { critical: fmt.percent(c.errors / c.moves), routine: fmt.percent(r.errors / r.moves) })
      : t('profile.thinking.factNone');
  return <ProfileFrame section="thinking" load={load} title={title} start={<Start />}>{(d) => <Questions d={d} />}</ProfileFrame>;
}

/** No answer yet: what comes here and what it takes. */
const Start = () => <OttoSays pose="think" className="max-w-[48rem]">{useT()('profile.ask.start')}</OttoSays>;

/** The questions, the answered ones first; the rest say what an answer takes. Which sentence: lib/thinkingAnswers.ts. */
function Questions({ d }: { d: Data }) {
  const t = useT();
  const asked = [useRush(d), useClock(d), useDepth(d), useCands(d), useCalc(d), useSelf(d), useDrills(d), useRuns(d)];
  const answered = asked.filter((a) => !a.open), open = asked.filter((a) => a.open);
  return (
    <>
      <div>{answered.map((a, i) => <Question key={a.id} {...a} primary={i === 0} />)}</div>
      {open.length > 0 && <div className={answered.length ? 'border-t-[1.5px] border-ink pt-8' : ''}>
        <div className="mb-8">{answered.length ? <p className="max-w-[40rem]">{t('profile.ask.open')}</p> : <Start />}</div>
        <div>{open.map((a, i) => <Question key={a.id} {...a} primary={!answered.length && i === 0} />)}</div>
      </div>}
    </>
  );
}

const secs = (ms: number) => Math.round(ms / 1000);

// Do you rush the moves that matter?
function useRush({ clock }: Data): Asked {
  const t = useT();
  const fmt = useFormat();
  const a = rushAnswer(clock.cells), few = a.v === 'few';
  return {
    id: 'rush', q: t('profile.ask.rush.q'), open: few, means: t('profile.ask.rush.means'),
    answer: few ? t('profile.ask.rush.few', a) : t(`profile.ask.rush.${a.v}`, { share: fmt.percent(a.share) }),
    figures: !few && a.fast !== undefined && a.slow !== undefined && <>
      <Figure value={fmt.percent(a.fast)} label={t('profile.ask.rush.fast')} miss={a.v === 'costs'} /><Figure value={fmt.percent(a.slow)} label={t('profile.ask.rush.slow')} /></>,
    act: { href: '/puzzles/critical', label: t('profile.pace.critical') },
    children: <TimeDifficulty cells={clock.cells} />,
  };
}

// Where does your clock go?
function useClock({ clock }: Data): Asked {
  const t = useT();
  const fmt = useFormat();
  const a = clockAnswer(clock.critical, clock.routine, timeTable(clock.cells).lingered), few = a.v === 'few';
  return {
    id: 'clock-split', q: t('profile.ask.clock.q'), open: few || (a.v === 'unsure' && a.easy === undefined), means: t('profile.ask.clock.means'),
    answer: few ? t('profile.ask.clock.few', a) : <>{t(`profile.ask.clock.${a.v}`)}{a.easy !== undefined && <> {t('profile.ask.clock.easy', { share: fmt.percent(a.easy) })}</>}</>,
    figures: !few && <>
      <Figure value={t('profile.seconds', { n: secs(a.matter) })} label={t('profile.ask.clock.matter')} /><Figure value={t('profile.seconds', { n: secs(a.rest) })} label={t('profile.ask.clock.rest')} /></>,
    act: { href: '/puzzles/clock', label: t('profile.pace.clock') },
    children: <ClockSplit split={clock} />,
  };
}

// How far ahead do you see? A square a move: how often you got that far; red where you clearly miss more than you find.
function useDepth({ attempts, now }: Data): Asked {
  const t = useT();
  const fmt = useFormat();
  const a = depthAnswer(attempts), few = a.v === 'few', split = depthSplit(attempts, now);
  const avg = (s: { depth: number; of: number; n: number }) =>
    s.n ? t('profile.depth.value', { depth: fmt.number(s.depth / s.n, { maximumFractionDigits: 1 }), of: fmt.number(s.of / s.n, { maximumFractionDigits: 1 }) }) : '–';
  const answer = few ? t('profile.ask.depth.few', { n: a.n, need: a.need })
    : a.depth === 0 ? t(a.next === 'few' ? 'profile.ask.depth.first' : a.next === 'half' ? 'profile.ask.depth.firstHalf' : 'profile.ask.depth.firstUnsure')
      : t(`profile.ask.depth.${a.next === 'few' ? 'slip' : a.next ?? 'all'}`, { count: a.depth, next: a.depth + 1 });
  return {
    id: 'depth-stats', q: t('profile.ask.depth.q'), open: few || (a.depth === 0 && a.next === 'unsure'), answer, means: t('profile.ask.depth.means'),
    figures: !few && (
      <ol className="flex flex-wrap gap-y-3">
        {a.steps.slice(0, 6).map((s) => (
          <li key={s.move} className="w-16 text-center">
            <span className={`-me-0.5 flex h-16 items-center justify-center border-[1.5px] border-ink bg-surface font-num text-[1.75rem] leading-none font-bold ${side(s.found, s.n) === 'few' ? 'text-danger' : ''}`}>{fmt.percent(s.found / s.n)}</span>
            <span className="mt-1 block text-sm text-ink-soft">{t('profile.ask.depth.move', { n: s.move })}</span>
          </li>
        ))}
      </ol>
    ),
    act: { href: `/puzzles/theme?theme=mateIn${few ? 2 : a.train}`, label: t('profile.ask.depth.act', { n: few ? 2 : a.train }) },
    children: split.recent.n + split.before.n > 0 && <>
      <Rows rows={a.steps.map((s) => [t('profile.ask.depth.step', { n: s.move }), <bdi key="v">{fmt.number(s.found)} / {fmt.number(s.n)}</bdi>])} />
      <div className="space-y-3"><p className="max-w-[40rem] text-sm text-ink-soft">{t('profile.depth.lead')}</p>
        <Rows rows={[[t('profile.depth.recent', { n: split.recent.n }), avg(split.recent)], [t('profile.depth.before', { n: split.before.n }), avg(split.before)]]} /></div>
    </>,
  };
}

// Do you look at more than one move? How often the best one was on your list, and the kinds left off it most.
function useCands({ attempts }: Data): Asked {
  const t = useT();
  const fmt = useFormat();
  const stats = candidateStats(attempts), a = candsAnswer(stats), few = a.v === 'few';
  const quiet = !few && a.kind === 'quiet';
  return {
    id: 'cand-stats', q: t('profile.ask.cands.q'), open: few || a.v === 'unsure', means: t('profile.ask.cands.means'),
    answer: few ? t('profile.ask.cands.few', a) : <>{t(`profile.ask.cands.${a.v}`, { share: fmt.percent(a.share), n: a.n })}
      {a.kind && <> {t('profile.ask.cands.kind', { kind: t(`puzzles.cands.kind.${a.kind}`) })}</>}</>,
    act: quiet ? { href: '/puzzles/theme?theme=quietMove', label: t('profile.ask.cands.quiet') } : { href: '/puzzles/rated', label: t('profile.ask.solve') },
    children: stats.n > 0 && <Rows rows={[[t('profile.cands.best', { n: stats.judged }), stats.judged ? fmt.percent(stats.listed / stats.judged) : '–'],
      ...stats.kinds.map(([k, n]): Row => [t('profile.ask.cands.left', { kind: t(`puzzles.cands.kind.${k}`) }), fmt.number(n)])]} />,
  };
}

// Can you calculate without moving the pieces? Solving with the board against calculation mode.
function useCalc({ attempts }: Data): Asked {
  const t = useT();
  const fmt = useFormat();
  const split = calcSplit(attempts), a = calcAnswer(split), few = a.v === 'few';
  const rate = (s: { solved: number; n: number }) => (s.n ? fmt.percent(s.solved / s.n) : '–');
  return {
    id: 'calc-stats', q: t('profile.ask.calc.q'), open: few || a.v === 'unsure', means: t('profile.ask.calc.means'),
    answer: few ? t('profile.ask.calc.few', a) : t(`profile.ask.calc.${a.v}`),
    figures: !few && <><Figure value={fmt.percent(a.calc)} label={t('profile.ask.calc.still')} /><Figure value={fmt.percent(a.board)} label={t('profile.ask.calc.board')} /></>,
    act: { href: '/puzzles/rated', label: t('profile.ask.solve') },
    children: split.calc.n > 0 && <Rows rows={[[t('profile.calc.board', { n: split.board.n }), rate(split.board)], [t('profile.calc.calc', { n: split.calc.n }), rate(split.calc)]]} />,
  };
}

// Do you notice your own mistakes? The games you reviewed yourself before the engine.
function useSelf({ self }: Data): Asked {
  const t = useT();
  const fmt = useFormat();
  const a = selfAnswer(self), few = a.v === 'few';
  return {
    id: 'self-stats', q: t('profile.ask.self.q'), open: few || a.v === 'unsure', means: t('profile.ask.self.means'),
    answer: few ? t('profile.ask.self.few', a) : t(`profile.ask.self.${a.v}`, { found: a.found, of: a.of }),
    act: { href: '/games', label: t('profile.ask.self.act') },
    children: self.games > 0 && <Rows rows={[
      [t('profile.self.games'), fmt.number(self.games)],
      [t('profile.self.spotted'), self.found + self.missed ? fmt.percent(self.found / (self.found + self.missed)) : '–'],
      [t('profile.self.wrong'), fmt.number(self.wrong)],
    ]} />,
  };
}

// Are your thinking drills getting better? The last 30 days against the 30 before, and the endgame syllabus learned.
function useDrills({ attempts, cards, now }: Data): Asked {
  const t = useT();
  const fmt = useFormat();
  const rows = thinkingRows(attempts, now), a = drillsAnswer(rows), learned = endgameLearned(cards, now);
  const list = (ds: (typeof rows)[number]['drill'][]) => ds.map((x) => t(`puzzles.${x}.title`)).join(', ');
  const low = rows.filter((r) => r.recent.n).sort((x, y) => x.recent.pct - y.recent.pct)[0] ?? rows[0];
  return {
    id: 'thinking-section', q: t('profile.ask.drills.q'), open: a.v === 'none' || a.v === 'few', means: a.v === 'none' && t('profile.ask.drills.means'),
    answer: a.v === 'moved' ? <>{a.up.length > 0 && <span className="block">{t('profile.ask.drills.up', { drills: list(a.up) })}</span>}{a.down.length > 0 && <span className="block">{t('profile.ask.drills.down', { drills: list(a.down) })}</span>}</> : t(`profile.ask.drills.${a.v}`),
    act: low ? { href: `/puzzles/${low.drill}`, label: t('profile.ask.drills.act', { drill: t(`puzzles.${low.drill}.title`) }) } : { href: '/puzzles', label: t('profile.think.start') },
    children: (rows.length > 0 || learned) && <>
      {rows.length > 0 && <ThinkingTable rows={rows} />}
      {learned && <p data-testid="endgames-learned"><Link href="/puzzles/endgames" className="link">{t('puzzles.endgames.title')}</Link>: {t('profile.think.learned', { learned: fmt.number(learned.learned), total: fmt.number(learned.total) })}</p>}
    </>,
  };
}

// How fast do you see tactics? The speed runs: the mode played last, its best against the last day's.
function useRuns({ runs }: Data): Asked {
  const t = useT();
  const last = runs.reduce<(typeof runs)[number] | undefined>((x, r) => (x && x.at >= r.at ? x : r), undefined);
  const days = last ? dailyBests(runs, last.mode) : [], best = Math.max(...days.map((x) => x.best)), latest = days.at(-1)?.best;
  const mode = last && t(`puzzles.runName.${last.mode}`);
  return {
    id: 'run-chart', q: t('profile.ask.runs.q'), open: !last, means: !last && t('profile.ask.runs.means'),
    answer: !last ? t('profile.runs.none') : t(days.length > 1 && latest !== best ? 'profile.ask.runs.below' : 'profile.ask.runs.best', { mode: mode!, best, last: latest! }),
    act: last ? { href: `/puzzles/${last.mode}`, label: mode! } : { href: '/puzzles/storm', label: t('puzzles.runName.storm') },
    children: last && <RunChart runs={runs} />,
  };
}

type Row = [label: string, value: ReactNode];
/** A few figures on a sheet: a row each, the label, then the figure at the right. */
function Rows({ rows }: { rows: Row[] }) {
  return (
    <Sheet className="max-w-[36rem]"><tbody>
      {rows.map(([label, value]) => (
        <tr key={label} className={ROW_CELLS}>
          <th scope="row" className="py-1.5 pe-2 text-start font-normal">{label}</th>
          <td className={`${ROW_FIGURE} text-end`}>{value}</td>
        </tr>
      ))}
    </tbody></Sheet>
  );
}
