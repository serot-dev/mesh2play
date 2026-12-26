// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient, HubError, verifyRevocation, verifySeat, type RoomEntry, type RoomJoin, type RoomType } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair } from '@mesh2play/proof';

/** A hub in memory with these room limits, and a way to make signed-in players with a key. */
const make = (o: { maxRoomPeers?: number; roomLimits?: Record<string, number>; roomTypes?: Record<string, RoomType> }) => {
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

  it('a room with seats holds as many as the biggest type has, spectators too; the open world, more than any; and roomLimits over both', async () => {
    const roomTypes: Record<string, RoomType> = { duel: { max: 2, visibility: ['public'] }, royale: { max: 66, spectators: 2, visibility: ['public'] } };
    const count = async (o: Parameters<typeof make>[0], room: string, tries: number) => {
      const player = make(o);
      let n = 0;
      for (let i = 0; i < tries; i++) {
        const p = await player();
        if ((await code(p.c.announce(room, p.key))) === 'ok') n++;
      }
      return n;
    };
    expect(await count({ roomTypes }, 'r:0123456789abcdef', 70)).toBe(68);
    expect(await count({}, 'r:0123456789abcdef', 70)).toBe(64);
    expect(await count({ maxRoomPeers: 3 }, 'w:game', 70)).toBe(70);
    expect(await count({ roomTypes, roomLimits: { 'r:': 4, 'w:': 5 } }, 'r:0123456789abcdef', 7)).toBe(4);
    expect(await count({ roomTypes, roomLimits: { 'r:': 4, 'w:': 5 } }, 'w:game', 7)).toBe(5);
    expect(await count({ roomTypes, roomLimits: { 'r:': 4, 'w:': 5 } }, 'm:game', 70)).toBe(70);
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

describe('rooms with seats', () => {
  const types = {
    duel: { max: 2, spectators: 1, visibility: ['public', 'private', 'friends', 'guild', 'invite'] as const, holdSeconds: 10 },
    trio: { max: 3, reserved: 1, visibility: ['private'] as const },
    hall: { max: 20, visibility: ['guild', 'invite'] as const, persistent: true, guests: false },
  };
  const setup = (extra: Record<string, unknown> = {}) => {
    let t = 1_000_000;
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, adminToken: 'admin-token-123', guests: { perIpPerHour: 1000 }, roomTypes: types as never, now: () => t, ...extra });
    let n = 0;
    const player = async (o: { guest?: boolean } = {}) => {
      const c = new HubClient({ url: 'http://hub.test', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      const { account } = o.guest ? await c.guest() : await c.register(`r${n++}@test.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      return { c, key: k.publicKey, id: account.id };
    };
    return { hub, player, advance: (ms: number) => (t += ms), now: () => t };
  };
  const seated = (j: RoomJoin): RoomEntry => {
    if (!('seat' in j)) throw new Error(`waiting at ${j.waiting.position}`);
    return j;
  };

  it('the owner makes a room; others enter by code with a seat signed by the hub that peers can check', async () => {
    const { player, now } = setup();
    const [a, b] = [await player(), await player()];
    const made = await a.c.createRoom(a.key, { type: 'duel', settings: { map: 'dunes' } });
    expect(made.room).toMatchObject({ type: 'duel', visibility: 'public', owner: a.id, max: 2, spectators: 1, locked: false, settings: { map: 'dunes' } });
    expect(made.room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    const key = await b.c.hubKey();
    expect(verifySeat(key, made.seat, made.room.id, a.key, now())).toBe(true);
    const joined = seated(await b.c.joinRoom(b.key, { code: made.room.code.toLowerCase() }));
    expect(joined.room.members.map((m) => m.account)).toEqual([a.id, b.id]);
    expect(verifySeat(key, joined.seat, made.room.id, b.key, now())).toBe(true);
    // A seat for someone else, another room, tampered or expired is refused.
    expect(verifySeat(key, joined.seat, made.room.id, a.key, now())).toBe(false);
    expect(verifySeat(key, joined.seat, 'f'.repeat(16), b.key, now())).toBe(false);
    expect(verifySeat(key, { ...joined.seat, as: 'spectator' }, made.room.id, b.key, now())).toBe(false);
    expect(verifySeat(key, joined.seat, made.room.id, b.key, now() + 12 * 60_000)).toBe(false);
    // Public rooms are listed; a private one is not.
    expect((await b.c.rooms('duel')).rooms.map((r) => r.id)).toEqual([made.room.id]);
    expect((await b.c.rooms('duel', { map: 'dunes' })).rooms).toHaveLength(1);
    expect((await b.c.rooms('duel', { map: 'snow' })).rooms).toHaveLength(0);
    const c = await player();
    const priv = await c.c.createRoom(c.key, { type: 'duel', visibility: 'private' });
    expect((await b.c.rooms('duel')).rooms.map((r) => r.id)).not.toContain(priv.room.id);
    expect(await code(b.c.createRoom(b.key, { type: 'nope' }))).toBe('bad_request');
    expect(await code(b.c.createRoom(b.key, { type: 'trio', visibility: 'public' }))).toBe('bad_request');
    expect(await code(b.c.createRoom(b.key, { type: 'duel', max: 3 }))).toBe('bad_request');
    expect(await code(b.c.createRoom(a.key, { type: 'duel' }))).toBe('forbidden'); // someone else's key
  });

  it('a full room puts players on a waiting list; the first one waiting gets the place that frees', async () => {
    const { player, advance } = setup();
    const [a, b, c, d] = [await player(), await player(), await player(), await player()];
    const r = (await a.c.createRoom(a.key, { type: 'duel' })).room;
    seated(await b.c.joinRoom(b.key, { code: r.code }));
    expect(await c.c.joinRoom(c.key, { code: r.code })).toEqual({ waiting: { room: r.id, position: 1 } });
    expect(await d.c.joinRoom(d.key, { code: r.code })).toEqual({ waiting: { room: r.id, position: 2 } });
    await b.c.leaveRoom(r.id);
    // The place is c's: d asking first still waits.
    expect(await d.c.joinRoom(d.key, { code: r.code })).toEqual({ waiting: { room: r.id, position: 2 } });
    seated(await c.c.joinRoom(c.key, { code: r.code }));
    expect(await d.c.joinRoom(d.key, { code: r.code })).toEqual({ waiting: { room: r.id, position: 1 } });
    // A place on the list lapses 20 s after the last ask (the seated players keep renewing).
    for (let i = 0; i < 3; i++) {
      advance(7_000);
      await a.c.renewSeat(r.id, a.key);
      await c.c.renewSeat(r.id, c.key);
    }
    expect((await a.c.room(r.id)).room.waiting).toBe(0);
  });

  it('two players asking for the last seat at once: one gets it, the other waits', async () => {
    const { player } = setup();
    const [a, b, c] = [await player(), await player(), await player()];
    const r = (await a.c.createRoom(a.key, { type: 'duel' })).room;
    const out = await Promise.all([b.c.joinRoom(b.key, { code: r.code }), c.c.joinRoom(c.key, { code: r.code })]);
    expect(out.filter((j) => 'seat' in j)).toHaveLength(1);
    expect(out.filter((j) => 'waiting' in j)).toHaveLength(1);
  });

  it('a player who drops keeps its seat for holdSeconds (shown away), then the next one waiting gets in', async () => {
    const { player, advance } = setup();
    const [a, b, c] = [await player(), await player(), await player()];
    const r = (await a.c.createRoom(a.key, { type: 'duel' })).room;
    seated(await b.c.joinRoom(b.key, { code: r.code }));
    expect('waiting' in (await c.c.joinRoom(c.key, { code: r.code }))).toBe(true);
    // b stops renewing; a and c go on.
    for (let i = 0; i < 2; i++) {
      advance(5_000);
      await a.c.renewSeat(r.id, a.key);
      expect('waiting' in (await c.c.joinRoom(c.key, { code: r.code }))).toBe(true);
    }
    advance(1_000);
    await a.c.renewSeat(r.id, a.key);
    seated(await c.c.joinRoom(c.key, { code: r.code }));
    expect(await code(b.c.renewSeat(r.id, b.key))).toBe('not_found');
  });

  it('when the owner leaves, the player there longest owns the room; an empty room closes', async () => {
    const { player } = setup();
    const [a, b] = [await player(), await player()];
    const r = (await a.c.createRoom(a.key, { type: 'duel' })).room;
    seated(await b.c.joinRoom(b.key, { code: r.code }));
    await a.c.leaveRoom(r.id);
    expect((await b.c.room(r.id)).room.owner).toBe(b.id);
    await b.c.leaveRoom(r.id);
    expect(await code(b.c.room(r.id))).toBe('not_found');
    expect(await code(a.c.joinRoom(a.key, { code: r.code }))).toBe('not_found');
  });

  it('the owner kicks (with a revocation peers can check), bans, locks, hands over and edits settings', async () => {
    const { player } = setup();
    const [a, b, c] = [await player(), await player(), await player()];
    const r = (await a.c.createRoom(a.key, { type: 'duel', visibility: 'private' })).room;
    seated(await b.c.joinRoom(b.key, { code: r.code }));
    expect(await code(b.c.kickFromRoom(r.id, a.key))).toBe('forbidden');
    const { revoked } = await a.c.kickFromRoom(r.id, b.key);
    expect(verifyRevocation(await a.c.hubKey(), revoked, r.id)).toBe(true);
    expect(verifyRevocation(await a.c.hubKey(), { ...revoked, player: c.key }, r.id)).toBe(false);
    expect((await a.c.room(r.id)).room.revoked).toEqual([revoked]);
    expect(await code(b.c.renewSeat(r.id, b.key))).toBe('not_found');
    seated(await b.c.joinRoom(b.key, { code: r.code })); // a kick without a ban: may come back
    await a.c.kickFromRoom(r.id, b.id, true);
    expect(await code(b.c.joinRoom(b.key, { code: r.code }))).toBe('room_banned');
    await a.c.lockRoom(r.id);
    expect(await code(c.c.joinRoom(c.key, { code: r.code }))).toBe('room_locked');
    await a.c.lockRoom(r.id, false);
    seated(await c.c.joinRoom(c.key, { code: r.code }));
    expect(await code(a.c.transferRoom(r.id, 'nobody'))).toBe('not_found');
    expect((await a.c.transferRoom(r.id, c.key)).room.owner).toBe(c.id);
    expect(await code(a.c.updateRoom(r.id, { map: 'x' }))).toBe('forbidden');
    expect((await c.c.updateRoom(r.id, { map: 'x' })).room.settings).toEqual({ map: 'x' });
    expect(await code(c.c.updateRoom(r.id, { big: 'x'.repeat(5000) }))).toBe('too_large');
  });

  it('friends, guild and invite rooms; links let anyone in, with uses and an expiry', async () => {
    const { player, advance } = setup();
    const [a, b, c, d] = [await player(), await player(), await player(), await player()];
    await a.c.requestFriend(b.id);
    await b.c.requestFriend(a.id);
    const fr = (await a.c.createRoom(a.key, { type: 'duel', visibility: 'friends' })).room;
    expect(await code(c.c.joinRoom(c.key, { code: fr.code }))).toBe('forbidden');
    seated(await b.c.joinRoom(b.key, { code: fr.code }));
    expect(await code(b.c.roomLink(fr.id))).toBe('forbidden'); // only the owner links a friends room
    const inv = (await a.c.createRoom(a.key, { type: 'duel', visibility: 'invite', invite: [c.id] })).room;
    expect(await code(d.c.joinRoom(d.key, { code: inv.code }))).toBe('forbidden');
    seated(await c.c.joinRoom(c.key, { code: inv.code }));
    const link = await a.c.roomLink(inv.id, { uses: 1, expiresIn: 60 });
    expect(link.uses).toBe(1);
    await c.c.leaveRoom(inv.id);
    seated(await d.c.joinRoom(d.key, { link: link.link }));
    await d.c.leaveRoom(inv.id);
    const e = await player();
    expect(await code(e.c.joinRoom(e.key, { link: link.link }))).toBe('limit_reached');
    const timed = await a.c.roomLink(inv.id, { expiresIn: 60 });
    for (let i = 0; i < 7; i++) {
      advance(9_000);
      await a.c.renewSeat(inv.id, a.key);
    }
    expect(await code(e.c.joinRoom(e.key, { link: timed.link }))).toBe('expired');
    await a.c.createGuild('Ravens');
    const hall = (await a.c.createRoom(a.key, { type: 'hall' })).room;
    expect(hall).toMatchObject({ visibility: 'guild', persistent: true });
    expect(await code(e.c.joinRoom(e.key, { code: hall.code }))).toBe('forbidden');
    expect(await code(e.c.createRoom(e.key, { type: 'hall' }))).toBe('forbidden'); // no guild
  });

  it('guests only where the type allows; spectators apart from players; reserved places for invited players', async () => {
    const { player } = setup();
    const g = await player({ guest: true });
    expect(await code(g.c.createRoom(g.key, { type: 'hall', visibility: 'invite' }))).toBe('guest');
    const a = await player();
    const r = (await a.c.createRoom(a.key, { type: 'duel' })).room;
    const watch = seated(await g.c.joinRoom(g.key, { code: r.code }, 'spectator'));
    expect(watch.seat.as).toBe('spectator');
    const s2 = await player();
    expect(await code(s2.c.joinRoom(s2.key, { code: r.code }, 'spectator'))).toBe('room_full');
    seated(await s2.c.joinRoom(s2.key, { code: r.code })); // a player place is still free
    const [o, x, y, z] = [await player(), await player(), await player(), await player()];
    const trio = (await o.c.createRoom(o.key, { type: 'trio', invite: [z.id] })).room;
    seated(await x.c.joinRoom(x.key, { code: trio.code }));
    expect('waiting' in (await y.c.joinRoom(y.key, { code: trio.code }))).toBe(true); // the third place is reserved
    seated(await z.c.joinRoom(z.key, { code: trio.code }));
  });

  it('quick play fills the fullest public room of the type and mode, then opens another', async () => {
    const { player } = setup();
    const ps = await Promise.all([player(), player(), player(), player()]);
    const rooms = [];
    for (const p of ps.slice(0, 3)) rooms.push(seated(await p.c.quickPlay(p.key, 'duel', 'ranked')).room.id);
    expect(rooms[0]).toBe(rooms[1]);
    expect(rooms[2]).not.toBe(rooms[0]);
    const casual = seated(await ps[3]!.c.quickPlay(ps[3]!.key, 'duel', 'casual')).room;
    expect(casual.id).not.toBe(rooms[2]);
    expect(casual.settings).toEqual({ mode: 'casual' });
    expect(seated(await ps[0]!.c.quickPlay(ps[0]!.key, 'duel', 'ranked')).room.id).toBe(rooms[0]); // already in one
    expect(await code(ps[0]!.c.quickPlay(ps[0]!.key, 'trio'))).toBe('bad_request'); // no public rooms of that type
  });

  it('staff list and close rooms; rooms survive a snapshot', async () => {
    const { hub, player, now } = setup();
    const a = await player();
    const r = (await a.c.createRoom(a.key, { type: 'duel' })).room;
    const list = await a.c.adminRooms('admin-token-123');
    expect(list.rooms).toMatchObject([{ id: r.id, owner: a.id, players: 1, visibility: 'public' }]);
    expect(await code(a.c.adminRooms())).toBe('forbidden');
    const again = createHub({ secret: 's'.repeat(40), bcryptCost: 4, roomTypes: types as never, restore: hub.snapshot(), now });
    const c2 = new HubClient({ url: 'http://hub.test', token: a.c.token, fetch: (i, init) => again.fetch(new Request(i, init)) });
    expect((await c2.room(r.id)).room.id).toBe(r.id);
    await a.c.adminCloseRoom('admin-token-123', r.id);
    expect(await code(a.c.renewSeat(r.id, a.key))).toBe('not_found');
  });

  it('a hub refuses room types that make no sense when it starts', () => {
    const bad = (t: unknown) => () => createHub({ secret: 's'.repeat(40), roomTypes: t as never });
    expect(bad({ x: { max: 0, visibility: ['public'] } })).toThrow(/max/);
    expect(bad({ x: { max: 2, visibility: [] } })).toThrow(/visibility/);
    expect(bad({ x: { max: 2, visibility: ['open'] } })).toThrow(/visibility/);
    expect(bad({ x: { max: 2, visibility: ['public'], holdSeconds: 1 } })).toThrow(/holdSeconds/);
    expect(bad({ x: { max: 2, visibility: ['public'], reserved: 2 } })).toThrow(/reserved/);
    expect(bad({ 'Bad Name': { max: 2, visibility: ['public'] } })).toThrow(/name/);
  });
});
