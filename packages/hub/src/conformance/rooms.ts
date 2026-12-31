// Mesh2Play — developed by Serot.Dev — MIT License
/** Rooms with seats. */
import { generateKeyPair } from '@mesh2play/proof';
import { verifyRevocation, verifySeat } from '../client';
import type { RoomEntry, RoomJoin } from '../types';
import { assert, expectError, type Kit } from './kit';

export async function roomsChecks({ o, check, uniq, user }: Kit): Promise<void> {
  const seated = (j: RoomJoin): RoomEntry => {
    if (!('seat' in j)) throw new Error(`expected a seat, got waiting place ${j.waiting.position}`);
    return j;
  };
  const waits = (j: RoomJoin, position: number) => assert('waiting' in j && j.waiting.position === position, `expected waiting place ${position}, got ${JSON.stringify(j)}`);

  await check('rooms: a room with seats signed by the hub; enter by code, list, leave, closed when empty', async () => {
    const type = o.rooms ? 'duel' : 'default';
    const [a, b] = [await user(), await user()];
    const key = await a.c.hubKey();
    assert(/^[0-9a-f]{64}$/.test(key), 'GET /v1/key');
    const made = await a.c.createRoom(a.k.publicKey, { type, settings: { map: 'dunes', n: 3 } });
    const r = made.room;
    assert(r.type === type && r.visibility === 'public' && r.owner === a.id && !r.locked && r.rev >= 1, `room ${JSON.stringify(r)}`);
    assert(/^[A-HJ-NP-Z2-9]{6}$/.test(r.code) && /^[0-9a-f]{16}$/.test(r.id), 'id and code');
    assert(verifySeat(key, made.seat, r.id, a.k.publicKey), 'the owner\'s seat verifies');
    const j = seated(await b.c.joinRoom(b.k.publicKey, { code: r.code.toLowerCase() }));
    assert(verifySeat(key, j.seat, r.id, b.k.publicKey) && !verifySeat(key, j.seat, r.id, a.k.publicKey), 'a seat is for one player');
    assert(j.room.members.map((m) => m.account).join() === `${a.id},${b.id}` && j.room.members.every((m) => !m.away), 'members, oldest first');
    const again = seated(await b.c.joinRoom(b.k.publicKey, { code: r.code })); // asking again just renews
    assert(again.room.members.length === 2, 'no second place for the same account');
    const listed = (await b.c.rooms(type, { map: 'dunes', n: 3 })).rooms.find((x) => x.id === r.id);
    assert(listed && listed.players === 2 && listed.code === r.code, `listed ${JSON.stringify(listed)}`);
    assert(!(await b.c.rooms(type, { map: 'snow' })).rooms.some((x) => x.id === r.id), 'filtered out');
    assert((await b.c.renewSeat(r.id, b.k.publicKey)).seat.player === b.k.publicKey, 'renewed');
    // An account is in a room once, where it entered last: another device, or another tab of the same
    // one, takes its place; the one before can neither renew it nor give it up.
    const phone = o.client(), k = generateKeyPair();
    await phone.login(b.email, b.password);
    await phone.registerKey(k.secretKey, k.publicKey);
    const moved = seated(await phone.joinRoom(k.publicKey, { code: r.code }));
    assert(moved.seat.player === k.publicKey && moved.room.members.length === 2 && moved.room.members.some((m) => m.account === b.id && m.player === k.publicKey) && moved.room.rev > again.room.rev, 'the place is on the phone now');
    await expectError(b.c.renewSeat(r.id, b.k.publicKey), 'elsewhere');
    await b.c.leaveRoom(r.id);
    assert((await phone.renewSeat(r.id, k.publicKey)).room.members.length === 2, 'leaving there does not take it from here');
    const tab = o.client();
    await tab.login(b.email, b.password);
    seated(await tab.joinRoom(k.publicKey, { code: r.code }));
    await expectError(phone.renewSeat(r.id, k.publicKey), 'elsewhere');
    seated(await b.c.joinRoom(b.k.publicKey, { code: r.code })); // back on the first: its place again
    await expectError(b.c.createRoom(a.k.publicKey, { type }), 'forbidden'); // someone else's key
    await expectError(b.c.createRoom(b.k.publicKey, { type: 'no-such-type' }), 'bad_request');
    await expectError(b.c.updateRoom(r.id, { map: 'x' }), 'forbidden'); // only the owner
    await b.c.leaveRoom(r.id);
    await expectError(b.c.renewSeat(r.id, b.k.publicKey), 'not_found');
    await a.c.leaveRoom(r.id);
    await expectError(a.c.room(r.id), 'not_found');
    await expectError(b.c.joinRoom(b.k.publicKey, { code: r.code }), 'not_found');
  });

  if (o.rooms) {
    await check('rooms: a full room has a waiting list; two asking for the last seat at once: one gets it', async () => {
      const [a, b, c, d] = [await user(), await user(), await user(), await user()];
      const r = (await a.c.createRoom(a.k.publicKey, { type: 'duel' })).room;
      const both = await Promise.all([b.c.joinRoom(b.k.publicKey, { code: r.code }), c.c.joinRoom(c.k.publicKey, { code: r.code })]);
      assert(both.filter((x) => 'seat' in x).length === 1 && both.filter((x) => 'waiting' in x).length === 1, `one seat, one waits: ${JSON.stringify(both)}`);
      const [inside, waiting] = 'seat' in both[0]! ? [b, c] : [c, b];
      waits(await d.c.joinRoom(d.k.publicKey, { code: r.code }), 2);
      assert((await a.c.room(r.id)).room.waiting === 2, 'two waiting');
      await inside.c.leaveRoom(r.id);
      waits(await d.c.joinRoom(d.k.publicKey, { code: r.code }), 2); // the place is for the first one waiting
      seated(await waiting.c.joinRoom(waiting.k.publicKey, { code: r.code }));
      waits(await d.c.joinRoom(d.k.publicKey, { code: r.code }), 1);
      await d.c.leaveRoom(r.id); // leaving the waiting list
      assert((await a.c.room(r.id)).room.waiting === 0, 'left the list');
    });

    await check('rooms: when the owner leaves, the player there longest owns it; a persistent room keeps its owner', async () => {
      const [a, b, c] = [await user(), await user(), await user()];
      const r = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'private' })).room;
      seated(await b.c.joinRoom(b.k.publicKey, { code: r.code }));
      await a.c.leaveRoom(r.id);
      const v = (await b.c.room(r.id)).room;
      assert(v.owner === b.id && v.members.length === 1, `new owner ${JSON.stringify(v)}`);
      await c.c.createGuild(`G${uniq()}`.slice(0, 20));
      const hall = (await c.c.createRoom(c.k.publicKey, { type: 'hall', invite: [a.id] })).room;
      assert(hall.visibility === 'guild' && hall.persistent && hall.invited.join() === a.id, `hall ${JSON.stringify(hall)}`);
      seated(await a.c.joinRoom(a.k.publicKey, { code: hall.code })); // invited by name
      await c.c.leaveRoom(hall.id);
      const kept = (await a.c.room(hall.id)).room;
      assert(kept.owner === c.id && kept.members.length === 1, 'the persistent room keeps its owner');
      await a.c.leaveRoom(hall.id);
      seated(await c.c.joinRoom(c.k.publicKey, { code: hall.code })); // kept when empty
      await expectError(a.c.createRoom(a.k.publicKey, { type: 'hall' }), 'forbidden'); // a guild room without a guild
    });

    await check('rooms: the owner kicks (a revocation peers check), bans, locks, hands over, edits settings', async () => {
      const [a, b, c] = [await user(), await user(), await user()];
      const key = await a.c.hubKey();
      const r = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'private' })).room;
      seated(await b.c.joinRoom(b.k.publicKey, { code: r.code }));
      await expectError(b.c.kickFromRoom(r.id, a.k.publicKey), 'forbidden');
      await expectError(a.c.kickFromRoom(r.id, a.k.publicKey), 'bad_request'); // not oneself
      const { revoked } = await a.c.kickFromRoom(r.id, b.k.publicKey);
      assert(verifyRevocation(key, revoked, r.id) && revoked.player === b.k.publicKey && !verifyRevocation(key, { ...revoked, before: revoked.before + 1 }, r.id), 'signed revocation');
      const v = (await a.c.room(r.id)).room;
      assert(v.revoked.length === 1 && v.revoked[0]!.sig === revoked.sig && v.members.length === 1, 'listed in the room');
      await expectError(b.c.renewSeat(r.id, b.k.publicKey), 'not_found');
      seated(await b.c.joinRoom(b.k.publicKey, { code: r.code })); // no ban: may come back
      await a.c.kickFromRoom(r.id, b.id, true); // by account, with a ban
      await expectError(b.c.joinRoom(b.k.publicKey, { code: r.code }), 'room_banned');
      assert((await a.c.lockRoom(r.id)).room.locked, 'locked');
      await expectError(c.c.joinRoom(c.k.publicKey, { code: r.code }), 'room_locked');
      await a.c.lockRoom(r.id, false);
      seated(await c.c.joinRoom(c.k.publicKey, { code: r.code }));
      await expectError(a.c.transferRoom(r.id, 'f'.repeat(64)), 'not_found');
      assert((await a.c.transferRoom(r.id, c.k.publicKey)).room.owner === c.id, 'handed over');
      await expectError(a.c.lockRoom(r.id), 'forbidden');
      const edited = (await c.c.updateRoom(r.id, { mode: 'ranked', n: 1.5, on: true })).room;
      assert(edited.settings.mode === 'ranked' && edited.settings.n === 1.5 && edited.rev > v.rev, 'settings');
      await expectError(c.c.updateRoom(r.id, { big: 'x'.repeat(5000) }), 'too_large');
    });

    await check('rooms: friends, guild and invite rooms; invite links with uses; reserved places', async () => {
      const [a, b, c, d, e] = [await user(), await user(), await user(), await user(), await user()];
      await a.c.requestFriend(b.id);
      await b.c.requestFriend(a.id);
      const fr = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'friends' })).room;
      await expectError(c.c.joinRoom(c.k.publicKey, { code: fr.code }), 'forbidden');
      seated(await b.c.joinRoom(b.k.publicKey, { code: fr.code }));
      await expectError(b.c.roomLink(fr.id), 'forbidden'); // only the owner links a friends room
      const inv = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'invite', invite: [c.id] })).room;
      await expectError(d.c.joinRoom(d.k.publicKey, { code: inv.code }), 'forbidden');
      seated(await c.c.joinRoom(c.k.publicKey, { code: inv.code }));
      await c.c.leaveRoom(inv.id);
      const link = await a.c.roomLink(inv.id, { uses: 1, expiresIn: 600 });
      for (let i = 1; i < 100; i++) await a.c.roomLink(inv.id);
      await expectError(a.c.roomLink(inv.id), 'limit_reached');
      assert(/^[0-9a-f]{24}$/.test(link.link) && link.uses === 1 && link.until > Date.now() - 120_000, `link ${JSON.stringify(link)}`);
      seated(await d.c.joinRoom(d.k.publicKey, { link: link.link }));
      seated(await d.c.joinRoom(d.k.publicKey, { link: link.link })); // a member asking again
      await expectError(e.c.joinRoom(e.k.publicKey, { link: link.link }), 'limit_reached');
      await expectError(e.c.joinRoom(e.k.publicKey, { link: 'a'.repeat(24) }), 'not_found');
      const [o2, x, y] = [await user(), await user(), await user()];
      const trio = (await o2.c.createRoom(o2.k.publicKey, { type: 'trio' })).room;
      assert(trio.reserved === 1 && trio.visibility === 'private', 'trio');
      seated(await x.c.joinRoom(x.k.publicKey, { code: trio.code }));
      waits(await y.c.joinRoom(y.k.publicKey, { code: trio.code }), 1); // the third place is reserved
      await o2.c.inviteToRoom(trio.id, [e.id]);
      seated(await e.c.joinRoom(e.k.publicKey, { code: trio.code })); // invited: may use it
    });

    await check('rooms: spectators apart from players; quick play by type and mode; validation', async () => {
      const [a, b, c, d] = [await user(), await user(), await user(), await user()];
      const mode = `m${uniq()}`.slice(0, 20);
      const q1 = seated(await a.c.quickPlay(a.k.publicKey, 'duel', mode)).room;
      assert(q1.visibility === 'public' && q1.settings.mode === mode, 'a new public room for the mode');
      const watch = seated(await c.c.joinRoom(c.k.publicKey, { code: q1.code }, 'spectator'));
      assert(watch.seat.as === 'spectator' && watch.room.members.some((m) => m.account === c.id && m.as === 'spectator'), 'spectator seat');
      await expectError(d.c.joinRoom(d.k.publicKey, { code: q1.code }, 'spectator'), 'room_full');
      assert(seated(await b.c.quickPlay(b.k.publicKey, 'duel', mode)).room.id === q1.id, 'fills the open room (spectators apart)');
      const q3 = seated(await d.c.quickPlay(d.k.publicKey, 'duel', mode)).room;
      assert(q3.id !== q1.id, 'a full room is not handed out');
      assert(seated(await a.c.quickPlay(a.k.publicKey, 'duel', mode)).room.id === q1.id, 'already in one: that one');
      const listed = (await a.c.rooms('duel', { mode })).rooms.map((r) => r.id);
      assert(listed[0] === q1.id && listed[1] === q3.id, `fullest first ${JSON.stringify(listed)}`);
      await expectError(a.c.quickPlay(a.k.publicKey, 'trio'), 'bad_request'); // no public rooms of that type
      await expectError(a.c.createRoom(a.k.publicKey, { type: 'trio', visibility: 'public' }), 'bad_request');
      await expectError(a.c.createRoom(a.k.publicKey, { type: 'duel', max: 3 }), 'bad_request');
      await expectError(a.c.call('POST', '/rooms/join', { code: 'AB', peer: a.k.publicKey }), 'bad_request');
    });

    await check('rooms: the room of a match, one for all of its players and nobody else, however many ask at once', async () => {
      const q = `conf-${uniq()}`, [a, b, out] = [await user(), await user(), await user()];
      await a.c.findMatch(q, 2, 100);
      assert((await b.c.findMatch(q, 2, 100)).status === 'matched', 'matched');
      const [ra, rb] = (await Promise.all([a, b].map((u) => u.c.matchRoom(u.k.publicKey, 'duel')))).map((r) => seated(r).room);
      assert(ra!.id === rb!.id && ra!.code === rb!.code, `the same room ${JSON.stringify([ra, rb])}`);
      const room = (await a.c.room(ra!.id)).room;
      assert(room.visibility === 'invite' && room.max === 2 && !room.persistent && JSON.stringify(room.members.map((m) => m.account).sort()) === JSON.stringify([a.id, b.id].sort()), 'the two of them, by invitation');
      assert(seated(await b.c.matchRoom(b.k.publicKey, 'duel')).room.id === room.id, 'asked again: the same');
      await expectError(out.c.matchRoom(out.k.publicKey, 'duel'), 'not_found');
      await expectError(out.c.joinRoom(out.k.publicKey, { code: room.code }), 'forbidden');
      await expectError(a.c.matchRoom(a.k.publicKey, 'nothing'), 'bad_request');
      // Of another type: another room, with only whoever asked for it (kept by nobody once it is empty).
      const other = seated(await a.c.matchRoom(a.k.publicKey, 'hall')).room;
      assert(other.id !== room.id && !other.persistent && other.members.length === 1, 'another type, another room');
      const many = await Promise.all([1, 2, 3].map(() => user()));
      for (const u of many) await u.c.findMatch(`${q}-3`, 3);
      await expectError(many[0]!.c.matchRoom(many[0]!.k.publicKey, 'duel'), 'bad_request'); // a type with fewer places than players
    });

    if (o.adminToken) await check('rooms: staff list and close rooms', async () => {
      const a = await user();
      const r = (await a.c.createRoom(a.k.publicKey, { type: 'duel', visibility: 'private' })).room;
      const all = (await a.c.adminRooms(o.adminToken, 'duel')).rooms;
      const mine = all.find((x) => x.id === r.id);
      assert(mine && mine.owner === a.id && mine.visibility === 'private' && mine.players === 1, `admin view ${JSON.stringify(mine)}`);
      await expectError(a.c.adminRooms(), 'forbidden');
      await a.c.adminCloseRoom(o.adminToken, r.id);
      await expectError(a.c.renewSeat(r.id, a.k.publicKey), 'not_found');
      await expectError(a.c.adminCloseRoom(o.adminToken, r.id), 'not_found');
    });
  }
}
