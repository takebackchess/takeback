import { Chess, type Move } from 'chess.js';
import { moverWinPct, type Score } from '@/lib/analysis/classify';
import { IMPRECISE } from '@/lib/analysis/notes';
import type { AttemptRow } from '@/lib/types';
import { tryMove } from './line';

// Candidates first (Kotov): list 2–4 moves before calculating, then see which of the engine's top moves you never considered.
export const MIN_CANDS = 2;
export const MAX_CANDS = 4;
export const KINDS = ['quiet', 'retreat', 'backCapture', 'capture', 'check', 'pawn', 'king'] as const;
export type Kind = (typeof KINDS)[number];
export type Line = { uci: string; score: Score /* White's view */; pv?: string[] /* UCI, from uci on */ };
export type Missed = { uci: string; san: string; kinds: Kind[] };

export const uciOf = (m: Move) => m.from + m.to + (m.promotion ?? '');

/** What sort of move it is. Backward is towards the mover's own side; a backward capture is not also a capture. */
export function moveKinds(m: Move): Kind[] {
  const dr = Number(m.to[1]) - Number(m.from[1]);
  const back = m.color === 'w' ? dr < 0 : dr > 0;
  const check = /[+#]$/.test(m.san);
  const k = new Set<Kind>();
  if (m.captured) k.add(back ? 'backCapture' : 'capture');
  else {
    if (!check) k.add('quiet');
    if (back) k.add('retreat');
  }
  if (check) k.add('check');
  if (m.piece === 'p') k.add('pawn');
  if (m.piece === 'k') k.add('king');
  return KINDS.filter((x) => k.has(x));
}

/** `listed`: your candidates as UCI. `lines`: the engine's MultiPV, best first. Only engine moves about as good as the
 *  best (within IMPRECISE win %) count as missed: leaving out a worse move is no oversight. Undefined with no lines. */
export type Judged = { best: string /* SAN */; bestListed: boolean; missed: Missed[]; missedKinds: Kind[] };
export function judgeCandidates(fen: string, listed: string[], lines: Line[]): Judged | undefined {
  if (!lines.length) return undefined;
  const mover = new Chess(fen).turn();
  const top = moverWinPct(lines[0].score, mover);
  const missed = lines
    .filter((l, i) => !listed.includes(l.uci) && (i === 0 || top - moverWinPct(l.score, mover) < IMPRECISE))
    .flatMap((l) => { const m = tryMove(new Chess(fen), l.uci); return m ? [{ uci: l.uci, san: m.san, kinds: moveKinds(m) }] : []; });
  const best = tryMove(new Chess(fen), lines[0].uci)?.san ?? lines[0].uci;
  return { best, bestListed: listed.includes(lines[0].uci), missed, missedKinds: missed.flatMap((m) => m.kinds) };
}

/** Over attempts with a candidate list: how often the best move was on it (of those the engine judged), and the kinds of
 *  missed moves, most often missed first. */
export function candidateStats(attempts: AttemptRow[]): { n: number; judged: number; listed: number; kinds: [Kind, number][] } {
  const xs = attempts.filter((a) => a.cands);
  const judged = xs.filter((a) => a.bestListed !== undefined);
  const count = new Map<Kind, number>();
  for (const a of xs) for (const k of a.missedKinds ?? []) if ((KINDS as readonly string[]).includes(k)) count.set(k as Kind, (count.get(k as Kind) ?? 0) + 1);
  return { n: xs.length, judged: judged.length, listed: judged.filter((a) => a.bestListed).length,
    kinds: [...count].sort((a, b) => b[1] - a[1] || KINDS.indexOf(a[0]) - KINDS.indexOf(b[0])) };
}
