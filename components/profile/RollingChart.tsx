'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { TAGS, type Tag } from '@/lib/analysis/tags';
import type { OpportunityRow } from '@/lib/types';
import { blocks, rolling, WINDOW } from '@/lib/rolling';
import { Field } from '@/components/ui';
import { useFormat, useT } from '@/components/i18n/I18nProvider';
import { COL_HEAD, ROW_FIGURE, Sheet } from '@/components/ui/Sheet';

const H = 240, L = 44, R = 12, T = 12, B = 48;
const MAX_W = 672; // max-w-2xl

// V17: a pattern's miss rate over each run of WINDOW games with it, by game number, its 80% range as the band. Weekly
// buckets never fill at a few games a month, and at high volume this window is the one the training ledger judges on.
export default function RollingChart({ opps, starts = {} }: { opps: OpportunityRow[]; starts?: Partial<Record<Tag, number>> }) {
  // the first pattern with a window's worth of games opens, so the chart isn't empty while another one has a line
  const [picked, setTag] = useState<Tag>();
  const first = useMemo(() => TAGS.find((x) => rolling(opps, x).length > 0) ?? 'hung_piece', [opps]); // not on every resize
  const tag = picked ?? first;
  // drawn at the width it is shown at (one unit a pixel), so its 12px labels stay 12px on a phone
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(600);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => { const w = Math.min(MAX_W, Math.round(e.contentRect.width)); if (w > 0) setW(w); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const descId = useId();
  const t = useT();
  const fmt = useFormat();
  const label = t(`tag.${tag}`);
  const pts = rolling(opps, tag);
  const rated = (p: (typeof pts)[number]) => `${fmt.percent(p.rate.missed / p.rate.available)} (${fmt.percentRange(...p.range)})`;
  const max = Math.ceil(Math.max(0.1, ...pts.map((p) => p.range[1])) * 10) / 10;
  const x = (i: number) => L + (i * (W - L - R)) / Math.max(1, pts.length - 1);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const start = starts[tag];
  // the marker sits on the first game played once training began (the left edge if that came before the first point)
  const after = start === undefined ? -1 : pts.findIndex((p) => p.date >= start);
  const markX = start === undefined || !pts.length ? undefined : after === -1 ? W - R : x(after);
  const ticks = [...new Set([0, Math.floor((pts.length - 1) / 2), pts.length - 1])];
  const last = pts[pts.length - 1];
  return (
    <div ref={box} className="space-y-3">
      <div className="max-w-xs">
        <Field label={t('profile.pattern')}>
          <select value={tag} onChange={(e) => setTag(e.target.value as Tag)}>
            {TAGS.map((x) => <option key={x} value={x}>{t(`tag.${x}`)}</option>)}
          </select>
        </Field>
      </div>
      {!last ? <p>{t('profile.rolling.needs', { n: WINDOW })}</p> : <>
        <p className="max-w-prose text-ink-soft">{t('profile.rolling.lead', { n: WINDOW })}</p>
        {start !== undefined && <p id={descId} className="note text-sm text-ink-soft">{t('profile.rolling.startedOn', { date: fmt.day(start) })}</p>}
        {/* the game axis runs left to right in every locale, like the eval graph */}
        <svg direction="ltr" viewBox={`0 0 ${W} ${H}`} role="img" className="w-full max-w-2xl bg-surface text-accent"
          aria-label={t('profile.rolling.label', { tag: label, n: WINDOW, from: pts[0].game, to: last.game, rate: rated(last) })}
          aria-describedby={start !== undefined ? descId : undefined}>
          {[0, max / 2, max].map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="currentColor" strokeOpacity={0.2} />
              <text x={L - 6} y={y(v) + 4} textAnchor="end" fontSize="12" className="fill-ink-soft">{Math.round(v * 100)}%</text>
            </g>
          ))}
          <polygon fill="currentColor" fillOpacity={0.15}
            points={[...pts.map((p, i) => `${x(i)},${y(p.range[1])}`), ...pts.map((p, i) => `${x(i)},${y(p.range[0])}`).reverse()].join(' ')} />
          {markX !== undefined && (
            <g className="text-ink-soft">
              <line x1={markX} x2={markX} y1={T} y2={H - B} stroke="currentColor" strokeWidth={1.5} strokeDasharray="5 4" />
              <text x={markX + (markX > W / 2 ? -6 : 6)} y={T + 12} textAnchor={markX > W / 2 ? 'end' : 'start'} fontSize="12" fill="currentColor">{t('profile.started')}</text>
            </g>
          )}
          <polyline fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" points={pts.map((p, i) => `${x(i)},${y(p.rate.missed / p.rate.available)}`).join(' ')} />
          <circle cx={x(pts.length - 1)} cy={y(last.rate.missed / last.rate.available)} r={4} fill="currentColor" className="stroke-paper" strokeWidth={2} />
          {ticks.map((i) => {
            const anchor = ticks.length > 1 && i === pts.length - 1 ? 'end' : i === 0 ? 'start' : 'middle';
            return (
              <text key={i} x={x(i)} y={H - B + 18} textAnchor={anchor} fontSize="12" className="fill-ink-soft">
                <tspan x={x(i)}>{t('profile.rolling.game', { n: pts[i].game })}</tspan>
                <tspan x={x(i)} dy={16}>{fmt.day(pts[i].date)}</tspan>
              </text>
            );
          })}
        </svg>
      </>}
      {last && (
        <div className="overflow-x-auto">
          <Sheet className="text-start">
            <caption className="sr-only">{t('profile.rolling.caption', { tag: label, n: WINDOW })}</caption>
            <thead><tr>
              {[t('profile.rolling.games'), t('profile.rolling.lastGame'), t('profile.missedChances'), t('profile.rate')].map((h, i) =>
                <th key={h} scope="col" className={`${COL_HEAD} ${i > 1 ? 'text-end' : 'text-start'}`}>{h}</th>)}
            </tr></thead>
            <tbody>
              {blocks(pts).map((p) => (
                <tr key={p.game}>
                  <th scope="row" className={`${ROW_FIGURE} text-start whitespace-nowrap py-2 ps-0 pe-3 font-normal!`}><bdi>{p.game - WINDOW + 1}–{p.game}</bdi></th>
                  <td className="whitespace-nowrap px-3 py-3">{fmt.day(p.date)}</td>
                  <td className={`${ROW_FIGURE} px-3 py-2 text-end font-normal!`}>{p.rate.missed} / {p.rate.available}</td>
                  <td className={`${ROW_FIGURE} whitespace-nowrap py-2 ps-3 pe-0 text-end`}>{fmt.percent(p.rate.missed / p.rate.available)}
                    <span className="block font-sans text-sm font-normal text-ink-soft"><bdi>{fmt.percentRange(...p.range)}</bdi></span></td>
                </tr>
              ))}
            </tbody>
          </Sheet>
        </div>
      )}
    </div>
  );
}
