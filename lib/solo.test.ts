import { afterEach, beforeEach, expect, test, vi } from 'vitest';

// a browser whose full screen is granted and left only when the test says so, as the real one does a frame or more later
type Step = () => void;
let steps: Step[], element: object | null, on: Map<string, Set<(e: unknown) => void>>, solo: typeof import('./solo');
const change = () => on.get('fullscreenchange')?.forEach((f) => f({}));
const later = (to: object | null) => new Promise<void>((res) => { steps.push(() => { const was = element; element = to; if (was !== to) change(); res(); }); });
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };
const run = async () => { while (steps.length) { steps.shift()!(); await settle(); } };

beforeEach(async () => {
  steps = []; element = null; on = new Map();
  const html = { dataset: {} as Record<string, string>, requestFullscreen: () => later(html) };
  vi.stubGlobal('document', {
    documentElement: html, exitFullscreen: () => later(null), get fullscreenElement() { return element; },
    addEventListener: (k: string, f: (e: unknown) => void) => { on.set(k, (on.get(k) ?? new Set()).add(f)); },
    removeEventListener: (k: string, f: (e: unknown) => void) => { on.get(k)?.delete(f); },
  });
  vi.resetModules();
  solo = await import('./solo');
});
afterEach(() => vi.unstubAllGlobals());

test('on again before the browser has left full screen: the late exit does not end the new turn', async () => {
  solo.setSolo(true); await run();
  expect(element).not.toBeNull();
  solo.setSolo(false);
  solo.setSolo(true); await run();
  expect(solo.soloOn()).toBe(true);
  expect(element).not.toBeNull();
});

test('leaving full screen in the browser ends focus; focus ended before it was granted does not leave it on', async () => {
  solo.setSolo(true); await run();
  element = null; change();
  expect(solo.soloOn()).toBe(false);

  solo.setSolo(true);
  solo.setSolo(false); await run();
  expect(element).toBeNull();
});

test('off, on, off in one go ends with everything back', async () => {
  solo.setSolo(true); await run();
  solo.setSolo(false); solo.setSolo(true); solo.setSolo(false); await run();
  expect(solo.soloOn()).toBe(false);
  expect(element).toBeNull();
});
