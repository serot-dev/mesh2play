// Mesh2Play — developed by Serot.Dev — MIT License
import { beforeAll, describe, expect, it } from 'vitest';
import { HubError } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { merge, newProfile } from '../src/app/profile';
import type { Account as AccountClass } from '../src/app/account';

// The account's messages pick the page language from the address: give Node one.
let Account: typeof AccountClass;
beforeAll(async () => {
  Object.assign(globalThis, { location: new URL('http://game.test/?lang=en') });
  ({ Account } = await import('../src/app/account'));
});

/** A hub in memory, as the test page uses, with guests on or off. */
const hubWith = (guests?: { ttlDays?: number }) => {
  const hub = createHub({
    secret: 's'.repeat(40),
    bcryptCost: 4,
    ratePerMinute: 1e6,
    maxCharacters: 1,
    guests,
  });
  return {
    url: 'https://hub.test',
    fetch: ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch,
  };
};
const race = { track: 'castle', body: 'short' as const, place: 1, players: 3, time: 7000, coins: 12 };

describe('a guest', () => {
  it('races online with a runner name; its record stays on the device, never in the cloud save', async () => {
    const a = await Account.open(hubWith({ ttlDays: 7 }), false);
    await a.playAsGuest('Visitor');
    expect(a.guest).toBe(true);
    expect(a.runnerName).toBe('Visitor');
    await a.recordRace(race);
    expect(a.profile).toMatchObject({ races: 1, wins: 1, coins: 12, best: { castle: 7000 } });
    expect((await a.game.load()).version).toBe(0); // nothing on the hub
    await expect(a.game.save(0, a.profile)).rejects.toMatchObject({ code: 'guest' });
  });

  it('keeps its progress when it adds an email: the same runner, the record uploaded and added to', async () => {
    const hub = hubWith({ ttlDays: 7 });
    const a = await Account.open(hub, false);
    await a.playAsGuest('Keeper');
    await a.recordRace(race);
    await a.update((p) => ({ ...p, body: 'tall', palette: 2 }));
    await a.upgrade('keeper@test.dev', 'a-good-password');
    expect(a.guest).toBe(false);
    await a.recordRace({ ...race, place: 2, time: 6800, coins: 5 });
    const again = await Account.open(hub, false);
    await again.login('keeper@test.dev', 'a-good-password');
    expect(again.runnerName).toBe('Keeper');
    expect(again.profile).toMatchObject({
      body: 'tall',
      palette: 2,
      races: 2,
      wins: 1,
      coins: 17,
      best: { castle: 6800 },
    });
  });

  it('a taken runner name leaves the guest signed in, to choose another one', async () => {
    const hub = hubWith({ ttlDays: 7 });
    await (await Account.open(hub, false)).register('first@test.dev', 'a-good-password', 'Taken');
    const a = await Account.open(hub, false);
    await expect(a.playAsGuest('taken')).rejects.toMatchObject({ code: 'name_taken' });
    expect(a.signedIn && a.guest && a.runnerName === null).toBe(true);
    await a.chooseName('Other');
    expect(a.runnerName).toBe('Other');
  });

  it('on a hub without guests, fails with guests_disabled (the game then offers the time trial)', async () => {
    const a = await Account.open(hubWith(), false);
    const e = await a.playAsGuest('Nobody').catch((x: unknown) => x);
    expect(e instanceof HubError && e.code).toBe('guests_disabled');
    expect(a.signedIn).toBe(false);
  });

  it('merging adds the counts, keeps the best time per circuit and the guest last runner', () => {
    const cloud = { ...newProfile(), races: 3, wins: 1, coins: 40, best: { castle: 7000, jungle: 9000 } };
    const guest = {
      ...newProfile(),
      body: 'heavy' as const,
      palette: 1,
      races: 2,
      wins: 2,
      coins: 10,
      best: { castle: 6900, jungle: 9100, sprint: 3000 },
    };
    expect(merge(cloud, guest)).toEqual({
      body: 'heavy',
      palette: 1,
      races: 5,
      wins: 3,
      coins: 50,
      best: { castle: 6900, jungle: 9000, sprint: 3000 },
      owned: [],
      podium: {},
    });
  });
});
