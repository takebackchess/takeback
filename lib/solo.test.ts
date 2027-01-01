import { beforeEach, expect, it, vi } from 'vitest';

let mount: () => () => void;
vi.mock('react', async (real) => ({ ...(await real<typeof import('react')>()), useLayoutEffect: (f: () => () => void) => { mount = f; } }));

const dataset: Record<string, string> = {};
const keys = new Set<(e: unknown) => void>();
let stored: Record<string, string>;
let page: { dialog: boolean; stops: { offsetParent: unknown; click: () => void }[] };
const esc = (target: unknown = {}) => keys.forEach((f) => f({ key: 'Escape', target }));

/** A board comes onto the page; calling what it returns takes it off. */
async function board() {
  const solo = await import('./solo');
  solo.LiveBoard();
  return { ...solo, leave: mount() };
}

beforeEach(() => {
  vi.resetModules();
  for (const k in dataset) delete dataset[k];
  keys.clear(); stored = {}; page = { dialog: false, stops: [] };
  vi.stubGlobal('document', {
    documentElement: { dataset },
    addEventListener: (_: string, f: (e: unknown) => void) => keys.add(f), removeEventListener: (_: string, f: (e: unknown) => void) => keys.delete(f),
    querySelector: () => (page.dialog ? {} : null), querySelectorAll: () => page.stops,
  });
  vi.stubGlobal('localStorage', { getItem: (k: string) => stored[k] ?? null, setItem: (k: string, v: string) => { stored[k] = v; }, removeItem: (k: string) => { delete stored[k]; } });
});

it('clears the page while a board is on it, and only then', async () => {
  const a = await board();
  expect(dataset).toEqual({ liveBoard: '', solo: '' });
  a.LiveBoard();
  const leaveSecond = mount(); // the next position comes before the last one goes
  a.leave();
  expect(a.soloOn()).toBe(true);
  leaveSecond();
  expect(dataset).toEqual({});
  expect(keys.size).toBe(0);
});

it('remembers "Show everything", and takes it back', async () => {
  const a = await board();
  a.setSolo(false);
  expect(a.soloOn()).toBe(false);
  a.leave();
  a.LiveBoard();
  const leave = mount();
  expect(dataset).toEqual({ liveBoard: '' });
  a.setSolo(true);
  expect(a.soloOn()).toBe(true);
  leave();
  a.setSolo(true); // no board: nothing to clear
  expect(dataset).toEqual({});
});

it('works with storage blocked', async () => {
  const no = () => { throw new Error('blocked'); };
  vi.stubGlobal('localStorage', { getItem: no, setItem: no, removeItem: no });
  const a = await board();
  expect(a.soloOn()).toBe(true);
  a.setSolo(false);
  expect(a.soloOn()).toBe(false);
});

it('Escape presses the Stop you see, unless something else is open or being typed', async () => {
  const hidden = vi.fn(), seen = vi.fn();
  page.stops = [{ offsetParent: null, click: hidden }, { offsetParent: {}, click: seen }];
  const a = await board();
  page.dialog = true; esc(); page.dialog = false;
  esc({ value: 'Nf3' });
  expect(seen).not.toHaveBeenCalled();
  esc({ value: '' });
  expect(seen).toHaveBeenCalledTimes(1);
  expect(hidden).not.toHaveBeenCalled();
  a.setSolo(false);
  esc();
  expect(seen).toHaveBeenCalledTimes(1);
});
