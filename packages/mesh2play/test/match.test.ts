// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { play, setup } from './players.js';

describe('looking for players close in skill (`rooms.match`)', () => {
  it('two that are close end in a room of their own; one that is far goes on looking, and may stop', async () => {
    const { join } = setup();
    const [a, b, far] = [await join({ account: true }), await join({ account: true }), await join({ account: true })];
    const looks = (w: typeof a, skill: number) => w.rooms.match({ type: 'duel', size: 2, skill });
    const alone = await looks(far, 9000), counts: number[] = [];
    expect(alone.waiting).toBe(1);
    const first = await looks(a, 1000), second = await looks(b, 1040);
    alone.on('change', (n) => counts.push(n));
    const [ra, rb] = await Promise.all([first.ready, second.ready]);
    expect(ra.id).toBe(rb.id);
    expect(a.room).toBe(ra);
    expect([ra.visibility, ra.max, ra.type]).toEqual(['invite', 2, 'duel']);
    await play([a, b], 400);
    expect(a.view('runner').has(b.me)).toBe(true); // in it together, playing
    await expect(far.rooms.join(ra.code)).rejects.toMatchObject({ code: 'forbidden' });
    const given = expect(alone.ready).rejects.toThrow('stopped looking');
    alone.cancel();
    await given;
    expect((await far.hub.matchStatus()).status).toBe('none');
    // Again, right after: not the room it was in, a new one.
    await a.room!.leave();
    await b.room!.leave();
    const again = await Promise.all([looks(a, 1000).then((m) => m.ready), looks(b, 1040).then((m) => m.ready)]);
    expect(again[0].id).toBe(again[1].id);
    expect(again[0].id).not.toBe(ra.id);
    for (const w of [a, b, far]) await w.leave();
  }, 30_000);

  it('nobody else comes: with `min`, the match starts with those there are, in a room for them alone', async () => {
    const { join } = setup();
    const [a, b] = [await join({ account: true }), await join({ account: true })];
    const look = (w: typeof a) => w.rooms.match({ type: 'royale', size: 40, min: 2, waitSeconds: 1 });
    const [ra, rb] = await Promise.all([look(a), look(b)].map(async (m) => (await m).ready));
    expect(ra!.id).toBe(rb!.id);
    expect([ra!.max, ra!.visibility]).toEqual([2, 'invite']);
    for (const w of [a, b]) await w.leave();
  }, 30_000);

  it('a party goes in together: its leader looks for everybody, whoever of them asks first; out of the queue, it goes back in by itself', async () => {
    const { join } = setup();
    const [lead, mate, solo] = [await join({ account: true }), await join({ account: true }), await join({ account: true })];
    await lead.hub.createParty(2);
    await lead.hub.inviteToParty(mate.account);
    await mate.hub.joinParty((await mate.hub.party()).invites[0]!.party);
    const o = { type: 'party', queue: 'dungeon', size: 3 };
    const waits = await mate.rooms.match({ ...o, party: true }); // before its leader
    expect(waits.waiting).toBe(0);
    const leads = await lead.rooms.match({ ...o, party: true });
    expect(leads.waiting).toBe(2);
    await lead.hub.cancelMatch(); // (as a hub that started over, or a tab that slept)
    const third = await solo.rooms.match(o);
    const rooms = await Promise.all([waits.ready, leads.ready, third.ready]);
    expect(new Set(rooms.map((r) => r.id)).size).toBe(1);
    expect(rooms[0].max).toBe(3);
    await play([lead, mate, solo], 400);
    expect([...lead.view('runner').keys()].sort()).toEqual([lead.me, mate.me, solo.me].sort());
    for (const w of [lead, mate, solo]) await w.leave();
  }, 40_000);
});
