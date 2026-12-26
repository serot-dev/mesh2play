// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { generateKeyPair } from '@mesh2play/proof';
import { DEFAULT_ICE_SERVERS, HubClient } from '@mesh2play/hub';
import { createHub, type HubOptions } from '@mesh2play/hub/server';

/** A hub and a signed-in player on it. */
async function player(extra: Partial<HubOptions> = {}) {
  const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000, ...extra });
  const c = new HubClient({
    url: 'http://hub.test',
    fetch: (input, init) => hub.fetch(new Request(input, init)),
  });
  await c.register(`p${Math.random().toString(36).slice(2)}@test.dev`, 'a-good-password');
  const k = generateKeyPair();
  await c.registerKey(k.secretKey, k.publicKey);
  return c;
}

describe('STUN and TURN for the players (GET /v1/ice)', () => {
  it('by default the hub hands out free public STUN servers, and no TURN', async () => {
    const got = await (await player()).iceServers();
    expect(got.iceServers).toEqual(DEFAULT_ICE_SERVERS);
    expect(got.ttl).toBe(0);
  });

  it('the list is the developer’s: replaced, or emptied', async () => {
    expect((await (await player({ iceServers: [] })).iceServers()).iceServers).toEqual([]);
    const own = await (await player({ iceServers: [{ urls: 'stun:stun.mygame.test:3478' }] })).iceServers();
    expect(own.iceServers).toEqual([{ urls: ['stun:stun.mygame.test:3478'] }]);
  });

  it('a TURN is added to the STUN servers as a plan B, never in their place', async () => {
    const got = await (
      await player({ turn: { urls: ['turns:turn.test:5349'], secret: 'x'.repeat(16) } })
    ).iceServers();
    expect(got.iceServers.slice(0, DEFAULT_ICE_SERVERS.length)).toEqual(DEFAULT_ICE_SERVERS);
    expect(got.iceServers.at(-1)!.urls).toEqual(['turns:turn.test:5349']);
    expect(got.ttl).toBe(43_200); // 12 h by default
  });

  it('a mistake in the settings stops the hub at start-up instead of failing for players later', () => {
    const make = (extra: Partial<HubOptions>) => () => createHub({ secret: 's'.repeat(40), ...extra });
    expect(make({ iceServers: [{ urls: 'http://stun.test' }] })).toThrow(/iceServers/);
    expect(make({ iceServers: [{ urls: [] }] })).toThrow(/iceServers/);
    expect(make({ turn: { urls: ['stun:x.test'], secret: 'x'.repeat(16) } })).toThrow(/turn/);
    expect(make({ turn: { urls: ['turn:x.test'], secret: 'short' } })).toThrow(/turn/);
  });
});
