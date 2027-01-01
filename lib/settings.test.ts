import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { db } from '@/lib/db';
import { depthChosen, getStatSpeeds, setStatSpeed, setStatSpeeds, setUsername, ENGINE_DEFAULTS, getEngine, setEngine, clampBoard, getBoard, setBoard, getCoords, setCoords, type BoardTheme, clampDepth, getDepth, getFlag, getLevel, levelChosen, getLineLength, setLineLength, getUsernames, pgnPlayerName, setDepth, setFlag, setLevel, setUsernames, type Level } from './settings';

it('depth defaults to 14 and is clamped to 10-20', async () => {
  expect(await getDepth()).toBe(14);
  await setDepth(25);
  expect(await getDepth()).toBe(20);
  await db.settings.put({ key: 'depth', value: 3 });
  expect(await getDepth()).toBe(10);
  await db.settings.put({ key: 'depth', value: 'junk' });
  expect(await getDepth()).toBe(14);
  expect([clampDepth(16.4), clampDepth('18'), clampDepth(null)]).toEqual([16, 18, 14]);
});

it('W27: depth defaults to 18 at the strong level; a stored choice is kept', async () => {
  await db.settings.clear();
  await setLevel('strong');
  expect(await getDepth()).toBe(18);
  await setDepth(14);
  expect(await getDepth()).toBe(14);
  await db.settings.delete('depth');
  await setLevel('club');
  expect(await getDepth()).toBe(14);
});

it('usernames are trimmed and default to empty', async () => {
  expect(await getUsernames()).toEqual({ lichess: '', chesscom: '' });
  await setUsernames({ lichess: ' DrNykterstein ', chesscom: 'hikaru' });
  expect(await getUsernames()).toEqual({ lichess: 'DrNykterstein', chesscom: 'hikaru' });
});

it('one name or one speed changed keeps what another tab stored meanwhile (162)', async () => {
  await setUsernames({ lichess: 'old', chesscom: 'hikaru' });
  await Promise.all([setUsername('lichess', ' ana '), setUsername('chesscom', 'bob')]);
  expect(await getUsernames()).toEqual({ lichess: 'ana', chesscom: 'bob' });
  await setStatSpeeds(['blitz', 'rapid']);
  await Promise.all([setStatSpeed('bullet', true), setStatSpeed('rapid', false)]);
  expect(await getStatSpeeds()).toEqual(['bullet', 'blitz']);
  await db.settings.delete('statSpeeds');
});

it('a depth is chosen once stored, not while it follows the level (163)', async () => {
  await db.settings.delete('depth');
  expect(await depthChosen()).toBe(false);
  await setDepth(12);
  expect(await depthChosen()).toBe(true);
  await db.settings.delete('depth');
});

it('the PGN player name is a stored username, else "Player"', async () => {
  await setUsernames({ lichess: '', chesscom: '' });
  expect(await pgnPlayerName()).toBe('Player');
  await setUsernames({ lichess: '', chesscom: 'hikaru' });
  expect(await pgnPlayerName()).toBe('hikaru');
  await setUsernames({ lichess: 'DrNykterstein', chesscom: 'hikaru' });
  expect(await pgnPlayerName()).toBe('DrNykterstein');
});

it('level defaults to club and rejects invalid values', async () => {
  expect(await getLevel()).toBe('club');
  await setLevel('new');
  expect(await getLevel()).toBe('new');
  await setLevel('strong');
  expect(await getLevel()).toBe('strong');
  await setLevel('pro' as Level);
  expect(await getLevel()).toBe('club');
  await db.settings.put({ key: 'level', value: 42 });
  expect(await getLevel()).toBe('club');
});

it('tips and jokes default to on; only false switches them off', async () => {
  expect([await getFlag('tips'), await getFlag('jokes')]).toEqual([true, true]);
  await setFlag('tips', false);
  expect([await getFlag('tips'), await getFlag('jokes')]).toEqual([false, true]);
  await setFlag('tips', true);
  expect(await getFlag('tips')).toBe(true);
  await db.settings.put({ key: 'jokes', value: 'no' });
  expect(await getFlag('jokes')).toBe(true);
});

it('jokes start off at the strong level unless turned on; tips stay on', async () => {
  await setLevel('strong');
  expect([await getFlag('tips'), await getFlag('jokes')]).toEqual([true, false]);
  await setFlag('jokes', true);
  expect(await getFlag('jokes')).toBe(true);
});

it('tells a chosen level from the unset default', async () => {
  await db.settings.delete('level');
  expect(await levelChosen()).toBe(false);
  await setLevel('club');
  expect(await levelChosen()).toBe(true);
  await setLevel('new', true); // what the landing page showed: used, but the first import may still set it
  expect([await getLevel(), await levelChosen()]).toEqual(['new', false]);
  await setLevel('new');
  expect(await levelChosen()).toBe(true);
});

it('move on after three tries is off until switched on', async () => {
  expect(await getFlag('moveOn')).toBe(false);
  await setFlag('moveOn', true);
  expect(await getFlag('moveOn')).toBe(true);
});

it('line length follows the level until chosen', async () => {
  await setLevel('strong');
  expect(await getLineLength()).toBe('2');
  expect(await getLineLength('fork')).toBe('any');
  await setLevel('new');
  expect(await getLineLength()).toBe('any');
  await setLineLength('3');
  expect(await getLineLength()).toBe('3');
  await db.settings.put({ key: 'lineLength', value: 7 });
  expect(await getLineLength()).toBe('any');
});

it('engine settings default, persist and are clamped to safe values', async () => {
  expect(await getEngine()).toEqual(ENGINE_DEFAULTS);
  await setEngine({ lines: 9, depth: 99, seconds: 7, threads: 0, hash: 1000, cloud: false });
  expect(await getEngine()).toEqual({ lines: 5, depth: 60, seconds: 0, threads: 1, hash: 32, cloud: false });
  await db.settings.put({ key: 'engine', value: 'junk' });
  expect(await getEngine()).toEqual(ENGINE_DEFAULTS);
});

it('board colours default to book and reject unknown themes; coordinates default to on', async () => {
  // node test env: a bare <html> dataset and a Map-backed localStorage stand in for the browser.
  const html = { dataset: {} as Record<string, string> }, store = new Map<string, string>();
  vi.stubGlobal('document', { documentElement: html });
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });

  expect(await getBoard()).toBe('book');
  await setBoard('slate');
  expect([await getBoard(), html.dataset.board, store.get('bs-board')]).toEqual(['slate', 'slate', 'slate']);
  await setBoard('wood');
  expect([await getBoard(), html.dataset.board, store.get('bs-board')]).toEqual(['wood', 'wood', 'wood']);
  await setBoard('book');
  expect([await getBoard(), html.dataset.board, store.get('bs-board')]).toEqual(['book', undefined, undefined]);
  await setBoard('neon' as BoardTheme);
  expect(await getBoard()).toBe('book');
  await db.settings.put({ key: 'board', value: 42 });
  expect(await getBoard()).toBe('book');
  expect([clampBoard('diagram'), clampBoard('Blue'), clampBoard(undefined)]).toEqual(['diagram', 'book', 'book']);

  expect(await getCoords()).toBe(true);
  await setCoords(false);
  expect([await getCoords(), html.dataset.coords, store.get('bs-coords')]).toEqual([false, 'off', 'off']);
  await setCoords(true);
  expect([await getCoords(), html.dataset.coords, store.get('bs-coords')]).toEqual([true, undefined, undefined]);
  await db.settings.put({ key: 'coords', value: 'no' });
  expect(await getCoords()).toBe(true);
  vi.unstubAllGlobals();
});

it('takes the signed-in Lichess account as the username only when none was set', async () => {
  const { adoptLichessName, getUsernames, setUsernames } = await import('./settings');
  await setUsernames({ lichess: '', chesscom: 'hikaru' });
  expect(await adoptLichessName('DrNykterstein')).toBe('DrNykterstein');
  expect(await getUsernames()).toEqual({ lichess: 'DrNykterstein', chesscom: 'hikaru' });
  expect(await adoptLichessName('Someone')).toBe('DrNykterstein');
});

it('a first Chess.com import keeps its name, and never replaces a saved one', async () => {
  const { adoptLichessName, getUsernames, setUsernames } = await import('./settings');
  await setUsernames({ lichess: 'DrNykterstein', chesscom: '' });
  expect(await adoptLichessName('hikaru', 'chesscom')).toBe('hikaru');
  expect(await adoptLichessName('other', 'chesscom')).toBe('hikaru');
  expect(await getUsernames()).toEqual({ lichess: 'DrNykterstein', chesscom: 'hikaru' });
});

it('V18: training days keep only weekdays 1-7, sorted; budgets reach 60 minutes, and 90 is 60', async () => {
  const { clampBudget, getTrainingDays, setTrainingDays } = await import('./settings');
  expect(await getTrainingDays()).toEqual([]);
  await db.settings.put({ key: 'trainingDays', value: [6, 'x', 2, 2, 0, 9, 2.5] }); // a synced row
  expect(await getTrainingDays()).toEqual([2, 6]);
  await db.settings.put({ key: 'trainingDays', value: 'mon' });
  expect(await getTrainingDays()).toEqual([]);
  await setTrainingDays([7, 1]);
  expect(await getTrainingDays()).toEqual([1, 7]);
  expect([5, 60, 90, 120].map(clampBudget)).toEqual([5, 60, 60, 15]);
});
