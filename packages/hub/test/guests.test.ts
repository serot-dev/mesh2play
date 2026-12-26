// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient, HubError } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

/** A hub in memory, its clock in our hands, with guests on (or off). */
const make = (guests?: { ttlDays?: number; perIpPerHour?: number; max?: number }) => {
  let t = 1_000_000;
  let ip = '198.51.100.1';
  const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, now: () => t, ipOf: () => ip, guests });
  const client = () => new HubClient({ url: 'http://hub.test', fetch: (input, init) => hub.fetch(new Request(input, init)) });
  return { hub, client, later: (ms: number) => (t += ms), from: (addr: string) => (ip = addr) };
};
const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof HubError ? e.code : String(e);
  }
};
const DAY = 86_400_000;

describe('guests', () => {
  it('are off unless the hub turns them on', async () => {
    const { client } = make();
    expect(await code(client().guest())).toBe('guests_disabled');
  });

  it('honest case: a guest who keeps playing is never deleted, however long it plays', async () => {
    const { client, later } = make({ ttlDays: 7 });
    const g = client();
    await g.guest();
    await g.createCharacter('Daily');
    for (let day = 0; day < 30; day++) {
      later(6 * DAY); // back every six days: never seven days away
      await g.renewSession(); // as the SDK does on every start
      expect((await g.me()).guest).toBe(true);
    }
    expect((await g.characters()).characters[0]!.name).toBe('Daily');
  });

  it('a guest away for longer than ttlDays is deleted: its session ends and its character name is free again', async () => {
    const { client, later } = make({ ttlDays: 7 });
    const g = client();
    await g.guest();
    await g.createCharacter('Wanderer');
    expect(await code(client().register('x@test.dev', 'a-good-password').then(() => undefined))).toBe('ok');
    const taken = client();
    await taken.guest();
    expect(await code(taken.createCharacter('wanderer'))).toBe('name_taken');
    later(7 * DAY + 1);
    expect(await code(g.me())).toBe('unauthorized');
    const fresh = client();
    await fresh.guest();
    expect((await fresh.createCharacter('Wanderer')).name).toBe('Wanderer');
  });

  it('a name held by a guest who left is freed for the next player, even if the guest never comes back to be checked', async () => {
    const { client, later } = make({ ttlDays: 7 });
    const g = client();
    await g.guest();
    await g.createCharacter('Ghost');
    later(8 * DAY);
    const u = client();
    await u.register('u@test.dev', 'a-good-password');
    expect((await u.createCharacter('Ghost')).name).toBe('Ghost');
  });

  it('an upgraded guest is a full account: never deleted for being away', async () => {
    const { client, later } = make({ ttlDays: 7 });
    const g = client();
    await g.guest();
    await g.upgrade('kept@test.dev', 'a-good-password');
    later(60 * DAY); // the session is long gone, the account is not
    const back = client();
    await back.login('kept@test.dev', 'a-good-password');
    expect((await back.me()).guest).toBe(false);
  });

  it('attack: making guests by the thousand stops at perIpPerHour per address and at max in all', async () => {
    const { client, later, from } = make({ perIpPerHour: 3, max: 5 });
    for (let i = 0; i < 3; i++) await client().guest();
    expect(await code(client().guest())).toBe('rate_limited');
    later(3_600_001); // an hour later, the same address may again
    from('198.51.100.2');
    await client().guest();
    await client().guest();
    expect(await code(client().guest())).toBe('guests_full'); // five guests at once at most
  });

  it('honest case: one address with many players (a school) still lets perIpPerHour guests in every hour', async () => {
    const { client, later } = make({ perIpPerHour: 2 });
    for (let hour = 0; hour < 5; hour++) {
      await client().guest();
      await client().guest();
      later(3_600_001);
    }
  });

  it('the snapshot keeps guests and when they were last seen', async () => {
    let t = 1_000_000;
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, now: () => t, guests: { ttlDays: 7 } });
    const c = new HubClient({ url: 'http://hub.test', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    await c.guest();
    const again = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, now: () => t, guests: { ttlDays: 7 }, restore: hub.snapshot() });
    const c2 = new HubClient({ url: 'http://hub.test', token: c.token, fetch: (i, init) => again.fetch(new Request(i, init)) });
    expect((await c2.me()).guest).toBe(true);
    t += 8 * DAY;
    expect(await code(c2.me())).toBe('unauthorized');
  });
});
