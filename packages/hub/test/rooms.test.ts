// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient, HubError, createHub } from '@mesh2play/hub';
import { generateKeyPair } from '@mesh2play/trust';

/** A hub in memory with these room limits, and a way to make signed-in players with a key. */
const make = (o: { maxRoomPeers?: number; roomLimits?: Record<string, number> }) => {
  const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, ...o });
  let n = 0;
  return async () => {
    const c = new HubClient({ url: 'http://hub.test', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    await c.register(`p${n++}@test.dev`, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, key: k.publicKey };
  };
};
const code = (p: Promise<unknown>) =>
  p.then(
    () => 'ok',
    (e: unknown) => (e instanceof HubError ? e.code : String(e)),
  );

describe('room limits', () => {
  it('a room holds 64 players by default: the 65th is refused, and gets in when someone has left', async () => {
    const player = make({});
    const inside = [];
    for (let i = 0; i < 64; i++) {
      const p = await player();
      expect(await code(p.c.announce('big', p.key))).toBe('ok');
      inside.push(p);
    }
    const late = await player();
    expect(await code(late.c.announce('big', late.key))).toBe('room_full');
    expect(await code(late.c.poll('big', late.key, 0))).toBe('room_full');
    // Honest case: everyone inside keeps announcing and polling without ever being refused.
    for (const p of inside.slice(0, 5)) {
      expect(await code(p.c.announce('big', p.key))).toBe('ok');
      expect(await code(p.c.poll('big', p.key, 0))).toBe('ok');
    }
  });

  it('roomLimits by prefix: the longest prefix wins, over maxRoomPeers', async () => {
    const player = make({ maxRoomPeers: 3, roomLimits: { 'race-': 2, 'race-big-': 4 } });
    const fill = async (room: string, n: number) => {
      const out = [];
      for (let i = 0; i < n; i++) {
        const p = await player();
        out.push(await code(p.c.announce(room, p.key)));
      }
      return out;
    };
    expect(await fill('race-1', 3)).toEqual(['ok', 'ok', 'room_full']);
    expect(await fill('race-big-1', 5)).toEqual(['ok', 'ok', 'ok', 'ok', 'room_full']);
    expect(await fill('other', 4)).toEqual(['ok', 'ok', 'ok', 'room_full']);
  });

  it('a player who left frees its place once its presence lapses (60 s without polling)', async () => {
    let t = 1_000_000;
    const hub = createHub({
      secret: 's'.repeat(40),
      bcryptCost: 4,
      ratePerMinute: 1e6,
      now: () => t,
      roomLimits: { 'duo-': 2 },
    });
    const player = async (n: number) => {
      const c = new HubClient({
        url: 'http://hub.test',
        fetch: (i, init) => hub.fetch(new Request(i, init)),
      });
      await c.register(`d${n}@test.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      return { c, key: k.publicKey };
    };
    const [a, b, c] = [await player(1), await player(2), await player(3)];
    await a.c.announce('duo-1', a.key);
    await b.c.announce('duo-1', b.key);
    expect(await code(c.c.announce('duo-1', c.key))).toBe('room_full');
    // `b` closed its tab; `a` keeps polling every 31 s.
    t += 31_000;
    await a.c.poll('duo-1', a.key, 0);
    expect(await code(c.c.announce('duo-1', c.key))).toBe('room_full');
    t += 31_000;
    await a.c.poll('duo-1', a.key, 0);
    expect(await code(c.c.announce('duo-1', c.key))).toBe('ok');
  });
});
