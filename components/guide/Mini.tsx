import type { ReactNode } from 'react';
import { PIECES, type PieceCode } from '@/lib/art/pieces';
import type { WeekId } from '@/lib/firstWeek';

// A small picture of each feature, drawn from the parts its real screen has: the board and its pieces (legal
// positions), the ruled sheet, the red pen, the time bars. Only notation and figures as text, so one drawing serves
// every language; decorative, the words stand beside it.
type Sq = `${'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g' | 'h'}${number}`;
const INK = 'var(--ink)', SOFT = 'var(--rule-strong)', RED = 'var(--danger)', SHEET = 'var(--surface)';

function Board({ fen, x, y, s, last = [], arrow, children }: { fen: string; x: number; y: number; s: number; last?: Sq[]; arrow?: [Sq, Sq][]; children?: (at: (q: Sq) => [number, number]) => ReactNode }) {
  const q = s / 8;
  const at = (sq: Sq): [number, number] => [x + (sq.charCodeAt(0) - 97 + 0.5) * q, y + (8 - Number(sq[1]) + 0.5) * q];
  const dark = Array.from({ length: 64 }, (_, i) => [i % 8, i >> 3]).filter(([f, r]) => (f + r) % 2).map(([f, r]) => `M${x + f * q} ${y + r * q}h${q}v${q}h${-q}Z`).join('');
  const men = fen.split('/').flatMap((row, r) => {
    let f = 0;
    return [...row].flatMap((c) => {
      if (/\d/.test(c)) { f += Number(c); return []; }
      return [{ code: `${c === c.toUpperCase() ? 'w' : 'b'}${c.toUpperCase()}` as PieceCode, x: x + f++ * q, y: y + r * q }];
    });
  });
  return (
    <g>
      <rect x={x} y={y} width={s} height={s} fill="var(--sq-light)" />
      <path d={dark} fill="var(--sq-dark)" />
      {last.map((sq) => { const [cx, cy] = at(sq); return <rect key={sq} x={cx - q / 2} y={cy - q / 2} width={q} height={q} fill="var(--now)" />; })}
      {men.map((m) => <image key={`${m.x},${m.y}`} href={PIECES[m.code]} x={m.x} y={m.y} width={q} height={q} />)}
      {arrow?.map(([a, b]) => <Arrow key={a + b} from={at(a)} to={at(b)} />)}
      {children?.(at)}
      <rect x={x} y={y} width={s} height={s} fill="none" stroke={INK} strokeWidth="1.500" />
    </g>
  );
}

/** Dark in both schemes, as on the real board: it lies on the squares. */
function Arrow({ from: [x1, y1], to: [x2, y2] }: { from: [number, number]; to: [number, number] }) {
  const a = Math.atan2(y2 - y1, x2 - x1), tip = 8, [bx, by] = [x2 - Math.cos(a) * tip, y2 - Math.sin(a) * tip];
  const side = (d: number) => `${(bx + Math.sin(a) * d).toFixed(1)} ${(by - Math.cos(a) * d).toFixed(1)}`;
  return <g fill="var(--on-now)" stroke="var(--on-now)"><path d={`M${x1} ${y1}L${bx.toFixed(1)} ${by.toFixed(1)}`} strokeWidth="3" /><path d={`M${side(5)}L${x2} ${y2}L${side(-5)}Z`} stroke="none" /></g>;
}

const Ring = ({ x, y, rx, ry }: { x: number; y: number; rx: number; ry: number }) => (
  <path d={`M${x + rx * 0.5} ${y - ry}C${x - rx * 1.2} ${y - ry * 1.3} ${x - rx * 1.4} ${y + ry} ${x} ${y + ry}S${x + rx * 1.500} ${y - ry * 0.6} ${x - rx * 0.3} ${y - ry * 1.1}`} fill="none" stroke={RED} strokeWidth="2.200" strokeLinecap="round" />
);
const Lines = ({ d, w = 3 }: { d: string; w?: number }) => <path d={d} fill="none" stroke={SOFT} strokeWidth={w} />;
const Fig = ({ x, y, size, children, fill = INK }: { x: number; y: number; size: number; children: string; fill?: string }) => (
  <text x={x} y={y} textAnchor="middle" fill={fill} className="font-num" fontSize={size} fontWeight="700">{children}</text>
);
/** A row of result cells, as the session's. */
const Cells = ({ x, y, of, w = 22, h = 24 }: { x: number; y: number; of: string; w?: number; h?: number }) => (
  <g>{[...of].map((c, i) => (
    <g key={i}>
      <rect x={x + i * w} y={y} width={w} height={h} fill={SHEET} stroke={INK} strokeWidth="1.500" />
      {c !== ' ' && <Fig x={x + (i + 0.5) * w} y={y + h * 0.78} size={h * 0.8} fill={c === '0' ? RED : INK}>{c}</Fig>}
    </g>
  ))}</g>
);

const FORK = 'r3k2r/1pN2ppp/p7/8/8/8/PP3PPP/3R2K1'; // the landing page's example, solved: Nc7+
const TRAP = 'r1bqkbnr/pppp1ppp/8/4N3/2BnP3/8/PPPP1PPP/RNBQK2R'; // 4.Nxe5, and Black has Qg5
const SPANISH = 'r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R';
const MIDDLE = 'r2q1rk1/pp2bppp/2n1bn2/3p4/3N4/2N1B3/PP2BPPP/R2Q1RK1';

export type MiniId = WeekId | 'better';
const DRAW: Record<MiniId, ReactNode> = {
  // the games sheet: a result, the opponent, the date
  games: (
    <g>
      <path d="M20 16H220M20 136H220" stroke={INK} strokeWidth="2" />
      {['1', '0', '½', '1'].map((r, i) => (
        <g key={i}>
          <Fig x={38} y={39 + i * 30} size={25} fill={r === '0' ? RED : INK}>{r}</Fig>
          <Lines d={`M62 ${31 + i * 30}h${[70, 52, 84, 60][i]}M186 ${31 + i * 30}h30`} />
          {i < 3 && <path d={`M20 ${46 + i * 30}H220`} stroke="var(--rule)" strokeWidth="1" />}
        </g>
      ))}
    </g>
  ),
  // a game's review: the board, and the move that turned it ringed in the list
  review: (
    <g>
      <Board fen={TRAP} x={10} y={10} s={130} last={['f3', 'e5']} arrow={[['d8', 'g5']]} />
      <Lines d="M160 28h26M196 28h26M160 50h26M196 50h26M160 72h26M196 72h26M196 98h26M160 124h26M196 124h26" />
      <Lines d="M160 98h26" />
      <Ring x={173} y={98} rx={18} ry={10} />
    </g>
  ),
  // the same position asked again, each time after a longer wait
  due: (
    <g>
      <rect x={24} y={10} width={82} height={82} fill={SHEET} stroke={INK} strokeWidth="1.500" />
      <rect x={17} y={17} width={82} height={82} fill={SHEET} stroke={INK} strokeWidth="1.500" />
      <Board fen={FORK.replace('1pN2ppp', '1p3ppp').replace('p7/8', 'p7/3N4')} x={10} y={24} s={82} />
      <Fig x={160} y={84} size={74}>?</Fig>
      <path d="M10 138H230" stroke={INK} strokeWidth="2" />
      <path d="M12 138q5-10 10 0q11-20 22 0q24-34 48 0q52-50 104 0" fill="none" stroke={INK} strokeWidth="2" />
      {[12, 22, 44, 92, 196].map((x) => <path key={x} d={`M${x} 133v10`} stroke={INK} strokeWidth="2" />)}
    </g>
  ),
  targeted: (
    <g>
      <Board fen={FORK} x={10} y={10} s={130} last={['d5', 'c7']} arrow={[['c7', 'e8'], ['c7', 'a8']]} />
      <Cells x={158} y={22} of="0" /><Cells x={158} y={62} of="0" /><Cells x={158} y={102} of="1" />
      <Lines d="M190 34h38M190 74h28M190 114h34" />
    </g>
  ),
  // a lesson's steps, with less help at each
  lesson: (
    <g>
      <path d="M20 14H220M20 138H220" stroke={INK} strokeWidth="2" />
      {[150, 116, 84, 52].map((w, i) => (
        <g key={i}>
          <Fig x={36} y={39 + i * 31} size={25}>{String(i + 1)}</Fig>
          <Lines d={`M58 ${31 + i * 31}h${w}`} w={i ? 3 : 9} />
          {i < 3 && <path d={`M20 ${45 + i * 31}H220`} stroke="var(--rule)" strokeWidth="1" />}
        </g>
      ))}
    </g>
  ),
  // the page with everything on it, then the board alone
  focus: (
    <g>
      <rect x={8} y={34} width={82} height={82} fill={SHEET} stroke={SOFT} strokeWidth="1.500" />
      <path d="M8 34h82v9H8Z" fill={SOFT} />
      <Board fen={MIDDLE} x={14} y={52} s={40} />
      <Lines d="M60 54h24M60 62h18M60 70h22M60 84h24M60 92h14M14 104h70" w={2.500} />
      <path d="M97 75h12m-5-5 5 5-5 5" fill="none" stroke={INK} strokeWidth="2" />
      <Board fen={MIDDLE} x={118} y={18} s={114} />
    </g>
  ),
  opening: (
    <g>
      <Board fen={SPANISH} x={10} y={10} s={130} last={['f1', 'b5']} arrow={[['b5', 'c6'], ['f3', 'e5']]} />
      <Fig x={166} y={36} size={20}>1</Fig><Fig x={166} y={66} size={20}>2</Fig><Fig x={166} y={96} size={20}>3</Fig>
      <Lines d="M180 30h20M208 30h20M180 60h20M208 60h20M180 90h20" />
      <path d="M156 110H230" stroke={INK} strokeWidth="2" /><Lines d="M156 122h72M156 132h50" w={2.500} />
    </g>
  ),
  // the time each move took; the red one was rushed
  thinking: (
    <g>
      <path d="M14 126H226" stroke={INK} strokeWidth="2" />
      {[30, 46, 24, 62, 88, 9, 54, 38, 104, 44, 70].map((h, i) => <rect key={i} x={20 + i * 19} y={125 - h} width={12} height={h} fill={i === 5 ? RED : INK} />)}
      <Ring x={121} y={117} rx={13} ry={16} />
    </g>
  ),
  // which move would you play?
  masters: (
    <g>
      <Board fen={MIDDLE} x={10} y={10} s={130} arrow={[['d4', 'e6'], ['d4', 'c6'], ['d1', 'b3']]} />
      <Fig x={190} y={92} size={92}>?</Fig>
      <Lines d="M162 116h58M162 128h40" />
    </g>
  ),
  // an empty board, one square named
  blindfold: (
    <g>
      <Board fen="8/8/8/8/8/8/8/8" x={10} y={10} s={130}>
        {(at) => { const [x, y] = at('e4'); return <rect x={x - 8} y={y - 8} width="16" height="16" fill="none" stroke="var(--on-now)" strokeWidth="2.500" strokeDasharray="4 3" />; }}
      </Board>
      <Fig x={190} y={94} size={68}>e4</Fig>
    </g>
  ),
  // the same pattern, game after game: missed at first, handled later
  better: (
    <g>
      <Cells x={21} y={26} of="001011" w={33} h={36} />
      <Cells x={21} y={88} of="010111" w={33} h={36} />
    </g>
  ),
};

export const Mini = ({ id, className = '' }: { id: MiniId; className?: string }) => (
  <svg viewBox="0 0 240 150" aria-hidden="true" focusable="false" data-mini={id} className={`block ${className}`.trim()}>{DRAW[id]}</svg>
);
