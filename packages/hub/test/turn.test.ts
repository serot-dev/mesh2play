// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it, vi } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { cloudflareTurn, createHub, turnOnly, type TurnProvider } from '@mesh2play/hub/server';
import { generateKeyPair } from '@mesh2play/proof';
import { CF_KEY, CF_TOKEN, CF_TURN_URLS, cloudflareTurnMock } from './cloudflare-turn-mock.mjs';

/** A hub with `turnProvider`, its clock moved by hand, and a way to sign players in. */
function setup(turnProvider: TurnProvider) {
  let t = Date.now();
  const hub = createHub({
    secret: 's'.repeat(40),
    bcryptCost: 4,
    ratePerMinute: 100_000,
    iceServers: [],
    turnProvider,
    now: () => t,
  });
  const player = async () => {
    const c = new HubClient({
      url: 'http://hub.test',
      fetch: (input, init) => hub.fetch(new Request(input, init)),
    });
    await c.register(`p${Math.random().toString(36).slice(2)}@test.dev`, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return c;
  };
  return { player, later: (ms: number) => (t += ms) };
}

describe('TURN providers', () => {
  it('cloudflareTurn asks Cloudflare once per player and half-life, and keeps only TURN with credentials', async () => {
    const api = cloudflareTurnMock();
    const { player, later } = setup(
      cloudflareTurn({ keyId: CF_KEY, apiToken: CF_TOKEN, ttl: 3600, fetch: api as typeof fetch }),
    );
    const a = await player();
    const first = await a.iceServers();
    expect(first.iceServers).toEqual([
      { urls: CF_TURN_URLS, username: 'cf-user-1', credential: 'cf-pass-1' },
    ]);
    expect(first.ttl).toBe(3600);
    await Promise.all([a.iceServers(), a.iceServers(), a.iceServers()]);
    expect(api.calls()).toBe(1);
    later(1000 * 60 * 20);
    expect((await a.iceServers()).ttl).toBeLessThan(3600); // the same ones, with less time left
    expect(api.calls()).toBe(1);
    later(1000 * 60 * 11); // past half their life: new ones
    expect((await a.iceServers()).iceServers[0]!.username).toBe('cf-user-2');
    expect(JSON.stringify(await a.iceServers())).not.toContain(CF_TOKEN);
  });

  it('a failing provider leaves players with STUN, is left alone for 30 s, then asked again', async () => {
    let fail = true;
    let asked = 0;
    const provider: TurnProvider = {
      name: 'flaky',
      ttl: 3600,
      async credentials() {
        asked++;
        if (fail) throw new Error('down');
        return [{ urls: ['turn:t.test:3478'], username: 'u', credential: 'c' }];
      },
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { player, later } = setup(provider);
    const a = await player();
    expect(await a.iceServers()).toEqual({ iceServers: [], ttl: 0 });
    expect(await a.iceServers()).toEqual({ iceServers: [], ttl: 0 });
    expect(asked).toBe(1);
    expect(warn).toHaveBeenCalledTimes(1);
    fail = false;
    later(31_000);
    expect((await a.iceServers()).iceServers).toHaveLength(1);
    warn.mockRestore();
  });

  it('turnOnly keeps TURN servers with credentials, checked, and drops the rest', () => {
    expect(
      turnOnly([
        { urls: ['stun:s.test:3478'] },
        { urls: ['turn:a.test:3478', 'http://x', 'turns:a.test:443'], username: 'u', credential: 'c' },
        { urls: 'turn:b.test:3478', username: 'u' },
        { urls: ['turn:c d'], username: 'u', credential: 'c' },
        null,
        'x',
      ]),
    ).toEqual([{ urls: ['turn:a.test:3478', 'turns:a.test:443'], username: 'u', credential: 'c' }]);
    expect(turnOnly({ urls: 'turn:a.test' })).toEqual([]);
  });

  it('cloudflareTurn refuses settings that cannot work, and API errors become failures', async () => {
    expect(() => cloudflareTurn({ keyId: 'bad key', apiToken: CF_TOKEN })).toThrow();
    expect(() => cloudflareTurn({ keyId: CF_KEY, apiToken: 'short' })).toThrow();
    const wrong = cloudflareTurn({
      keyId: CF_KEY,
      apiToken: 'a-wrong-token-123456',
      fetch: cloudflareTurnMock() as typeof fetch,
    });
    await expect(wrong.credentials('acc')).rejects.toThrow(/401/);
  });
});

describe('CORS', () => {
  it('answers the preflight of an allowed page, which the browser may keep for 10 minutes; other pages get nothing', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, allowedOrigins: ['https://game.test'] });
    const ask = (origin: string) =>
      hub.fetch(
        new Request('http://hub.test/v1/signal/poll?room=r&peer=p&after=0', {
          method: 'OPTIONS',
          headers: { origin },
        }),
      );
    const ok = await ask('https://game.test');
    expect(ok.status).toBe(204);
    expect(ok.headers.get('access-control-allow-origin')).toBe('https://game.test');
    expect(ok.headers.get('access-control-max-age')).toBe('600');
    const other = await ask('https://other.test');
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
  });
});
