import { describe, expect, it } from 'vitest';
import { WALL_MAX } from './load';
import { wallLayout, wallStep } from './layout';

describe('wallLayout', () => {
  it('hangs eleven games as three a row beside the title and five below it in a wide window', () => {
    expect(wallLayout(11, wallStep(2000))).toEqual({ cols: 5, card: 2, empty: 0 });
  });
  it('fills whole rows for every number of games and every width, with less than a row left empty', () => {
    for (const px of [320, 390, 600, 900, 1024, 1366, 2000, 3840]) for (let n = 1; n <= WALL_MAX; n++) {
      const { cols, card, empty } = wallLayout(n, wallStep(px)), beside = card && 2 * (cols - card);
      expect((n + empty - beside) % cols, `${n} at ${px}`).toBe(0);
      expect(n + empty).toBeGreaterThanOrEqual(beside);
      if (n > beside) expect(empty).toBeLessThan(cols);
    }
  });
});
