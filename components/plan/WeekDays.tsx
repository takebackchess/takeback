'use client';

import { useEffect, useState } from 'react';
import { useLocale, useT } from '@/components/i18n/I18nProvider';
import { T } from '@/components/i18n/T';
import { waitingBy } from '@/lib/plan/session';
import { dayKey } from '@/lib/plan/day';
import { loadWeekDays, type WeekPlan } from '@/lib/plan/week';
import { getTrainingDays, setTrainingDays } from '@/lib/settings';

const ALL = [1, 2, 3, 4, 5, 6, 7];

export async function loadWeekPlan(now = Date.now()): Promise<WeekPlan> {
  const [{ days }, chosen] = await Promise.all([loadWeekDays(now), getTrainingDays()]);
  const today = days.findIndex((d) => d.day === dayKey(now)) + 1;
  return { ms: days.map((d) => d.ms), today, training: chosen.length ? chosen : ALL };
}

/** Monday to Sunday as seven buttons: what was done, today, and the days to come, each pressed on or off. */
export function WeekDays({ onChange }: { onChange?: (week: WeekPlan) => void }) {
  const t = useT(), locale = useLocale();
  const [data, setData] = useState<WeekPlan>(), [due, setDue] = useState<{ day: number } & Awaited<ReturnType<typeof waitingBy>>>();
  useEffect(() => {
    let alive = true;
    loadWeekPlan().then((d) => { if (alive) setData(d); }, () => {}); // the rest of the page says when storage fails
    return () => { alive = false; };
  }, []);

  const today = data?.today ?? 0, coming = data && ALL.find((d) => d > today && data.training.includes(d));
  useEffect(() => {
    if (!coming) return;
    let alive = true;
    const x = new Date(), end = new Date(x.getFullYear(), x.getMonth(), x.getDate() + coming - today + 1).getTime() - 1;
    waitingBy(end).then((w) => { if (alive) setDue({ day: coming, ...w }); }, () => {});
    return () => { alive = false; };
  }, [coming, today]);

  const name = (d: number, weekday: 'short' | 'long') => new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : locale, { weekday, timeZone: 'UTC' }).format(Date.UTC(2024, 0, d));
  const toggle = (d: number) => {
    if (!data) return;
    const on = data.training.includes(d), next = ALL.filter((x) => (x === d ? !on : data.training.includes(x)));
    if (!next.length) return; // none stored means every day: the last one stays
    setData({ ...data, training: next });
    onChange?.({ ...data, training: next });
    setTrainingDays(next.length === 7 ? [] : next).catch(() => {});
  };
  const what = due && due.day === coming && (['mistakes', 'lines', 'others'] as const).flatMap((k) => (due[k] ? [t(`plan.next.${k}`, { count: due[k] })] : []));

  return (
    <div data-testid="plan-week" className="min-h-38">
      {data && (
        <>
          <ul className="c-week">
            {ALL.map((d) => {
              const count = Math.floor(data.ms[d - 1] / 60_000), past = d < data.today, on = data.training.includes(d), day = name(d, 'long');
              return (
                <li key={d} data-day={count ? 'done' : past ? 'none' : on ? 'train' : 'rest'}>
                  <button type="button" disabled={past || (count > 0 && d === data.today)} aria-current={d === data.today ? 'date' : undefined} onClick={() => toggle(d)}
                    aria-label={count ? t('plan.day.done', { day, count }) : t(`plan.day.${past ? 'none' : on ? 'trains' : 'rests'}`, { day })}>
                    <b>{d === data.today ? t('plan.day.today') : name(d, 'short')}</b>
                    <span>{count ? t('plan.day.min', { minutes: count }) : past ? '–' : t(on ? 'plan.day.train' : 'plan.day.rest')}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p>{coming
            ? what && <T k={what.length ? 'plan.next.due' : 'plan.next.nothing'} vars={{ day: name(coming, 'long'), what: new Intl.ListFormat(locale).format(what) }} components={{ b: (s) => <b>{s}</b> }} />
            : t('plan.next.none')}</p>
          <p className="text-ink-soft">{t('plan.day.press')}</p>
        </>
      )}
    </div>
  );
}
