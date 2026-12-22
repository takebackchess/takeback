'use client';

import { useState } from 'react';
import type { PuzzleRunRow } from '@/lib/types';
import { dailyBests } from '@/lib/puzzles/runs/progress';
import { Field } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { COL_HEAD, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';

const MODES = ['storm', 'streak', 'race'] as const;
const W = 600, H = 220, L = 44, R = 12, T = 12, B = 28;

// `runs`: at least one. Speed-run scores over time, drawn like the weekly chart: each day's best per mode, with the same numbers as a table.
export default function RunChart({ runs }: { runs: PuzzleRunRow[] }) {
  const t = useT();
  const fmt = useFormat();
  // the mode played last comes up first
  const [mode, setMode] = useState<PuzzleRunRow['mode']>(() => [...runs].sort((a, b) => b.at - a.at)[0]?.mode ?? 'storm');
  const name = t(`puzzles.runName.${mode}`);
  const days = dailyBests(runs, mode);
  const day = (k: string) => { const [y, m, d] = k.split('-').map(Number); return fmt.day(new Date(y, m - 1, d)); };
  const max = Math.max(1, ...days.map((d) => d.best));
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, days.length - 1);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  return (
    <div className="space-y-4">
      <p className="max-w-[40rem] text-sm text-ink-soft">{t('profile.runs.lead')}</p>
      <div className="max-w-xs">
        <Field label={t('profile.runs.mode')}>
          <select value={mode} onChange={(e) => setMode(e.target.value as PuzzleRunRow['mode'])}>
            {MODES.map((m) => <option key={m} value={m}>{t(`puzzles.runName.${m}`)}</option>)}
          </select>
        </Field>
      </div>
      {days.length >= 2 ? (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={t('profile.runs.chartLabel', { mode: name })} className="w-full max-w-[40rem] text-accent">
          {[...new Set([0, Math.round(max / 2), max])].map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.2} />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="12" className="fill-ink-soft">{v}</text>
            </g>
          ))}
          <polyline fill="none" stroke="currentColor" strokeWidth={2} points={days.map((d, i) => `${x(i)},${y(d.best)}`).join(' ')} />
          {days.map((d, i) => (
            <circle key={d.day} cx={x(i)} cy={y(d.best)} r={4} fill="currentColor" className="stroke-paper" strokeWidth={2}>
              <title>{`${day(d.day)}: ${d.best}`}</title>
            </circle>
          ))}
          <text x={L} y={H - 8} fontSize="12" className="fill-ink-soft">{day(days[0].day)}</text>
          <text x={W - R} y={H - 8} textAnchor="end" fontSize="12" className="fill-ink-soft">{day(days[days.length - 1].day)}</text>
        </svg>
      ) : days.length > 0 && <p>{t('profile.runs.wait')}</p>}
      <div className="overflow-x-auto">
        <Sheet className="max-w-[40rem] text-start">
          <caption className="sr-only">{t('profile.runs.caption', { mode: name })}</caption>
          <thead><tr>
            {[t('profile.runs.day'), t('profile.runs.count'), t('profile.runs.best')].map((h, i) => <th key={h} scope="col" className={`${COL_HEAD} ${i ? 'text-end' : 'text-start'}`}>{h}</th>)}
          </tr></thead>
          <tbody>
            {days.length === 0 && <tr><td colSpan={3} className="py-3 text-ink-soft">{t('profile.runs.noMode')}</td></tr>}
            {/* newest first: the latest days are the ones you look for */}
            {[...days].reverse().map((d) => (
              <tr key={d.day}>
                <th scope="row" className="text-start whitespace-nowrap py-3 pe-3 font-normal">{day(d.day)}</th>
                <td className={`${ROW_FIGURE} px-3 py-2 text-end font-normal!`}>{d.runs}</td>
                <td className={`${ROW_FIGURE} py-2 ps-3 pe-0 text-end`}>{d.best}</td>
              </tr>
            ))}
          </tbody>
        </Sheet>
      </div>
    </div>
  );
}
