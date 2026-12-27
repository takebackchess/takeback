'use client';

import { useEffect, useState } from 'react';
import { loadPlanData } from '@/lib/plan/load';
import { LABEL } from '@/lib/plan/plan';
import { TAG_DRILL } from '@/lib/analysis/tags';
import { verbOf } from '@/lib/spots';
import type { Thinking } from '@/lib/plan/drills';
import { trainHref } from '@/lib/puzzles/targets';
import type { LessonId } from '@/lib/lessons/lesson';
import { LoadFailed, optionClass, PageHeader, Placeholder, SectionHead, Segmented, TRACK } from '@/components/ui';
import { BUDGETS, setBudget, setTrainingDays, setWeekTarget, WEEK_TARGETS, type Budget, type WeekTarget } from '@/lib/settings';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import CoachTip from '@/components/coach/CoachTip';
import Link from '@/components/LocaleLink';
import { HEAD_NOTE, PROGRAMME_HEAD, SCHEDULE, ScheduleRow } from '@/components/plan/Programme';
import { PlanWeek } from '@/components/plan/Week';
import { TournamentForm, TournamentLine } from '@/components/plan/Tournament';
import { ownBudget } from '@/lib/plan/tournament';

const MAIN = 'px-4 pb-16 pt-10 sm:px-6 sm:pt-14';

// `lesson`: the lesson on your top weakness, when it can be built now (lib/lessons/load.ts readyLesson)
type Data = Awaited<ReturnType<typeof loadPlanData>> & { lesson?: LessonId };

export default function PlanPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0); // a new time budget sizes the plan again
  const t = useT();
  const locale = useLocale();
  const dl = locale === 'en' ? 'en-GB' : locale;

  useEffect(() => {
    let alive = true;
    loadPlanData()
      // loaded apart, so the plan's own code stays free of the lessons'; a lesson that cannot be checked is not offered
      .then(async (d) => ({ ...d, lesson: await import('@/lib/lessons/load').then((m) => m.readyLesson(d.plan.tags[0])).catch(() => undefined) }))
      .then((d) => alive && setData(d))
      .catch((e) => alive && setError(t('plan.loadError', { error: (e as Error).message })));
    return () => { alive = false; };
  }, [t, tick]);

  if (error || !data)
    return (
      <main className={MAIN}>
        <PageHeader art="plan" title={t('plan.title')} />
        {error ? <LoadFailed message={error} retryLabel={t('queue.retry')} retry={() => { setError(''); setTick((n) => n + 1); }} /> : <Placeholder label={t('home.loading')} className="mt-6 h-40 max-w-[48rem]" />}
      </main>
    );

  const { plan, progress, estimate, rates, week, budget, tournament } = data;
  // a budget picked with an event set wins over the event's lighter last days (lib/plan/tournament.ts)
  const pickBudget = (v: Budget) => { setData({ ...data, budget: v }); void Promise.all([setBudget(v), ownBudget(Date.now())]).then(() => setTick((n) => n + 1)); };
  const event = tournament?.event || t('tournament.unnamed');
  const pickWeek = (v: WeekTarget) => { setData({ ...data, week: { ...week, target: v } }); void setWeekTarget(v); };
  // V18: the weekdays trained (ISO, 1 Monday); 1 January 2024 was a Monday, so its week names them
  const pickDay = (d: number) => {
    const next = data.training.includes(d) ? data.training.filter((x) => x !== d) : [...data.training, d].sort((a, b) => a - b);
    setData({ ...data, training: next });
    void setTrainingDays(next);
  };
  const weekday = (d: number) => new Intl.DateTimeFormat(dl, { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2024, 0, d));
  // the empty state is the blank schedule: its first row, importing games, is where you are
  const next = plan.needsGames ? undefined : plan.items.find((i) => progress.done[i.kind] < i.target);
  // the targets list goes under the targeted row; with only drill targets (no targeted row), under rated puzzles
  const focus = plan.items.some((i) => i.kind === 'targeted') ? 'targeted' : 'rated';
  const named = new Date(`${week.today}T12:00`).toLocaleDateString(dl, { weekday: 'long' });
  const day = named.charAt(0).toLocaleUpperCase(dl) + named.slice(1);
  const count = plan.items.length;
  const title = plan.needsGames ? t('plan.fact.empty', { day }) : !count ? t('plan.fact.none', { day })
    : progress.complete ? t('plan.fact.done', { day, count }) : t('plan.fact', { day, count, minutes: estimate.total });
  const at = plan.needsGames ? 2 : 1; // the import row is the first
  const ROW_SETTING = 'py-3';
  return (
    <main className={MAIN}>
      <PageHeader art="plan" title={title} />
      <div className="grid gap-x-6 gap-y-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-14 lg:col-span-8">
          <section aria-labelledby="lesson-h">
            <div className={PROGRAMME_HEAD}>
              <SectionHead id="lesson-h">{t('plan.lesson')}</SectionHead>
              {(count > 0 || plan.needsGames) && ( // with nothing planned nothing was done: the title says so (250)
                <p data-testid="plan-estimate" className={HEAD_NOTE}>
                  {progress.complete ? t('plan.lessonDone') : t('plan.estimate', { count: estimate.total })}
                </p>
              )}
            </div>
            <ol className={SCHEDULE}>
              {plan.needsGames && (
                <ScheduleRow data-testid="plan-import" n={1} title={t('plan.item.import')} source={t('plan.needsGames')} isNext
                  href="/import" action={t('plan.start')} />
              )}
              {plan.items.map((item, i) => {
                const done = progress.done[item.kind];
                const label = t(item.label ?? LABEL[item.kind], { event });
                const isDone = done >= item.target;
                const why = item.kind in data.why ? data.why[item.kind as Thinking] : undefined;
                return (
                  <ScheduleRow key={item.kind} data-testid={`plan-${item.kind}`} n={i + at} title={label} source={t(`plan.source.${item.kind}`)}
                    isNext={item === next} isDone={isDone} time={isDone ? t('plan.done') : t('plan.itemTime', { n: estimate.left[item.kind] ?? 0 })}
                    done={done} target={item.target} progress={t('plan.doneOf', { done, total: item.target })}
                    href={item.href} action={done ? t('plan.continue') : t('plan.start')}>
                    {/* V18: a classical game's review keeps its whole time, even past the day's */}
                    {item.kind === 'selfreview' && !isDone && (estimate.left.selfreview ?? 0) > budget && (
                      <p data-testid="plan-self-longer" className="mt-1 note text-sm text-ink-soft">{t('plan.selfLonger', { n: budget })}</p>
                    )}
                    {/* W30: the review row holds part of the queue: the day's cap and your minutes */}
                    {item.kind === 'review' && !isDone && item.target < data.reviewAll && (
                      <p data-testid="plan-review-sized" className="mt-1 note text-sm text-ink-soft">{t('plan.reviewSized', { n: item.target, total: data.reviewAll, minutes: budget })}</p>
                    )}
                    {/* the drill you need most, not the calendar's: say why (lib/skillRecord.ts leadDrills) */}
                    {why && (
                      <p data-testid="plan-why" className="mt-1 note text-sm text-ink-soft">
                        {why.tag ? t('plan.why.target', { tag: t(`tag.${why.tag}`), verb: t(`profile.verb.${verbOf(why.tag)}`), missed: why.missed, of: why.of })
                          : why.reason ? t('plan.why.said', { reason: t(`self.reason.${why.reason}`), missed: why.missed, of: why.of })
                          : t('plan.why.results', { missed: why.missed, of: why.of })}
                      </p>
                    )}
                    {item.kind === focus && plan.tags.length > 0 && (
                      <div className="mt-1 text-sm">
                        <span className="text-ink-soft">{t('plan.target')}</span>
                        <ul>
                          {plan.tags.map((tag) => (
                            <li key={tag}>
                              {t(`tag.${tag}`)}: <span className="tabular-nums">{t('plan.missed', { pct: Math.round((rates[tag].missed / rates[tag].available) * 100) })}</span>{' '}
                              <span className="text-ink-soft tabular-nums">{t('plan.chances', { missed: rates[tag].missed, count: rates[tag].available })}</span>
                              {/* a pattern trained in its own drill, not by these puzzles: send the player there */}
                              {TAG_DRILL[tag] && <>{' '}<Link className="relative link" href={trainHref(tag)!}>{t(`puzzles.${TAG_DRILL[tag]}`)}</Link></>}
                              {/* your top weakness, when it has a lesson (lib/lessons/lesson.ts) */}
                              {tag === plan.tags[0] && data.lesson && <>{' '}<Link data-testid="plan-lesson" className="relative link" href={`/learn/${data.lesson}`}>{t('learn.lesson.open')}</Link></>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </ScheduleRow>
                );
              })}
            </ol>
          </section>
          <PlanWeek days={week.days} today={week.today} sessions={week.sessions} target={week.target}
            rounds={plan.items.map((i, k) => ({ n: k + at, label: t(i.label ?? LABEL[i.kind], { event }), done: progress.done[i.kind], target: i.target }))} />
        </div>

        {/* the margin: the week target, the day's time and the events (U21), set as entry-form rows, always shown */}
        <section aria-labelledby="adjust-h" data-testid="plan-adjust" className="min-w-0 lg:col-span-4 max-lg:mt-8">
          <SectionHead id="adjust-h">{t('plan.adjust')}</SectionHead>
          <div className={`mt-2 ${SCHEDULE}`}>
            <div className={ROW_SETTING}>
              <p aria-hidden="true" className="font-bold">{t('plan.weekTarget')}</p>
              <Segmented className="mt-2" label={t('plan.weekTarget')} value={String(week.target)} onChange={(v) => pickWeek(Number(v) as WeekTarget)}
                options={WEEK_TARGETS.map((n) => ({ value: String(n), label: String(n) }))} />
              <p className="mt-2 note text-sm text-ink-soft">{t('plan.weekNote')}</p>
            </div>
            {data.level === 'strong' && (
              <div className={ROW_SETTING}>
                <p id="plan-days-h" className="font-bold">{t('plan.days')}</p>
                {/* seven columns on a phone, the weekday's first two letters shown (one letter is ambiguous: M D M D F S S)
                    and its short name kept as the button's name */}
                <div role="group" aria-labelledby="plan-days-h" aria-describedby="plan-days-note" data-testid="plan-days"
                  className={`mt-2 ${TRACK} max-sm:grid max-sm:grid-cols-7`}>
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                    <button key={d} type="button" aria-pressed={data.training.includes(d)} onClick={() => pickDay(d)}
                      className={`${optionClass(data.training.includes(d))} max-sm:px-0`}>
                      <span aria-hidden="true" className="sm:hidden">{weekday(d).replace('.', '').slice(0, 2)}</span>
                      <span className="max-sm:sr-only">{weekday(d)}</span>
                    </button>
                  ))}
                </div>
                <p id="plan-days-note" className="mt-2 note text-sm text-ink-soft">{t('plan.daysNote')}</p>
              </div>
            )}
            <div className={ROW_SETTING}>
              <p aria-hidden="true" className="font-bold">{t('plan.budget')}</p>
              {/* the narrow column has no room for five in a row: three and two, never one alone */}
              <Segmented className="mt-2 max-sm:[&>button]:px-2 max-sm:[&>button]:basis-[30%] lg:[&>button]:basis-[30%]" label={t('plan.budget')} value={String(budget)} onChange={(v) => pickBudget(Number(v) as Budget)}
                options={BUDGETS.map((n) => ({ value: String(n), label: t('plan.minutes', { n }) }))} />
            </div>
            {/* T19 tournament mode: the event, and how it shapes the plan */}
            <div className={ROW_SETTING}>
              <p className="font-bold">{t('tournament.title')}</p>
              <div className="mt-1"><TournamentLine tour={tournament} far /></div>
              <TournamentForm events={data.events} onChange={() => setTick((n) => n + 1)} />
            </div>
          </div>
          {/* V24: the plan is the lesson only; the season and the ledger ("Is your training working?") live on the profile */}
          <Link href="/profile" className="mt-2 inline-flex min-h-11 items-center link">{t('plan.toProfile')}</Link>
          <CoachTip area="plan" />
        </section>
      </div>
    </main>
  );
}
