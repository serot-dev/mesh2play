// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient, HubError } from '@mesh2play/hub';

/** A fake hub: `valid` is the only token it accepts; `/v1/me` answers 401 otherwise. */
function fake(answer?: (path: string) => Response | undefined) {
  let valid = 'new';
  let calls = 0;
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    calls++;
    const path = String(input).replace(/^.*\/v1/, '');
    const custom = answer?.(path);
    if (custom) return custom;
    if (path === '/auth/login') return Response.json({ error: 'invalid_credentials' }, { status: 401 });
    const auth = new Headers(init?.headers).get('authorization');
    return auth === `Bearer ${valid}` ? Response.json({ id: 'me' }) : Response.json({ error: 'unauthorized' }, { status: 401 });
  }) as typeof fetch;
  return { f, calls: () => calls, rotate: (t: string) => (valid = t) };
}

describe('HubClient', () => {
  it('20 calls failing at once with an expired token share one refresh', async () => {
    const hub = fake();
    let refreshes = 0;
    const c = new HubClient({ url: 'http://hub', token: 'old', fetch: hub.f, refreshToken: async () => (refreshes++, 'new') });
    const out = await Promise.all(Array.from({ length: 20 }, () => c.call<{ id: string }>('GET', '/me')));
    expect(out.every((r) => r.id === 'me')).toBe(true);
    expect(refreshes).toBe(1);
  });

  it('a wrong password is not a reason to refresh', async () => {
    const hub = fake();
    let refreshes = 0;
    const c = new HubClient({ url: 'http://hub', fetch: hub.f, refreshToken: async () => (refreshes++, 'new') });
    await expect(c.login('a@b.io', 'wrong-password')).rejects.toMatchObject({ code: 'invalid_credentials', status: 401 });
    expect(refreshes).toBe(0);
  });

  it('an HTML error page from a proxy is a HubError, not a SyntaxError', async () => {
    const html = (status: number) => new Response('<html><body>Bad gateway</body></html>', { status, headers: { 'content-type': 'text/html' } });
    const c = new HubClient({ url: 'http://hub', fetch: fake((p) => (p === '/health' ? html(502) : p === '/me' ? html(404) : html(200))).f });
    const err = await c.health().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HubError);
    expect(err).toMatchObject({ code: 'unavailable', status: 502 });
    await expect(c.me()).rejects.toMatchObject({ code: 'not_found', status: 404 }); // read by its status (Apache's own 404 page)
    await expect(c.friends()).rejects.toMatchObject({ code: 'bad_response' }); // 200 but not JSON
  });
  it('gives up after timeoutMs with HubError timeout, and a long poll gets its wait on top', async () => {
    const { HubClient: C, HubError: E } = await import('@mesh2play/hub');
    let seen = 0;
    const never: typeof fetch = (_i, init) => new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => { seen++; rej(new Error('aborted')); }));
    const c = new C({ url: 'http://hub', fetch: never, timeoutMs: 30 });
    const t = performance.now();
    const err = await c.health().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(E);
    expect((err as InstanceType<typeof E>).code).toBe('timeout');
    expect(performance.now() - t).toBeLessThan(1000);
    const slow = new C({ url: 'http://hub', fetch: (async (_i, init) => { await new Promise((r) => setTimeout(r, 80)); if (init?.signal?.aborted) throw new Error('aborted'); return new Response('{"messages":[]}'); }) as typeof fetch, timeoutMs: 30 });
    await expect(slow.call('GET', '/signal/poll?room=r&peer=p&after=0&wait=1')).resolves.toBeTruthy(); // 30 ms + 1 s for the wait
    expect(seen).toBe(1);
  });
});
