import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/lib/db';
import type { Tag } from '@/lib/analysis/tags';
import { measured } from '@/lib/rates';
import { nextPosition, queue } from '@/lib/endgames/progress';
import { SYLLABUS } from '@/lib/endgames/syllabus';
import { dueCards } from '@/lib/srs';
import type { CardRow, MistakeRow, OpportunityRow } from '@/lib/types';
import { loadPlanData } from './load';
import { saveBook } from '@/lib/openings/repertoire';
import { checked, effectiveBudget, loadTournament, loadTournaments, markPrepFor, markPrepSeen, newPaused, ownBudget, parseTournament, prepSeenToday, removeTournament, reviewedForCheck, roundAhead, roundTomorrow, setTournament, tournamentPhase } from './tournament';
import type { GameRow } from '@/lib/types';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const NOW = at(13, 15); // Friday 13 November 2026
// an over-the-board game as a PGN import stores it: source pgn, its Date as that day's UTC midnight (lib/import/map.ts)
const otb = (id: string, importedAt: number, day = 13) =>
  ({ id, source: 'pgn', date: Date.UTC(2026, 10, day), importedAt, analysis: 'done', userColor: 'white' }) as GameRow;
// games in the selection half (lib/rates.ts measured), which the targets rank on
const sel = (id: string) => { let s = id; for (let k = 0; measured(s); k++) s = `${id}~${k}`; return s; };
const opps: OpportunityRow[] = Array.from({ length: 12 }, (_, i) =>
  ({ gameId: sel(`g${i}`), ply: 1, date: at(1), phase: 'middlegame', bad: i < 5, available: ['missed_fork' as Tag], missed: i < 5 ? ['missed_fork' as Tag] : [] }));

// a half-hour day, as these tests were written for; never chosen, so nothing counts as the player's own pick
beforeEach(async () => { await Promise.all(db.tables.map((t) => t.clear())); await db.settings.put({ key: 'budget', value: 30 }); });

describe('tournamentPhase', () => {
  const ev = { start: '2026-11-20', days: 2 };
  it('reads the phase from the day key', () => {
    const phase = (today: string) => tournamentPhase(ev, today);
    expect(phase('2026-11-09')).toEqual({ phase: 'far', until: 11 });
    expect(phase('2026-11-10').phase).toBe('soon'); // 10 days out
    expect(phase('2026-11-16').phase).toBe('soon');
    expect(phase('2026-11-17')).toEqual({ phase: 'light', until: 3 });
    expect(phase('2026-11-18').phase).toBe('calm');
    expect(phase('2026-11-19').phase).toBe('calm');
    expect(phase('2026-11-20').phase).toBe('during');
    expect(phase('2026-11-21').phase).toBe('during');
    expect(phase('2026-11-22').phase).toBe('after');
    expect(phase('2026-11-23').phase).toBe('over');
  });
  it('counts across months and years', () => {
    expect(tournamentPhase({ start: '2027-01-02', days: 1 }, '2026-12-30')).toEqual({ phase: 'light', until: 3 });
  });
});

describe('parseTournament', () => {
  it('keeps only a real first day, and clamps the rest', () => {
    expect(parseTournament({ start: '2026-02-30', days: 1, name: 'x' })).toBeUndefined();
    expect(parseTournament({ start: 'soon' })).toBeUndefined();
    expect(parseTournament({ start: '2026-11-20', days: 99, name: `  ${'n'.repeat(200)}`, prep: 'https://x', ownBudget: 'yes' }))
      .toEqual({ id: '2026-11-20', start: '2026-11-20', days: 14, name: 'n'.repeat(80), prep: [] });
    // the old row's single sheet reads as a list of one; an id only in a link-safe shape
    expect(parseTournament({ start: '2026-11-20', days: 2.5, prep: 'prep:abc' })).toEqual({ id: '2026-11-20', start: '2026-11-20', days: 1, name: '', prep: ['prep:abc'] });
    expect(parseTournament({ id: 'a/b', start: '2026-11-20', prep: ['prep:a', 'x', 'prep:a', 'prep:b'] })).toMatchObject({ id: '2026-11-20', prep: ['prep:a', 'prep:b'] });
    expect(parseTournament({ id: 'mhx1', start: '2026-11-20' })?.id).toBe('mhx1');
  });
  it('V12: reads rounds per day, one a day when absent or odd, kept only when not one a day', () => {
    expect(parseTournament({ start: '2026-11-20', days: 3, rounds: [1, 2, 9] })?.rounds).toEqual([1, 2, 3]);
    expect(parseTournament({ start: '2026-11-20', days: 3, rounds: [0, 'x'] })?.rounds).toEqual([0, 1, 1]);
    expect(parseTournament({ start: '2026-11-20', days: 2, rounds: [1, 1, 2] })).not.toHaveProperty('rounds');
    expect(parseTournament({ start: '2026-11-20', days: 2, rounds: 'two' })).not.toHaveProperty('rounds');
  });
});

describe('roundTomorrow', () => {
  it('is true the day before the first day and on every day but the last', () => {
    expect([2, 1, 0, -1, -2].map((until) => roundTomorrow({ until, days: 3 }))).toEqual([false, true, true, true, false]);
    expect(roundTomorrow({ until: 0, days: 1 })).toBe(false);
    expect([1, 0, -1].map((until) => roundTomorrow({ until, days: 3, rounds: [1, 0, 1] }))).toEqual([true, false, true]); // a rest day
  });
  it('V12: a round is ahead while today has more rounds than games played, or tomorrow has one', () => {
    const last = { until: -1, days: 2, rounds: [1, 2] }; // the final day, a double round
    expect([0, 1, 2].map((played) => roundAhead(last, played))).toEqual([true, true, false]);
    expect(roundAhead({ until: 0, days: 1 }, 0)).toBe(true); // a one-day event's only round gets its prep that morning
    expect(roundAhead({ until: 2, days: 1 }, 0)).toBe(false);
  });
});

describe('the list of events (U12)', () => {
  it('moves the old single event into the list on first read', async () => {
    await db.settings.put({ key: 'tournament', value: { start: '2026-11-20', days: 2, name: 'Old open', prep: 'prep:abc', ownBudget: true } });
    const stamp = (await db.settings.get('tournament') as { _mt?: number })._mt;
    expect(stamp).toEqual(expect.any(Number));
    expect(await loadTournaments(NOW)).toMatchObject([{ id: '2026-11-20', name: 'Old open', prep: ['prep:abc'], ownBudget: true, phase: 'soon', until: 7 }]);
    expect(await db.settings.get('tournament')).toBeUndefined();
    const row = await db.settings.get('tournaments') as { value: unknown; _mt?: number };
    expect(row.value).toEqual([{ id: '2026-11-20', start: '2026-11-20', days: 2, name: 'Old open', prep: ['prep:abc'], ownBudget: true }]);
    expect(row._mt).toBe(stamp); // the old row's time: moving it is no edit that could win a sync
    await loadTournaments(NOW + 864e5);
    expect((await db.settings.get('tournaments') as { _mt?: number })._mt).toBe(stamp); // and reading never writes
  });
  it('shapes the day by the first event coming or on; others wait their turn', async () => {
    await setTournament({ id: 'b', start: '2026-12-20', days: 1, name: 'Later' });
    await setTournament({ id: 'a', start: '2026-11-20', days: 1, name: 'Sooner' });
    expect((await loadTournaments(NOW)).map((t) => [t.id, t.phase])).toEqual([['a', 'soon'], ['b', 'far']]);
    expect((await loadTournament(NOW))?.id).toBe('a');
    await setTournament({ id: 'a', start: '2026-11-11', days: 1, name: 'Sooner' }); // changed: over, so no longer shown
    expect((await loadTournament(NOW))?.id).toBe('b');
    await removeTournament('b');
    expect(await loadTournaments(NOW)).toEqual([]);
    // kept as removed, with the time it was removed, so sync's merge doesn't bring it back
    expect((await db.settings.get('tournaments'))?.value).toContainEqual(expect.objectContaining({ id: 'b', removed: true, at: expect.any(Number) }));
  });
});

describe('effectiveBudget', () => {
  it('caps the last days at 15 minutes, unless the player chose a budget since', () => {
    expect(effectiveBudget(45, { phase: 'soon' })).toBe(45);
    expect(effectiveBudget(45, { phase: 'light' })).toBe(15);
    expect(effectiveBudget(30, { phase: 'during' })).toBe(15);
    expect(effectiveBudget(45, { phase: 'calm', ownBudget: true })).toBe(45);
    expect(effectiveBudget(30)).toBe(30);
  });
});

describe('the plan in each phase', () => {
  const event = (start: string, days = 1) => setTournament({ start, days, name: 'Club championship', prep: ['prep:abc'] });
  beforeEach(async () => {
    await db.opportunities.bulkAdd(opps);
    await db.settings.bulkPut([
      { key: 'prep:abc', value: { event: 'Spring open', name: 'rival', at: 1, sides: [] } },
      ...SYLLABUS.slice(0, 2).map((p) => ({ key: `endgame:${p.id}`, value: { due: NOW - 1 } })),
    ]);
  });

  it('far: nothing changes', async () => {
    await event('2026-11-30');
    const d = await loadPlanData(NOW);
    expect(d.tournament).toMatchObject({ phase: 'far', until: 17, days: 1, event: 'Club championship' });
    expect(d.plan.items.map((i) => i.kind)).toEqual(['targeted', 'review', 'memory']);
  });
  it('10 days out: prep, then the due queue, lead the plan', async () => {
    await event('2026-11-23');
    const d = await loadPlanData(NOW);
    expect(d.tournament?.phase).toBe('soon');
    expect(d.plan.items.map((i) => [i.kind, i.href])).toEqual([['prep', '/prep?sheet=abc'], ['review', '/due'], ['targeted', '/puzzles/targeted'], ['memory', '/memory']]);
    expect(d.budget).toBe(30);
  });
  it("today's kept prep row keeps its sheet link, only in that shape", async () => {
    await event('2026-11-23');
    await loadPlanData(NOW); // stores today's rows
    const prepHref = async () => (await loadPlanData(NOW)).plan.items.find((i) => i.kind === 'prep')?.href;
    expect(await prepHref()).toBe('/prep?sheet=abc');
    const shown = (await db.settings.get('plan:shown'))!.value as { items: { kind: string; href: string }[] };
    for (const href of ['https://example.com/x', '/prep?sheet=abc&x=1', '/prep?sheet=../games']) {
      await db.settings.put({ key: 'plan:shown', value: { ...shown, items: shown.items.map((i) => (i.kind === 'prep' ? { ...i, href } : i)) } });
      expect(await prepHref()).toBe('/prep#prep-saved');
    }
  });
  it('no prep row without a linked sheet; the sheet names an unnamed event', async () => {
    await setTournament({ start: '2026-11-23', days: 1, name: '' });
    expect((await loadPlanData(NOW)).plan.items.map((i) => i.kind)).not.toContain('prep');
    await db.settings.clear();
    await db.settings.put({ key: 'prep:abc', value: { event: 'Spring open', name: 'rival', at: 1, sides: [] } });
    await setTournament({ start: '2026-11-23', days: 1, name: '', prep: ['prep:abc'] });
    expect((await loadPlanData(NOW)).tournament?.event).toBe('Spring open');
  });
  it('3 days out: a 15-minute day, until the player picks a budget', async () => {
    await event('2026-11-16');
    const d = await loadPlanData(NOW);
    expect(d.tournament?.phase).toBe('light');
    expect(d.budget).toBe(15);
    // prep 10 min, then the queue (two endgame positions, about 3 min each) shrunk to fit; no room for targeted puzzles,
    // and no memory drill in the last days
    expect(d.plan.items.map((i) => [i.kind, i.target])).toEqual([['prep', 1], ['review', 1]]);
    await ownBudget(NOW);
    const raised = await loadPlanData(NOW + 1000);
    expect(raised.budget).toBe(30);
    expect(raised.plan.items.map((i) => i.kind)).toEqual(['prep', 'review', 'targeted']);
  });
  it('2 days out: no new mistake cards or endgame positions, reviews only', async () => {
    await db.mistakes.add({ id: 'm:1', gameId: 'm', ply: 1, fen: '8/8/8/4k3/8/8/4P3/4K3 w - - 0 1', tags: [], winDrop: 30, cls: 'mistake' } as unknown as MistakeRow);
    await db.cards.add({ id: 'm:1', mistakeId: 'm:1', due: NOW - 1, fsrs: { due: NOW - 1, reps: 0 } } as CardRow);
    expect(await dueCards(NOW)).toHaveLength(1); // a new card, no event
    await event('2026-11-15');
    expect(await newPaused(NOW)).toBe(true);
    expect(await dueCards(NOW)).toHaveLength(0);
    const cards = Object.fromEntries(SYLLABUS.slice(0, 2).map((p) => [p.id, { due: NOW - 1 }])) as never;
    expect(queue(cards, NOW, SYLLABUS, 0).map((p) => p.id)).toEqual(SYLLABUS.slice(0, 2).map((p) => p.id)); // due ones only
    expect(queue(cards, NOW).length).toBeGreaterThan(2);
    // "Next position" with nothing due: never one not yet played while new ones are paused
    const [a, b, c, d] = SYLLABUS;
    const played = { [a.id]: { due: NOW + 864e5 }, [c.id]: { due: NOW + 864e5 } } as never;
    expect(nextPosition(played, NOW, a, 0)?.id).toBe(c.id); // b is new: skipped
    expect(nextPosition({ [a.id]: { due: NOW + 864e5 } } as never, NOW, a, 0)).toBeUndefined();
    expect(nextPosition(played, NOW, a)?.id).toBe(b.id); // no event: the next new one, as before
    expect(nextPosition(played, NOW, d, 0)?.id).toBe(a.id); // wraps round
    expect((await loadPlanData(NOW)).tournament?.phase).toBe('calm');
  });
  it('during the event: prep for the next round and the due queue, nothing new', async () => {
    await event('2026-11-12', 3);
    const d = await loadPlanData(NOW);
    expect(d.tournament).toMatchObject({ phase: 'during', until: -1, days: 3 });
    expect(d.plan.items.map((i) => [i.kind, i.target, i.href])).toEqual([['prep', 1, '/prep?sheet=abc'], ['review', 1, '/due']]);
  });
  it('repertoire lines get a row of their own, out of the due-today row (U12)', async () => {
    await saveBook({ name: 'Mine', color: 'white', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 *' }, 1000);
    const before = await loadPlanData(NOW); // no event: the lines are in the due-today row
    const lines = before.due.lines;
    expect(lines).toBeGreaterThan(0);
    expect(before.plan.items.find((i) => i.kind === 'review')?.target).toBe(lines + 2);
    await event('2026-11-20');
    const d = await loadPlanData(NOW + 1000);
    expect(d.plan.items.slice(0, 3).map((i) => [i.kind, i.target, i.href])).toEqual([['prep', 1, '/prep?sheet=abc'], ['repertoire', lines, '/puzzles/repertoire'], ['review', 2, '/due']]);
    // a line solved counts in its own row, and stays in its target
    await db.puzzleAttempts.add({ puzzleId: 'line', mode: 'repertoire', solved: true, timeMs: 20_000, at: at(13, 14) });
    const after = await loadPlanData(NOW + 2000);
    expect(after.progress.done).toMatchObject({ repertoire: 1, review: 0 });
    // V10: one home: the move moves the repertoire row's minutes only, and the due queue holds none of the lines
    expect(after.estimate.left.review).toBe(d.estimate.left.review);
    expect(after.estimate.left.repertoire).toBeLessThanOrEqual(d.estimate.left.repertoire!);
  });
  it('V12, round by round: an opening check after the game, and the prep row again for the next round', async () => {
    await setTournament({ start: '2026-11-13', days: 2, name: 'Weekender', prep: ['prep:abc'], rounds: [2, 1] });
    await markPrepSeen(at(13, 9)); // read before the morning round
    let d = await loadPlanData(NOW);
    expect(d.tournament).toMatchObject({ phase: 'during', ahead: true });
    expect(d.plan.items.map((i) => i.kind)).toEqual(['prep', 'review']);
    expect(d.progress.done.prep).toBe(1);
    // the morning game imported: its opening check, and prep for the afternoon round not read yet
    await db.games.add(otb('r1', at(13, 14)));
    await db.games.add({ id: 'blitz', source: 'lichess', date: at(13, 14), importedAt: NOW + 500, analysis: 'done', userColor: 'white' } as GameRow); // no round
    d = await loadPlanData(NOW + 1000);
    expect(d.plan.items.map((i) => [i.kind, i.href])).toEqual([['prep', '/prep?sheet=abc'], ['check', '/games/r1'], ['review', '/due']]);
    expect(d.progress.done).toMatchObject({ prep: 0, check: 0 });
    await reviewedForCheck((await db.games.get('blitz'))!, NOW + 2000); // an online game's review: not the check
    expect((await loadPlanData(NOW + 2500)).progress.done.check).toBe(0);
    await reviewedForCheck((await db.games.get('r1'))!, NOW + 2000);
    // another event's PGN game reviewed after it doesn't take the mark
    await db.games.add({ ...otb('other', at(13, 15)), event: 'Lakeside Rapid' });
    await reviewedForCheck((await db.games.get('other'))!, NOW + 2100);
    expect((await checked())?.id).toBe('r1');
    await db.games.delete('other');
    await markPrepSeen(NOW + 2000);
    expect((await loadPlanData(NOW + 3000)).progress.done).toMatchObject({ prep: 1, check: 1 });
    // the second game: a new check, and the prep row for tomorrow's round
    await db.games.add(otb('r2', NOW + 4000));
    d = await loadPlanData(NOW + 5000);
    expect(d.plan.items.find((i) => i.kind === 'check')?.href).toBe('/games/r2');
    expect(d.progress.done).toMatchObject({ prep: 0, check: 0 });
    // its game gone (deleted, or imported again under another id): the check row goes, rather than never being done
    await db.games.bulkDelete(['r1', 'r2']);
    expect((await loadPlanData(NOW + 6000)).plan.items.map((i) => i.kind)).not.toContain('check');
  });
  it('141: the opponent just played is not prepared for again; the next one is, once there is a sheet for them', async () => {
    await db.settings.put({ key: 'prep:anna', value: { event: 'Weekender', name: 'Anna Berg', at: 5, sides: [] } });
    await setTournament({ start: '2026-11-13', days: 2, name: 'Weekender', prep: ['prep:anna'], rounds: [2, 1] });
    await markPrepSeen(at(13, 9));
    const prep = async (now: number) => { const d = await loadPlanData(now); return [d.plan.items.find((i) => i.kind === 'prep')?.href, d.progress.done.prep]; };
    expect(await prep(NOW)).toEqual(['/prep?sheet=anna', 1]);
    await db.games.add({ ...otb('r1', at(13, 14)), black: 'Berg, Anna' });
    expect(await prep(NOW + 1000)).toEqual(['/prep?sheet=anna', 1]); // read this morning: done, and it stays done
    await db.settings.put({ key: 'prep:carl', value: { event: 'Weekender', name: 'Carl Holm', at: 6, sides: [] } });
    await setTournament({ id: (await loadTournament(NOW))!.id, start: '2026-11-13', days: 2, name: 'Weekender', prep: ['prep:anna', 'prep:carl'], rounds: [2, 1] });
    expect(await prep(NOW + 2000)).toEqual(['/prep?sheet=carl', 0]);
  });
  it('141: a prep row nobody read goes with the opponent it was for', async () => {
    await db.settings.put({ key: 'prep:anna', value: { event: 'Weekender', name: 'Anna Berg', at: 5, sides: [] } });
    await setTournament({ start: '2026-11-13', days: 2, name: 'Weekender', prep: ['prep:anna'] });
    expect((await loadPlanData(NOW)).plan.items.map((i) => i.kind)).toContain('prep');
    await db.games.add({ ...otb('r1', at(13, 14)), black: 'Berg, Anna' });
    expect((await loadPlanData(NOW + 1000)).plan.items.map((i) => i.kind)).not.toContain('prep');
  });
  it("V21: a PGN game naming another event is no round; one naming this event, or none, is", async () => {
    await setTournament({ start: '2026-11-13', days: 1, name: 'Riverbend Open', prep: ['prep:abc'] });
    await db.games.add({ ...otb('club', at(13, 14)), event: 'Lakeside Club Rapid' });
    let d = await loadPlanData(NOW);
    expect(d.tournament?.ahead).toBe(true);
    expect(d.plan.items.map((i) => i.kind)).not.toContain('check');
    await db.settings.delete('plan:shown');
    await db.games.add({ ...otb('r1', at(13, 14) + 1), event: ' riverbend open 2026 ', round: '1' });
    d = await loadPlanData(NOW + 1000);
    expect(d.tournament?.ahead).toBe(false);
    expect(d.plan.items.map((i) => [i.kind, i.href])).toContainEqual(['check', '/games/r1']);
    await db.games.delete('r1');
    await db.settings.delete('plan:shown');
    await db.games.add(otb('untagged', at(13, 14) + 2)); // no Event tag: counts, as before V21
    expect((await loadPlanData(NOW + 2000)).plan.items.map((i) => i.href)).toContain('/games/untagged');
  });
  it('V12: west of UTC, a PGN game of today is a round of today', async () => {
    const tz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      const evening = new Date(2026, 10, 13, 20).getTime(); // 04:00 UTC on the 14th
      await setTournament({ start: '2026-11-13', days: 1, name: 'Weekender', prep: ['prep:abc'] });
      await db.games.add(otb('r1', evening - 60_000)); // stored as 16:00 on the 12th here
      const d = await loadPlanData(evening);
      expect(d.tournament).toMatchObject({ phase: 'during', ahead: false });
      expect(d.plan.items.map((i) => [i.kind, i.href])).toContainEqual(['check', '/games/r1']);
    } finally {
      process.env.TZ = tz;
    }
  });
  it('V12: on the last day, prep for its round in the morning; after its game, the check and no prep row', async () => {
    await setTournament({ start: '2026-11-12', days: 2, name: 'Weekender', prep: ['prep:abc'] });
    expect((await loadPlanData(NOW)).plan.items.map((i) => i.kind)).toContain('prep');
    await db.settings.delete('plan:shown'); // a fresh day's plan, as after the round
    await db.games.add(otb('last', at(13, 14)));
    const d = await loadPlanData(NOW + 1000);
    expect(d.tournament?.ahead).toBe(false);
    expect(d.plan.items.map((i) => i.kind)).toEqual(['check', 'review']);
  });
  it('V11: prep counts once marked read, not on following the row; a day-only mark from before still reads', async () => {
    expect(await prepSeenToday(NOW)).toBe(false);
    await db.settings.put({ key: 'plan:prep', value: '2026-11-13' });
    expect(await prepSeenToday(NOW)).toBe(true);
    await markPrepSeen(NOW - 864e5);
    expect(await prepSeenToday(NOW)).toBe(false);
  });
  it('"Prep for tomorrow": sheets saved after it join that event (U12)', async () => {
    await setTournament({ id: 'ev', start: '2026-11-14', days: 2, name: 'Weekender' });
    await markPrepFor('ev', NOW - 1000);
    await db.settings.put({ key: 'prep:new', value: { event: 'Round 2', name: 'rival', at: NOW - 500, sides: [] } }); // prep:abc is older: left out
    const d = await loadPlanData(NOW);
    expect(d.events.map((e) => e.prep)).toEqual([['prep:new']]);
    expect(d.plan.items[0]).toMatchObject({ kind: 'prep', href: '/prep?sheet=new' });
    expect(await db.settings.get('plan:prepFor')).toBeUndefined();
    expect((await loadTournament(NOW))?.prep).toEqual(['prep:new']);
  });
  it('an event set mid-day sizes the due-today row again, though worked on: its lines move to their own row', async () => {
    await saveBook({ name: 'Mine', color: 'white', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 *' }, 1000);
    const lines = (await loadPlanData(NOW)).due.lines;
    await db.puzzleAttempts.add({ puzzleId: 'k1', mode: 'critical', solved: true, timeMs: 60_000, at: at(13, 14) });
    await event('2026-11-20');
    const d = await loadPlanData(NOW + 1000);
    // the two endgame positions and the critical moment solved, without the lines: a target that can be finished
    expect(d.plan.items.find((i) => i.kind === 'review')?.target).toBe(3);
    expect(d.plan.items.find((i) => i.kind === 'repertoire')?.target).toBe(lines);
  });
  it('"Prep for tomorrow" claims only the sheets of the next two days', async () => {
    await setTournament({ id: 'ev', start: '2026-11-14', days: 2, name: 'Weekender' });
    await markPrepFor('ev', NOW - 3 * 864e5);
    await db.settings.put({ key: 'prep:late', value: { event: 'Other event', name: 'rival', at: NOW - 500, sides: [] } });
    expect((await loadPlanData(NOW)).events.map((e) => e.prep)).toEqual([[]]);
    expect(await db.settings.get('plan:prepFor')).toBeUndefined(); // expired
  });
  it('the repertoire row is capped like the due-today row, also once worked on (U12)', async () => {
    await saveBook({ name: 'Mine', color: 'white', pgn: '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Nb8 10. d4 Nbd7 11. Nbd2 Bb7 12. Bc2 Re8 *' }, 1000);
    await db.settings.put({ key: 'repNew', value: 20 }); // lib/openings/repertoire.ts NEW_KEY
    await event('2026-11-20');
    await db.puzzleAttempts.add({ puzzleId: 'line', mode: 'repertoire', solved: true, timeMs: 20_000, at: at(13, 9) });
    const d = await loadPlanData(NOW);
    expect(d.due.lines).toBeGreaterThan(10);
    expect(d.plan.items.find((i) => i.kind === 'repertoire')?.target).toBe(10);
  });
  it('the day after: the plan is back, and the event stays for one line', async () => {
    await event('2026-11-11', 2);
    const d = await loadPlanData(NOW);
    expect(d.tournament?.phase).toBe('after');
    expect(d.plan.items.map((i) => i.kind)).toEqual(['targeted', 'review', 'memory']);
    expect(await newPaused(NOW)).toBe(false);
  });
  it('the day after asks for its games only until some are here (149)', async () => {
    await setTournament({ start: '2026-11-11', days: 2, name: 'Rilton Cup', prep: [] });
    const brought = async () => (await loadPlanData(NOW)).tournament?.brought;
    expect(await brought()).toBe(false);
    await db.games.bulkAdd([{ ...otb('other', NOW, 11), event: 'Lakeside Rapid' }, otb('before', NOW, 9), { ...otb('casual', NOW, 12), source: 'lichess' }]);
    expect(await brought()).toBe(false); // another event's, one from before it, an online game that names none
    await db.games.add({ ...otb('r1', NOW, 12), event: 'Rilton Cup 2026' });
    expect(await brought()).toBe(true);
  });
  it('later: the event clears itself', async () => {
    await event('2026-11-10', 2);
    expect((await loadPlanData(NOW)).tournament).toBeUndefined();
    expect(await loadTournaments(NOW)).toEqual([]);
    // filtered on reading, never written back: a stale device's write would win over another device's edits
    expect((await db.settings.get('tournaments'))?.value).toHaveLength(1);
  });
  it("setting an event reshapes a plan already shown today", async () => {
    expect((await loadPlanData(NOW)).plan.items[0].kind).toBe('targeted');
    await event('2026-11-23');
    expect((await loadPlanData(NOW + 1000)).plan.items[0].kind).toBe('prep');
  });
  it('two events saved at the same moment are both kept', async () => {
    await Promise.all(['a', 'b'].map((id) => setTournament({ id, start: '2026-12-20', days: 1, name: id })));
    expect((await loadTournaments(NOW)).map((t) => t.id).sort()).toEqual(['a', 'b']);
  });
});
