import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as lichess } from '@/app/api/lichess/games/route';
import { GET as chesscom } from '@/app/api/chesscom/games/route';

const req = (path: string) => new NextRequest(`http://localhost${path}`);
const mock = (status: number, body = '') => {
  const f = vi.fn(async () => new Response(body, { status }));
  vi.stubGlobal('fetch', f);
  return f;
};
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('lichess proxy', () => {
  it('400 on bad username', async () => {
    mock(200);
    expect((await lichess(req('/api/lichess/games?username=a'))).status).toBe(400);
  });
  it('429 -> 429 with Retry-After', async () => {
    mock(429);
    const r = await lichess(req('/api/lichess/games?username=magnus'));
    expect(r.status).toBe(429);
    expect(r.headers.get('Retry-After')).toBe('60');
  });
  it('sends User-Agent and evals=true', async () => {
    const f = mock(200, '{}');
    const r = await lichess(req('/api/lichess/games?username=magnus&max=5'));
    expect(r.headers.get('Content-Type')).toBe('application/x-ndjson');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('evals=true');
    expect((init.headers as Record<string, string>)['User-Agent']).toBe('Takeback/0.1');
  });
});

describe('chesscom proxy', () => {
  it('400 on bad month, month path, 404 passthrough', async () => {
    mock(200, '{}');
    expect((await chesscom(req('/api/chesscom/games?username=Hikaru&year=2024&month=13'))).status).toBe(400);
    const f = mock(200, '{}');
    await chesscom(req('/api/chesscom/games?username=Hikaru&year=2024&month=03'));
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('https://api.chess.com/pub/player/hikaru/games/2024/03');
    mock(404);
    expect((await chesscom(req('/api/chesscom/games?username=Hikaru'))).status).toBe(404);
  });
  it('502 when upstream fetch rejects', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network'); }));
    expect((await chesscom(req('/api/chesscom/games?username=Hikaru'))).status).toBe(502);
    expect((await lichess(req('/api/lichess/games?username=magnus'))).status).toBe(502);
  });
  it('504 when upstream times out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new DOMException('timed out', 'TimeoutError'); }));
    expect((await chesscom(req('/api/chesscom/games?username=Hikaru'))).status).toBe(504);
    expect((await lichess(req('/api/lichess/games?username=magnus'))).status).toBe(504);
  });
});
