import type { DueItem } from '@/lib/plan/due';

// D12 (docs/design/d12-one-position.md): the home page's session, the first positions of the review queue.

export const SESSION_SIZE = 8;
export const SESSION_KEY = 'blindspot:session';
export const RULE_KEY = 'blindspot:rule';

/** One position on the puzzle board; play-outs and endgames hand off to their own pages and stay in the queue. */
const ON_BOARD = new Set<DueItem['kind']>(['cards', 'lines', 'critical', 'missed']);
export const pickSession = (queue: DueItem[], left = SESSION_SIZE): DueItem[] =>
  queue.filter((i) => ON_BOARD.has(i.kind)).slice(0, Math.max(0, left));
/** A position's name in the session, the same on its first try and its retry. */
export const itemKey = (i: Pick<DueItem, 'kind' | 'id'>) => `${i.kind}:${i.id}`;

// shortcut: absolute thresholds, so every bullet move reads as rushed; use lib/clock.ts fast() (a share of the clock) if that bothers players
export const RUSHED_MS = 10_000;
const LONG_MS = 60_000;
export type Pace = 'rushed' | 'long';
/** How the game move was played: in a hurry, or after a long think that still went wrong. */
export const paceOf = (spentMs: number | undefined): Pace | undefined =>
  spentMs === undefined ? undefined : spentMs < RUSHED_MS ? 'rushed' : spentMs >= LONG_MS ? 'long' : undefined;

/** What a missed move was overlooked for, as the player says it. */
export const OVERLOOKED = ['unseen', 'reply', 'loose', 'order'] as const;
export type Overlooked = (typeof OVERLOOKED)[number];
/** One position played: time now, time in the game, and a retry of a miss (which counts for nothing but the relearning).
 *  `key`: the position (itemKey); `item`: kept on a first-try miss, so its retry survives a reload. */
export type Done = { ms: number; gameMs?: number; solved: boolean; retry?: true; why?: Overlooked; tag?: string; key?: string; item?: DueItem;
  /** the move that solved it, for its panel on the day's page */
  art?: { fen: string; uci: string } };

/** The rule for the next game: the commonest reason given for today's misses (the first given wins a tie); with none
 *  given, `rushed` when a missed position's game move was played in a hurry. */
export function ruleOf(done: Done[]): Overlooked | 'rushed' | undefined {
  const counts = new Map<Overlooked, number>();
  for (const d of done) if (d.why) counts.set(d.why, (counts.get(d.why) ?? 0) + 1);
  let best: Overlooked | undefined;
  for (const [k, n] of counts) if (best === undefined || n > counts.get(best)!) best = k;
  return best ?? (done.some((d) => !d.solved && paceOf(d.gameMs) === 'rushed') ? 'rushed' : undefined);
}

/** The pattern missed most today, by the mistakes' first tags (retries don't count; the first seen wins a tie). */
export function missedMost(done: Done[]): string | undefined {
  const counts = new Map<string, number>();
  for (const d of done) if (!d.solved && !d.retry && d.tag) counts.set(d.tag, (counts.get(d.tag) ?? 0) + 1);
  let best: string | undefined;
  for (const [k, n] of counts) if (best === undefined || n > counts.get(best)!) best = k;
  return best;
}

/** Think time as a clock reads it: 0:04, 1:32. */
export const clock = (ms: number) => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export const dayKey = (now: number) => new Date(now).toLocaleDateString('sv'); // local YYYY-MM-DD
/** Today's session as kept in the browser; `ended`: it reached its end screen, which then stays for the day. */
export type Saved = { done: Done[]; ended?: true };
export const saveSession = (s: Saved, now: number) => JSON.stringify({ day: dayKey(now), ...s });
/** Today's saved session; anything else (another day, a broken value) is a fresh one. */
export function parseSession(raw: string | null, now: number): Saved {
  try {
    const s = JSON.parse(raw ?? 'null') as ({ day?: string } & Partial<Saved>) | null;
    return s?.day === dayKey(now) && Array.isArray(s.done) ? { done: s.done, ...(s.ended && { ended: true as const }) } : { done: [] };
  } catch { return { done: [] }; }
}

/** A try's name in the list: its position, and whether it was the retry. */
export const triedKey = (d: Pick<Done, 'key' | 'retry'>) => `${d.key}${d.retry ? ':again' : ''}`;
/** Another tab may have played on: its tries (stored) and this tab's own. The same try in both is the stored one, the first. */
export function mergeDone(stored: Done[], mine: Done[]): Done[] {
  const there = new Set(stored.map(triedKey));
  return [...stored, ...mine.filter((d) => (d.key ? !there.has(triedKey(d)) : !stored.length))];
}
/** The misses still to be tried again, in the order they were missed. */
export const owedOf = (done: Done[]) => done.filter((d) => d.item && !done.some((r) => r.retry && r.key === d.key)).map((d) => ({ item: d.item!, retry: true as const }));

/** Today's session picked up again (after a reload): the positions not played yet, from the queue, then the retries
 *  still owed, in the order they were missed. A position played today never comes back as a new round. `more`: due
 *  beyond the session. */
export function resumeSession(done: Done[], queue: DueItem[]): { entries: { item: DueItem; retry?: true }[]; more: number } {
  const played = new Set(done.flatMap((d) => (d.key ? [d.key] : [])));
  const rest = queue.filter((i) => !played.has(itemKey(i)));
  const fresh = pickSession(rest, SESSION_SIZE - done.filter((d) => !d.retry).length);
  return { entries: [...fresh.map((item) => ({ item })), ...owedOf(done)], more: rest.length - fresh.length };
}

/** A round as a wall chart writes it: 1 found, ½ found on the second try, 0 missed. */
export type Round = { pts: 0 | 0.5 | 1; ms: number };
/** The session as rounds: every first try is one, and a miss scores ½ once its retry (the same key) is found. Rows
 *  saved before keys were kept take the k-th retry as the k-th miss's. */
export function roundsOf(done: Done[]): Round[] {
  const again = done.filter((d) => d.retry);
  let k = 0;
  return done.filter((d) => !d.retry).map((d) => {
    const retry = d.solved ? undefined : d.key ? again.find((r) => r.key === d.key) : again[k++];
    return { pts: d.solved ? 1 : retry?.solved ? 0.5 : 0, ms: d.ms };
  });
}
/** Points as a crosstable prints them: 0, ½, 1, 1½. */
export const points = (p: number) => `${p >= 1 || !p ? Math.floor(p) : ''}${p % 1 ? '½' : ''}`;
export const scoreOf = (rounds: Round[]) => rounds.reduce((a, r) => a + r.pts, 0);

export const WEEK_KEY = 'blindspot:week';
/** One day's session, a row of the end screen's crosstable. */
export type DayRow = { day: string; rounds: Round[] };
/** The table with a day written in (over itself, if it is there): oldest first, the newest `keep` days of the seven that
 *  end with it. */
export function withDay(rows: DayRow[], row: DayRow, keep = 6): DayRow[] {
  const from = new Date(`${row.day}T12:00`);
  from.setDate(from.getDate() - 6);
  const first = dayKey(from.getTime());
  return [...rows.filter((r) => r.day !== row.day && r.day >= first), row].sort((a, b) => (a.day < b.day ? -1 : 1)).slice(-keep);
}
export function parseWeek(raw: string | null): DayRow[] {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((r): r is DayRow => typeof r?.day === 'string' && Array.isArray(r.rounds) && r.rounds.every((x: unknown) => typeof (x as Round)?.pts === 'number' && typeof (x as Round).ms === 'number')) : [];
  } catch { return []; }
}
