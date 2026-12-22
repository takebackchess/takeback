import { describe, expect, it } from 'vitest';
import { needsPromotion } from './promotion';

describe('needsPromotion', () => {
  it('white pawn e7 to e8', () => expect(needsPromotion('8/4P3/8/8/8/8/k7/7K w - - 0 1', 'e7', 'e8')).toBe(true));
  it('black pawn e2 to e1', () => expect(needsPromotion('7K/8/8/8/8/8/k3p3/8 b - - 0 1', 'e2', 'e1')).toBe(true));
  it('a pawn whose way is blocked', () => expect(needsPromotion('4n3/4P3/8/8/8/8/k7/7K w - - 0 1', 'e7', 'e8')).toBe(false));
  it('knight move', () => expect(needsPromotion('8/8/8/8/8/8/k7/N6K w - - 0 1', 'a1', 'b3')).toBe(false));
  it('pawn e2 to e3', () => expect(needsPromotion('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'e2', 'e3')).toBe(false));
  it('pawn of the other side', () => expect(needsPromotion('8/4P3/8/8/8/8/k7/7K b - - 0 1', 'e7', 'e8')).toBe(false));
});
