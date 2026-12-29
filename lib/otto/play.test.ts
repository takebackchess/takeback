import { describe, expect, it } from 'vitest';
import { ahead, boardOf, cut, DAYS, EMPTY, finish, FIRST, mates, moved, movesOf, piecesOf, reachOf, readBook, replyTo, titleKey, waiting, type OttoBook } from './play';
import { WEEK } from './story';
import en from '@/messages/en/otto.json';

const all = WEEK.flatMap((day, d) => day.map((p, i) => ({ id: `${d + 1}.${i + 1}`, p, last: i === day.length - 1 })));

describe('the week', () => {
  it.each(all)('$id: everything is in the picture, and the answer is a move there', ({ id, p, last }) => {
    const inside = cut(p.at), from = p.best.slice(0, 2), to = p.best.slice(2);
    expect(piecesOf(p).every((x) => inside.includes(x.sq))).toBe(true);
    expect(movesOf(p)[from]).toContain(to);
    expect(['wP', 'wQ']).toContain(piecesOf(p)[0].k); // Otto stands first
    expect(moved(piecesOf(p), p.best).some((x) => !x.gone && x.sq === p.who && x.k[0] === 'w')).toBe(true);
    if (last) expect(mates(p)).toBe(true); // every page ends with checkmate
    for (const k of ['cap', 'ask', 'say', 'learn', 'miss']) expect(en, id).toHaveProperty([`otto.${id}.${k}`]);
  });
  it('a red line runs only from a piece that attacks its end', () => {
    for (const { id, p } of all) for (const b of p.beams ?? []) {
      const c = boardOf(p);
      c.move({ from: p.best.slice(0, 2), to: p.best.slice(2), promotion: 'q' });
      const by = c.get(b.slice(0, 2) as 'a1')!.color;
      expect(c.attackers(b.slice(2) as 'a1', by), `${id} ${b}`).toContain(b.slice(0, 2));
    }
  });
  it('Black eats only what pays', () => {
    expect(replyTo(WEEK[0][2], 'd6e7')?.san).toBe('Kxe7');
    expect(replyTo(WEEK[5][2], 'e4e6')?.to).toBe('e6');
    expect(replyTo(WEEK[5][0], 'c4c3')?.san).toBe('Qxd5'); // nobody guards Otto now
  });
});

describe('the book', () => {
  const draw = (b: OttoBook, today: string, missed: number[] = []) => { const q = waiting(b, today); return finish({ ...b, now: { q, n: q.length - 1, missed } }, today); };
  it('a page a day, the missed panels first on the next one', () => {
    let b = draw(EMPTY, '2026-01-01', [1]);
    expect(b).toEqual({ at: '2026-01-01', back: [[0, 1]], days: [{ at: '2026-01-01', missed: [1] }] });
    expect(waiting(b, '2026-01-01')).toEqual([]);
    expect(waiting(b, '2026-01-02').slice(0, 2)).toEqual([[0, 1], [1, 0]]);
    b = draw(b, '2026-01-02', [0]); // missed again: it comes back again, and the page itself was clean
    expect(b.back).toEqual([[0, 1]]);
    expect(b.days[1].missed).toEqual([]);
  });
  it('after the week only what was missed comes back', () => {
    let b = EMPTY;
    for (let i = 0; i < DAYS; i++) b = draw(b, `2026-01-0${i + 1}`, i === DAYS - 1 ? [4] : []);
    expect(b.days).toHaveLength(DAYS);
    expect(waiting(b, '2026-01-08')).toEqual([[DAYS - 1, 4]]);
    b = draw(b, '2026-01-08');
    expect(waiting(b, '2026-01-09')).toEqual([]);
    expect(b.days).toHaveLength(DAYS);
  });
  it('drops what does not fit from a stored book', () => {
    expect(readBook('x')).toEqual(EMPTY);
    expect(readBook({ days: [{ at: 'a', missed: [1, 9, 'x'] }, 5], back: [[0, 1], [9, 9]], now: { q: [[0, 0]], n: 4, missed: [] } }))
      .toEqual({ days: [{ at: 'a', missed: [1] }], back: [[0, 1]], at: undefined, now: undefined });
  });
});

describe('what may be tried (339)', () => {
  it('keeps every legal move, and adds only squares that leave the king attacked', () => {
    for (const p of WEEK.flat()) {
      const legal = movesOf(p), reach = reachOf(p);
      for (const [from, to] of Object.entries(legal)) expect(reach[from]).toEqual(expect.arrayContaining(to));
      for (const [from, to] of Object.entries(reach)) expect(cut(p.at)).toEqual(expect.arrayContaining([from, ...to]));
    }
  });
  it('lets the king of 5.2 be put on the attacked squares too', () => {
    const p = WEEK[4][1], king = p.best.slice(0, 2);
    expect(movesOf(p)[king]).toEqual([p.best.slice(2)]);
    expect(reachOf(p)[king].length).toBeGreaterThan(1);
  });
});

it('knows which book is further on (338)', () => {
  const day = { at: '2026-03-02', missed: [] }, done: OttoBook = { days: [day], back: [], at: '2026-03-02' };
  const at = (n: number): OttoBook => ({ ...EMPTY, now: { q: [[0, 0], [0, 1]], n, missed: [] } });
  expect(ahead(done, at(1))).toBe(true);
  expect(ahead(at(1), done)).toBe(false);
  expect(ahead(at(1), at(0))).toBe(true);
  expect(ahead(at(1), at(1))).toBe(false);
  expect(ahead({ ...done, at: '2026-03-03' }, done)).toBe(true);
});

it('the first page: its title, its order, and a game further on wins between two tabs', () => {
  const now = (moves: string[]): OttoBook => ({ ...EMPTY, now: { q: FIRST, n: 2, missed: [] }, first: { moves } });
  expect(waiting(EMPTY, '2026-03-02')).toEqual(FIRST);
  expect(titleKey(0, EMPTY)).toBe('otto.first.title');
  expect(titleKey(0, now(['e2e4', 'e7e5']))).toBe('otto.first.title');
  expect(titleKey(0, { ...EMPTY, now: { q: [[0, 0], [0, 1], [0, 2], [0, 3], [0, 4]], n: 1, missed: [] } })).toBe('otto.1.title'); // begun before the short page came
  expect(titleKey(0, { days: [{ at: '2026-03-01', missed: [] }], back: [] })).toBe('otto.1.title');
  expect(ahead(now(['e2e4', 'e7e5']), now([]))).toBe(true);
  expect(ahead(now([]), now(['e2e4', 'e7e5']))).toBe(false);
});
