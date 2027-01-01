import { TAG_THEMES, type Tag } from '@/lib/analysis/tags';
import type { EndgameType } from '@/lib/analysis/motifs';
import type { MsgKey, Vars } from '@/lib/i18n/t';
import { BUDGETS, type Budget } from '@/lib/settings';
import type { OpportunityRow } from '@/lib/types';

// 408, 409, 411: a session ends by the clock, not by a count of positions guessed beforehand. Each part has an equal
// share of the minutes; the part being played is the one whose share the clock is in.

export type PartKind = 'mistakes' | 'pattern' | 'opening' | 'ending' | 'think' | 'level' | 'memory';
/** One part of a session: what it trains and, in one line, why (only what your games show). */
export type Part = { kind: PartKind; themes?: string[]; tag?: Tag; end?: EndgameType; why: { key: MsgKey; vars?: Vars } };

const MIN = 60_000, MONTH = 30 * 86_400_000;
export const HASTY_MS = 5000;
export const ENDINGS: Record<EndgameType, string[]> = {
  pawn: ['pawnEndgame'], rook: ['rookEndgame'], minor: ['bishopEndgame', 'knightEndgame'], queen: ['queenEndgame'],
};

/** One part in 5 minutes, one more with each longer choice. */
export const partCount = (minutes: Budget) => BUDGETS.indexOf(minutes) + 1;

export type Clock = { minutes: Budget; extra: number /* minutes added at the end */ };
export const lengthMs = (c: Clock) => (c.minutes + c.extra) * MIN;
export const isOver = (ms: number, c: Clock) => ms >= lengthMs(c);
/** The part whose share of the minutes the clock is in; minutes added at the end start over with the first. */
export function partAt(ms: number, c: Clock, parts: number): number {
  const at = Math.floor((ms / (c.minutes * MIN)) * parts);
  return at < parts ? at : Math.floor((ms - c.minutes * MIN) / (5 * MIN)) % parts;
}

export type Known = {
  games: boolean; // some game has been gone through
  opps: OpportunityRow[];
  due: { own: number; missed: number; lines: number; left?: number /* the move you left a due line on */ };
  tags: Tag[]; // what to train now, first things first
  event?: boolean; // a tournament is near: openings first
};

/** The five parts of a session, first things first; a shorter one plays the first of them. */
export function partsOf({ games, opps, due, tags, event }: Known, now: number): Part[] {
  const level: Part = { kind: 'level', why: { key: 'plan.why.level' } };
  const memory: Part = { kind: 'memory', why: { key: 'plan.why.memory' } };
  const think: Part = { kind: 'think', why: { key: 'plan.why.think' } };
  const fork: Part = { kind: 'pattern', tag: 'missed_fork', themes: ['fork'], why: { key: 'plan.why.fork' } };
  const rook: Part = { kind: 'ending', end: 'rook', themes: ENDINGS.rook, why: { key: 'plan.why.ending' } };
  if (!games) return [level, fork, rook, memory, think];

  /** How often in the last month, else in all your games. */
  const seen = (is: (o: OpportunityRow) => boolean) => {
    const all = opps.filter(is), month = all.filter((o) => !o.undated && o.date > now - MONTH).length;
    return { count: month || all.length, key: month ? 'month' : 'all' } as const;
  };
  const patterns = tags.filter((g) => TAG_THEMES[g].length).map((tag): Part => {
    const n = seen((o) => o.missed.includes(tag));
    return { kind: 'pattern', tag, themes: TAG_THEMES[tag], why: n.count ? { key: `plan.why.missed.${n.key}`, vars: { count: n.count } } : { key: 'plan.why.pattern' } };
  });
  const [end, ends] = (Object.keys(ENDINGS) as EndgameType[]).map((e) => [e, seen((o) => o.bad && o.endgame === e)] as const)
    .sort((a, b) => Number(b[1].key === 'month') - Number(a[1].key === 'month') || b[1].count - a[1].count)[0];
  const hasty = seen((o) => o.bad && o.spentMs !== undefined && o.spentMs < HASTY_MS);
  const opening: Part | false = due.lines > 0 && { kind: 'opening', themes: ['opening'], why: due.left ? { key: 'plan.why.left', vars: { count: due.lines, move: due.left } } : { key: 'plan.why.lines', vars: { count: due.lines } } };

  return [
    event && opening,
    due.own + due.missed > 0 && { kind: 'mistakes', why: due.own ? { key: 'plan.why.own', vars: { count: due.own } } : { key: 'plan.why.again', vars: { count: due.missed } } },
    patterns[0],
    !event && opening,
    ends.count > 0 && { kind: 'ending', end, themes: ENDINGS[end], why: { key: `plan.why.ending.${ends.key}`, vars: { count: ends.count } } },
    hasty.count > 0 && { ...think, why: { key: `plan.why.hasty.${hasty.key}`, vars: { count: hasty.count } } },
    patterns[1], level, memory, hasty.count === 0 && think, patterns[2],
    ends.count === 0 && rook, !patterns.some((p) => p.tag === 'missed_fork') && fork, // few mistakes so far: always five
  ].filter((p): p is Part => !!p).slice(0, BUDGETS.length);
}
