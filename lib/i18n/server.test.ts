import { describe, expect, it, vi } from 'vitest';

vi.mock('next/root-params', () => ({ locale: async () => 'ru' }));
const { routeMessages } = await import('./server');
const ROUTE_KEYS = (await import('./route-keys.json')).default;

describe('routeMessages', () => {
  it('ships only the route\'s keys, in the locale', () => {
    const root = routeMessages('ru', 'root');
    expect(Object.keys(root).length).toBeLessThan(ROUTE_KEYS.root.length * 2);
    expect(root['nav.home']).toBeTruthy();
    expect(root['nav.home']).not.toBe(routeMessages('en', 'root')['nav.home']);
    expect(root['plan.stat.streak_few']).toBeUndefined(); // a profile/plan key, not the layout's
  });

  it('brings every plural form of a shipped key', () => {
    const plan = routeMessages('ru', 'plan');
    for (const form of ['one', 'few', 'many', 'other']) expect(plan[`plan.estimate_${form}`]).toBeTruthy();
  });
});
