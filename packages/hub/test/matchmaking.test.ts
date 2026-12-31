// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient, type MatchView } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

/** A hub with a clock of its own, and a way to make signed-in players and parties. */
const make = () => {
  const clock = { t: 1_000_000 };
  const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, now: () => clock.t });
  let n = 0;
  const player = async () => {
    const c = new HubClient({ url: 'http://hub.test', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    return { c, id: (await c.register(`p${n++}@test.dev`, 'a-good-password')).account.id };
  };
  const party = async (size: number) => {
    const all = await Promise.all(Array.from({ length: size }, player)), [lead, ...mates] = all;
    const { id } = await lead!.c.createParty(size);
    for (const m of mates) {
      await lead!.c.inviteToParty(m.id);
      await m.c.joinParty(id);
    }
    return all;
  };
  return { clock, player, party };
};
const o = { min: 1, waitSeconds: 30 };
const playersOf = (m: MatchView) => (m.status === 'matched' ? m.players : []);

describe('a match that starts without everybody (`min`, `waitSeconds`)', () => {
  it('38 of 40, in parties of four and a pair: nothing before 30 s, then all of them at once, no party split', async () => {
    const { clock, party } = make();
    const parties = [...(await Promise.all(Array.from({ length: 9 }, () => party(4)))), await party(2)];
    const everyone = parties.flat();
    for (const p of parties) {
      await p[0]!.c.findMatch('royale', 40, 0, { ...o, party: true });
      clock.t += 1000;
    }
    for (; clock.t < 1_030_000; clock.t += 1000) expect((await parties[9]![0]!.c.matchStatus()).status).toBe('waiting');
    for (const p of parties) await p[0]!.c.matchStatus();
    const seen = await Promise.all(everyone.map((p) => p.c.matchStatus()));
    expect(new Set(seen.map((m) => (m.status === 'matched' ? m.room : m.status))).size).toBe(1);
    expect(playersOf(seen[0]!)).toEqual(everyone.map((p) => p.id).sort());
  });

  it('forty start at once; the one that comes next waits for its own 30 s, and starts alone', async () => {
    const { clock, player, party } = make();
    const parties = await Promise.all(Array.from({ length: 10 }, () => party(4))), late = await player();
    const asked: MatchView[] = [];
    for (const p of parties) asked.push(await p[0]!.c.findMatch('royale', 40, 0, { ...o, party: true }));
    expect(asked.map((m) => m.status)).toEqual([...Array<string>(9).fill('waiting'), 'matched']);
    expect(playersOf(asked[9]!)).toEqual(parties.flat().map((p) => p.id).sort());
    expect((await late.c.findMatch('royale', 40, 0, o)).status).toBe('waiting');
    clock.t += 29_000;
    expect((await late.c.matchStatus()).status).toBe('waiting');
    clock.t += 1000;
    expect(playersOf(await late.c.matchStatus())).toEqual([late.id]);
  });

  it('without waitSeconds, 30; a block keeps two apart even when the wait is over; a page that closed does not count', async () => {
    const { clock, player } = make();
    const [a, b, gone] = [await player(), await player(), await player()];
    await a.c.blockFriend(b.id);
    await gone.c.findMatch('q', 8, 0, { min: 2 });
    clock.t += 1000;
    for (const p of [a, b]) await p.c.findMatch('q', 8, 0, { min: 2 });
    clock.t += 15_000;
    await a.c.matchStatus();
    await b.c.matchStatus();
    clock.t += 15_000; // `gone` has not asked for 31 s
    expect([(await a.c.matchStatus()).status, (await b.c.matchStatus()).status]).toEqual(['waiting', 'waiting']);
    const c = await player();
    expect((await c.c.findMatch('q', 8, 0, { min: 2 })).status).toBe('matched');
  });
});
