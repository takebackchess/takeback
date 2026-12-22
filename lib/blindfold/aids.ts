/** How much board is left: 3 the full board, 2 its squares only, 1 a frame cut in quarters, 0 the frame. */
export type Aid = 0 | 1 | 2 | 3;
export type AidState = { aid: Aid; streak: number };

/** Two right in a row take one aid away; a miss brings one back. */
export function nextAid({ aid, streak }: AidState, right: boolean): AidState {
  if (!right) return { aid: Math.min(3, aid + 1) as Aid, streak: 0 };
  return streak ? { aid: Math.max(0, aid - 1) as Aid, streak: 0 } : { aid, streak: 1 };
}
