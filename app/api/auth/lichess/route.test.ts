import { afterEach, expect, it, vi } from 'vitest';
import { GET as start } from './route';
import { GET as back } from './callback/route';

afterEach(() => vi.unstubAllEnvs());

// only Settings says why a sign-in did not work (176), so one begun on another page ends there too, in its language
it('a cancelled sign-in ends in Settings, wherever it began', async () => {
  vi.stubEnv('AUTH_SECRET', 'x'.repeat(40));
  vi.stubEnv('KV_REST_API_URL', 'https://store.test');
  vi.stubEnv('KV_REST_API_TOKEN', 'token');
  for (const [from, to] of [['/plan', '/settings'], ['/de/puzzles/repertoire/gaps', '/de/settings'], ['/', '/settings']]) {
    const went = await start(new Request(`https://app.test/api/auth/lichess?back=${encodeURIComponent(from)}`));
    expect(went.headers.get('location')).toContain('https://lichess.org/oauth');
    const cookie = went.headers.get('set-cookie')!.split(';')[0];
    const r = await back(new Request('https://app.test/api/auth/lichess/callback?error=access_denied', { headers: { cookie } }));
    expect(r.headers.get('location')).toBe(`https://app.test${to}?account=failed#account-h`);
  }
});
