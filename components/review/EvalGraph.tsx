import type { MoveRow, MoveClass } from '@/lib/types';
import { useT } from '@/components/i18n/I18nProvider';
import { CHIP, GLYPH, MARK } from './classes';

type Bad = 'inaccuracy' | 'mistake' | 'blunder' | 'missedWin';

const SHAPE = {
  ring: <circle cx="6" cy="6" r="3.5" />,
  dot: <circle cx="6" cy="6" r="4" />,
  cross: <path d="M2.5 2.5l7 7m0-7l-7 7" />,
  triangle: <path d="M6 1.5 10.5 10h-9z" />,
};

// A mistake's marker: told apart by shape, in ink, the blunder's cross in the spot red. A surface halo keeps it
// readable over the curve and Black's tint; the ring and triangle stay hollow.
function Marker({ cls }: { cls: MoveClass }) {
  const kind = MARK[cls]!;
  const ink = cls === 'blunder' ? 'var(--danger)' : 'var(--ink)';
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 overflow-visible">
      <g fill="var(--surface)" stroke="var(--surface)" strokeWidth={4} strokeLinejoin="round">{SHAPE[kind]}</g>
      <g fill={kind === 'dot' ? ink : 'none'} stroke={ink} strokeWidth={kind === 'cross' ? 2 : 1.5} strokeLinejoin="round" strokeLinecap="round">{SHAPE[kind]}</g>
    </svg>
  );
}

// wins[i] = white win% after ply i (wins[0] = start position)
// White's share light and Black's dark in both editions (globals.css).
export default function EvalGraph({ wins, moves, ply, onSelect }: {
  wins: number[]; moves: MoveRow[]; ply: number; onSelect: (ply: number) => void;
}) {
  const n = wins.length - 1;
  const t = useT();
  const pct = (i: number) => (n === 0 ? 0 : (i / n) * 100);
  const counts: Record<string, number> = {};
  for (const m of moves) if (m.cls && MARK[m.cls]) counts[m.cls] = (counts[m.cls] ?? 0) + 1;
  const label = t('review.graph', { count: n }) +
    (Object.keys(counts).length ? Object.entries(counts).map(([c, k]) => t('review.graphCount', { count: k, label: t(`cls.${c as Bad}`) })).join(', ') : t('review.noMistakes'));
  const curve = wins.map((w, i) => `${i},${100 - w}`).join(' ');
  return (
    <>
      <div dir="ltr" role="img" aria-label={label} className="eval-ground h-28 w-full cursor-pointer border border-rule"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onSelect(Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n))));
        }}>
        <svg viewBox={`0 0 ${n} 100`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
          <polygon fill="var(--eval-white)" points={`0,100 ${curve} ${n},100`} />
          <polyline fill="none" stroke="var(--ink)" strokeWidth={1.5} points={curve} vectorEffect="non-scaling-stroke" />
          <line x1={0} x2={n} y1={50} y2={50} stroke="var(--ink-soft)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
          <line x1={ply} x2={ply} y1={0} y2={100} stroke="var(--surface)" strokeWidth={4} vectorEffect="non-scaling-stroke" />
          <line data-testid="graph-cursor" x1={ply} x2={ply} y1={0} y2={100} stroke="var(--ink)" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        </svg>
        {moves.map((m) => m.cls && MARK[m.cls] && (
          <span key={m.ply} data-testid="graph-dot" data-ply={m.ply} data-cls={m.cls}
            className="pointer-events-none absolute flex -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${pct(m.ply)}%`, top: `${100 - wins[m.ply]}%` }}><Marker cls={m.cls} /></span>
        ))}
      </div>
      {/* the key to the shapes, with the glyph and the name, so nothing rests on the marker alone */}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-soft">
        {(Object.keys(MARK) as Bad[]).map((c) => (
          <li key={c} className="flex items-center gap-1.5">
            <Marker cls={c} /><span aria-hidden="true" className={`rounded-sm px-1 font-bold ${CHIP[c]}`}>{GLYPH[c]}</span>{t(`cls.${c}`)}
          </li>
        ))}
      </ul>
    </>
  );
}
