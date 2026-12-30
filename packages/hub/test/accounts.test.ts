// Mesh2Play — developed by Serot.Dev — MIT License
/** Accounts and what hangs from them, over time (the conformance suite checks the rest in both hubs). */
import { describe, expect, it } from 'vitest';
import { HubClient, type BeaconView } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { BeaconVerifier, generateKeyPair } from '@mesh2play/proof';
import { AuthService } from '../src/auth/service';
import { MemoryAccountStore } from '../src/auth/store';

const WEEK = 604_800_000, MINUTE = 60_000;

describe('accounts', () => {
  it('the beacon never repeats: another chain each week, and each value follows from its commitment', async () => {
    let t = 1000 * WEEK;
    const hub = createHub({ secret: 's'.repeat(40), now: () => t });
    const c = new HubClient({ url: 'http://h', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    const at = async (when: number): Promise<BeaconView> => {
      t = when;
      return c.beacon();
    };
    const first = await at(1000 * WEEK), later = await at(1000 * WEEK + 90 * MINUTE), last = await at(1001 * WEEK - 1), next = await at(1001 * WEEK), same = await at(1001 * WEEK + 90 * MINUTE);
    const v = new BeaconVerifier(first.commitment);
    for (const b of [first, later, last]) expect(v.accept(b.epoch, b.value)).toBe(true);
    expect([first.season, first.epoch, last.epoch, next.season, next.epoch]).toEqual([1000, 1, 10_080, 1001, 1]);
    expect(first.value).not.toBe(first.commitment);
    expect(new Set([first, later, last, next, same].map((b) => b.value)).size).toBe(5);
    expect(new BeaconVerifier(next.commitment).accept(same.epoch, same.value)).toBe(true);
  });

  it('a password is tried five times however many attempts come at once', async () => {
    const svc = new AuthService({ store: new MemoryAccountStore(), sessionSecret: 's'.repeat(40) });
    const r = await svc.register('ana@mail.com', 'a-good-password');
    if (!r.ok) throw new Error('register');
    const errors = async (tries: Promise<{ ok: boolean; error?: string }>[]) => (await Promise.all(tries)).map((x) => x.error);
    const logins = await errors(Array.from({ length: 8 }, (_, i) => svc.login('ana@mail.com', `wrong-${i}-password`)));
    expect(logins.filter((e) => e === 'locked')).toHaveLength(4); // the fifth locks, and says so
    const changes = await errors(Array.from({ length: 8 }, (_, i) => svc.changePassword(r.account.id, `wrong-${i}-password`, 'another-password')));
    expect(changes.filter((e) => e === 'locked')).toHaveLength(4);
  });

  it('boxes and offline sessions made up have an end; an opinion that does not count is not kept', async () => {
    const mk = (restore?: string) => createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e9, ...(restore ? { restore } : {}) });
    let hub = mk();
    const c = new HubClient({ url: 'http://h', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    await c.register('p@test.dev', 'a-good-password');
    const box = (boxId: string, n = 0) => c.call('POST', '/loot/claim', { boxId, n });
    for (let i = 0; i < 9999; i++) await box(`made-up-${i}`);
    hub = mk(hub.snapshot()); // counted again after a restart
    await c.call('POST', '/offline/sync', { checkpoint: 'c', head: 'h', length: 1 });
    await expect(box('one-more')).rejects.toMatchObject({ code: 'limit_reached' });
    await box('made-up-1', 1);
    expect(await c.call('POST', '/reports', { player: 'ab'.repeat(32), kind: 'agree' })).toEqual({ recorded: false });
    expect(hub.snapshot()).not.toContain('ab'.repeat(32));
  });

  it('a key retired long ago is free again; a kept room closes with its owner', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, roomTypes: { hall: { max: 4, visibility: ['private'], persistent: true } } });
    const player = async (n: number) => {
      const c = new HubClient({ url: 'http://h', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      await c.register(`p${n}@test.dev`, 'a-good-password');
      return c;
    };
    const a = await player(1), b = await player(2);
    const old = generateKeyPair();
    await a.registerKey(old.secretKey, old.publicKey);
    let k = old;
    for (let i = 0; i < 105; i++) {
      k = generateKeyPair();
      await a.registerKey(k.secretKey, k.publicKey);
    }
    await b.registerKey(old.secretKey, old.publicKey);
    expect((await b.me()).keys).toEqual([old.publicKey]);
    const { room } = await a.createRoom(k.publicKey, { type: 'hall' });
    await a.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    await expect(b.joinRoom(old.publicKey, { code: room.code })).rejects.toMatchObject({ code: 'not_found' });
  });
});
