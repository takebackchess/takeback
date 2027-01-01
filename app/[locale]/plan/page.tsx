'use client';

import { useEffect, useState } from 'react';
import { T } from '@/components/i18n/T';
import { useT } from '@/components/i18n/I18nProvider';
import { PanelArt } from '@/components/comic/Panel';
import { Otto } from '@/components/mascot/Otto';
import { MoreSettings } from '@/components/plan/MoreSettings';
import { loadWeekPlan, WeekDays } from '@/components/plan/WeekDays';
import { ButtonLink, LoadFailed, Placeholder } from '@/components/ui';
import { db } from '@/lib/db';
import { partArt, partName } from '@/lib/plan/pictures';
import { isOver, partCount, type Part } from '@/lib/plan/run';
import { dropRun, loadRun, loadSession, saveRun, type Run } from '@/lib/plan/session';
import { ownBudget } from '@/lib/plan/tournament';
import { isRest } from '@/lib/plan/week';
import { BUDGETS, getBudget, setBudget, type Budget } from '@/lib/settings';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';
type Data = { minutes: Budget; parts: Part[]; games: boolean; run?: Run; rest: boolean };

const load = async (): Promise<Data> => {
  const [minutes, { parts }, games, run, week] = await Promise.all([getBudget(), loadSession(), db.games.count(), loadRun(), loadWeekPlan()]);
  return { minutes, parts, games: games > 0, run, rest: isRest(week) };
};

export default function PlanPage() {
  const t = useT();
  const [data, setData] = useState<Data>(), [error, setError] = useState(''), [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    load().then((d) => { if (alive) { setData(d); setError(''); } }, (e) => { if (alive) setError(String(e?.message ?? e)); });
    return () => { alive = false; };
  }, [tick]);

  if (error) return <main className={MAIN}><LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => setTick((n) => n + 1)} /></main>;
  if (!data) return <main className={MAIN}><h1 className="sr-only">{t('plan.title')}</h1><Placeholder label={t('home.loading')} className="h-[32rem] rounded-md" /></main>;

  const { minutes, parts, run } = data;
  const pick = (v: Budget) => {
    setData({ ...data, minutes: v });
    Promise.all([setBudget(v), ownBudget()]).catch((e) => setError(String(e?.message ?? e)));
  };
  const going = run && !isOver(run.ms, run) && (run.answers.length > 0 || run.ms >= 60_000) ? run : undefined; // stopped early too
  const rest = data.rest && !going;

  return (
    <main className={MAIN}>
      <section aria-labelledby="plan-h" className="c-plan">
        <h1 id="plan-h" className="text-headline font-bold text-balance">{t(rest ? 'plan.rest' : 'plan.ask')}</h1>
        <fieldset className="c-plan-pick" data-testid="plan-pick">
          <legend className="sr-only">{t('plan.ask')}</legend>
          {BUDGETS.map((b) => (
            <label key={b}>
              <input type="radio" name="plan-minutes" id={`plan-${b}`} value={b} checked={b === minutes} onChange={() => pick(b)} aria-label={`${b} ${t('plan.min')}`} />
              <span><span className="c-plan-num font-display">{b}</span> {t('plan.min')}</span>
            </label>
          ))}
        </fieldset>
        <div className="c-plan-start">
          {going && (
            <ButtonLink variant="primary" href="/plan/run" data-testid="plan-go-on" onClick={() => { saveRun({ ...going, over: undefined }).catch(() => {}); }}>
              {t('plan.goOn', { done: Math.floor(going.ms / 60_000), minutes: going.minutes + going.extra })}
            </ButtonLink>
          )}
          <ButtonLink variant={going ? undefined : 'primary'} href="/plan/run" data-testid="plan-start" onClick={() => { dropRun().catch(() => {}); }}>
            {t(rest ? 'plan.anyway' : 'plan.begin', { minutes })}
          </ButtonLink>
          <p className="text-ink-soft">{t('plan.begin.note')}</p>
        </div>
        <h2 className="sr-only">{t('plan.parts')}</h2>
        <ol className="c-plan-parts" data-testid="plan-parts">
          {parts.map((p, i) => {
            const on = i < partCount(minutes), name = t(partName(p));
            return (
              <li key={i} data-kind={p.kind} className={on ? 'c-plan-on' : 'c-plan-off'}>
                <label htmlFor={`plan-${BUDGETS[i]}`}>
                  <div aria-hidden="true" className={on ? 'c-inking' : 'c-pencil'}>
                    <div className="c-panel"><PanelArt p={partArt(p)} />{p.kind === 'think' && <Otto pose="look" className="c-plan-otto" />}</div>
                  </div>
                  <span className="c-plan-words">
                    <b>{name}</b>
                    <span>{t(p.why.key, p.why.vars)}</span>
                    {!on && <em>{t('plan.with', { minutes: BUDGETS[i] })}</em>}
                  </span>
                </label>
              </li>
            );
          })}
        </ol>
      </section>
      {!data.games && (
        <section className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3" data-testid="plan-import">
          <p className="min-w-0 flex-[1_1_18rem]"><T k="plan.importBox" components={{ b: (s) => <b>{s}</b> }} /></p>
          <ButtonLink href="/import">{t('import.title')}</ButtonLink>
        </section>
      )}
      <section aria-labelledby="plan-week-h">
        <h2 id="plan-week-h" className="text-title font-bold">{t('plan.yourWeek')}</h2>
        <WeekDays onChange={(week) => setData((d) => d && { ...d, rest: isRest(week) })} />
      </section>
      <MoreSettings />
    </main>
  );
}
