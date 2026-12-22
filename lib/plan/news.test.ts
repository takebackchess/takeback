import { describe, expect, it } from 'vitest';
import { leftNews, moved, nextVisit, parseVisit } from './news';

const H = 3600_000;

describe('news', () => {
  it('counts from a day ago on a first visit, then from the previous sitting', () => {
    const first = nextVisit(undefined, 100 * H, { missed_fork: 'same' });
    expect(first).toEqual({ since: 76 * H, verdicts: { missed_fork: 'same' }, last: 100 * H, latest: { missed_fork: 'same' } });
    // an hour later is the same sitting: the news stays put
    const again = nextVisit(first, 101 * H, { missed_fork: 'better' });
    expect(again.since).toBe(76 * H);
    expect(again.verdicts).toEqual({ missed_fork: 'same' });
    // the next day is a new sitting, counted from the last open
    const next = nextVisit(again, 125 * H, { missed_fork: 'fixed' });
    expect(next).toEqual({ since: 101 * H, verdicts: { missed_fork: 'better' }, last: 125 * H, latest: { missed_fork: 'fixed' } });
  });

  it('reads back only a whole record', () => {
    const v = nextVisit(undefined, 100 * H, {});
    expect(parseVisit(JSON.stringify(v))).toEqual(v);
    expect(parseVisit(null)).toBeUndefined();
    expect(parseVisit('{"last":1}')).toBeUndefined();
    expect(parseVisit('not json')).toBeUndefined();
    // a corrupt record is no record: kept within the sitting it would have crashed moved()
    const corrupt = parseVisit(JSON.stringify({ since: 1, last: 100 * H, verdicts: null, latest: null }));
    expect(corrupt).toBeUndefined();
    expect(moved([{ tag: 'missed_fork', judgement: 'fixed' }], nextVisit(corrupt, 100 * H, {}).verdicts)).toBeUndefined();
    expect(parseVisit(JSON.stringify({ since: 1, last: 2, verdicts: [], latest: {} }))).toBeUndefined();
    expect(parseVisit('{"since":1e999,"last":2,"verdicts":{},"latest":{}}')).toBeUndefined(); // Infinity
    expect(parseVisit('[]')).toBeUndefined();
  });

  it('a verdict moved only from a known one', () => {
    const rows = [{ tag: 'missed_fork' as const, judgement: 'fixed' as const }, { tag: 'hung_piece' as const, judgement: 'same' as const }];
    expect(moved(rows, { missed_fork: 'better', hung_piece: 'same' })?.tag).toBe('missed_fork');
    expect(moved(rows, { hung_piece: 'same' })).toBeUndefined(); // new to the ledger is not a move
    // 'same' recorded before it was split from 'measuring' meant that too
    expect(moved([{ tag: 'hung_piece', judgement: 'measuring' }], { hung_piece: 'same' })).toBeUndefined();
  });

  it('names where a new game left your file: your own departure first, then the newest', () => {
    const them = { gameId: 'a', date: 3, who: 'them' as const };
    const you = { gameId: 'b', date: 2, who: 'you' as const };
    expect(leftNews([them, you])).toBe(you);
    expect(leftNews([them, { ...them, gameId: 'c', date: 4 }])?.gameId).toBe('c');
    expect(leftNews([])).toBeUndefined();
  });
});
