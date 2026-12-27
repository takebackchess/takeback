import type { Square } from 'chess.js';
import type { PieceChar, Placement, Source } from './positions';
import type { T } from '@/lib/i18n/t';
import type { Locale } from '@/lib/i18n/config';
import { latinSquares, pieceFromLocal } from '@/lib/play/notation';

export type Diff = {
  correct: Square[];
  wrongPiece: { square: Square; want: PieceChar; got: PieceChar }[];
  missing: { square: Square; want: PieceChar }[];
  extra: { square: Square; got: PieceChar }[];
  accuracy: number;
};
export type Setting = { pieces: number; seconds: 0 | 3 | 5 | 10 | 30; source: Source };

const CLEAR = /^-([a-h][1-8])$/;
const PLACE = /^([KQRBNPkqrbnp])?([a-h][1-8])$/;

export function applyTyped(
  p: Placement,
  text: string,
  locale: Locale = 'en',
): { ok: true; placement: Placement } | { ok: false; bad: string[] } {
  const tokens = text.split(/[\s,]+/).filter(Boolean);
  const next: Placement = { ...p };
  const bad: string[] = [];
  for (const raw of tokens) {
    // the page language's letter (Sf3, sf6, Крe1) as the English one; its case is the colour
    const t = raw.replace(/.[1-8]$/, (sq) => latinSquares(sq, locale)).replace(/^\p{L}{1,2}?(?=[a-h][1-8]$)/u, (l) => pieceFromLocal(l, locale));
    let m: RegExpMatchArray | null;
    if ((m = t.match(CLEAR))) delete next[m[1] as Square];
    else if ((m = t.match(PLACE))) next[m[2] as Square] = (m[1] ?? 'P') as PieceChar;
    else bad.push(raw);
  }
  return bad.length ? { ok: false, bad } : { ok: true, placement: next };
}

// File-major order: a1, a2 .. a8, b1 .. h8.
const sortSq = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function score(target: Placement, answer: Placement): Diff {
  const squares = [...new Set([...Object.keys(target), ...Object.keys(answer)])].sort(sortSq) as Square[];
  const d: Diff = { correct: [], wrongPiece: [], missing: [], extra: [], accuracy: 0 };
  for (const square of squares) {
    const want = target[square], got = answer[square];
    if (want && got) {
      if (want === got) d.correct.push(square);
      else d.wrongPiece.push({ square, want, got });
    } else if (want) d.missing.push({ square, want });
    else if (got) d.extra.push({ square, got });
  }
  const denom = d.correct.length + d.wrongPiece.length + d.missing.length + d.extra.length;
  d.accuracy = denom === 0 ? 100 : Math.round((100 * d.correct.length) / denom);
  return d;
}

export const words = (c: PieceChar, t: T) => t(`memory.piece.${c}`);

export function diffText(d: Diff, t: T): string {
  const parts: string[] = [];
  if (d.missing.length) parts.push(t('memory.diff.missing', { list: d.missing.map((m) => `${words(m.want, t)} ${m.square}`).join(', ') }));
  for (const w of d.wrongPiece) {
    parts.push(t('memory.diff.wrong', { square: w.square, got: words(w.got, t), want: words(w.want, t) }));
  }
  if (d.extra.length) parts.push(t('memory.diff.extra', { list: d.extra.map((e) => `${words(e.got, t)} ${e.square}`).join(', ') }));
  return parts.length ? parts.join(' ') : t('memory.diff.allRight');
}

const STEPS = [30, 10, 5, 3] as const;

export function nextSetting(s: Setting, accuracy: number): Setting {
  if (accuracy >= 90) {
    if (s.pieces < 32) return { ...s, pieces: Math.min(32, s.pieces + 2) };
    const seconds = s.seconds === 0 ? 30 : STEPS[Math.min(STEPS.indexOf(s.seconds as 30) + 1, 3)];
    return { ...s, seconds };
  }
  if (accuracy < 60) return { ...s, pieces: Math.max(2, s.pieces - 2) };
  return s;
}
