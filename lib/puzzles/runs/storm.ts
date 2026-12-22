export const STORM_MS = 180_000;
export const BONUS_MS = 3_000;
export const PENALTY_MS = 10_000;

export type StormState = { startedAt: number; deadline: number; solved: number; misses: number; combo: number; bestCombo: number; solves: number[]; over: boolean };

export const stormStart = (now: number): StormState => ({ startedAt: now, deadline: now + STORM_MS, solved: 0, misses: 0, combo: 0, bestCombo: 0, solves: [], over: false });

export const remainingMs = (s: StormState, now: number) => Math.max(0, s.deadline - now);

export function stormEvent(s: StormState, e: { type: 'solve' | 'miss' | 'tick'; now: number }): StormState {
  if (s.over) return s;
  if (e.now >= s.deadline) return { ...s, over: true }; // a late solve or miss does not count
  if (e.type === 'tick') return s;
  if (e.type === 'solve') {
    const combo = s.combo + 1;
    return { ...s, deadline: Math.min(s.deadline + BONUS_MS, e.now + STORM_MS), solved: s.solved + 1, combo, bestCombo: Math.max(s.bestCombo, combo), solves: [...s.solves, e.now - s.startedAt] };
  }
  const deadline = s.deadline - PENALTY_MS;
  return { ...s, deadline, misses: s.misses + 1, combo: 0, over: deadline <= e.now };
}
