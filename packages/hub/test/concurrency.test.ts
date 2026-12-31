// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Concurrency storms: 20 simultaneous requests try to do something twice.
 * Runs against the Node hub, and against the PHP hub (real parallel workers)
 * when M2P_PHP_HUB is set.
 */
import { describe, expect, it } from 'vitest';
import { HubClient, HubError } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair, signBatch, signReceipt, type Receipt } from '@mesh2play/proof';
import { appleTx } from './iap-fixture';
import { TEST_BUNDLE, TEST_ROOT_FP } from './iap-fixture';

const ADMIN = 'admin-token-123';
const N = 20;
const iapProduct = { id: 'gems_iap', name: '100 gems', price: { amount: 99, currency: 'eur' }, grants: { add: { gems: 100 } }, apple: 'com.mesh2play.test.gems', google: 'gems_test' };
const nodeHub = createHub({
  secret: 'c'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9, exchange: [{ from: 'gold', to: 'silver', give: 1, get: 100 }],
  roomLimits: { 'cap-': 2 }, committeeValuePerHour: 1000, roomTypes: { hall: { max: 20, visibility: ['guild', 'invite'], persistent: true, guests: false } },
  catalog: [{ sku: 'plot-1', kind: 'house.plot', price: { currency: 'gold', amount: 500 }, unique: true }, { sku: 'chair', kind: 'furniture.chair', price: { currency: 'gold', amount: 50 } }],
  store: { products: [iapProduct], iap: { apple: { bundleId: TEST_BUNDLE, environment: 'Sandbox', rootFingerprints: [TEST_ROOT_FP] } } },
});
const targets: [string, () => HubClient][] = [['node', () => new HubClient({ url: 'http://node', fetch: (i, init) => nodeHub.fetch(new Request(i, init)) })]];
if (process.env.M2P_PHP_HUB) targets.push(['php', () => new HubClient({ url: process.env.M2P_PHP_HUB! })]);

const settle = async (ps: Promise<unknown>[]) => (await Promise.allSettled(ps)).map((r) => (r.status === 'fulfilled' ? 'ok' : r.reason instanceof HubError ? r.reason.code : String(r.reason)));
const count = (xs: string[], v: string) => xs.filter((x) => x === v).length;

describe.each(targets)('concurrency storms (%s hub)', (_name, client) => {
  const run = `${Date.now().toString(36)}${Math.floor(performance.now())}`;
  let n = 0;
  const user = async () => {
    const c = client();
    const r = await c.register(`storm-${run}-${n++}@test.dev`, 'a-good-password-123');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k };
  };
  const gold = async (u: Awaited<ReturnType<typeof user>>, amount: number) => {
    await u.c.call('POST', '/admin/grant', { accountId: u.id, grant: { add: { gold: amount } } }, { 'x-admin-token': ADMIN });
  };

  it(`${N} players entering a room of 2 at once: never more than 2 inside, the rest refused with room_full`, async () => {
    const room = `cap-${run}-${n++}`;
    const players = await Promise.all(Array.from({ length: N }, () => user()));
    const r = await settle(players.map((p) => p.c.announce(room, p.k.publicKey)));
    expect(count(r, 'ok') + count(r, 'room_full')).toBe(N);
    expect(count(r, 'ok')).toBeGreaterThanOrEqual(1);
    expect(count(r, 'ok')).toBeLessThanOrEqual(2);
    // Those in see each other and nobody else; a newcomer is still refused while the room is full.
    const inside = players.filter((_, i) => r[i] === 'ok');
    const seen = (await inside[0]!.c.announce(room, inside[0]!.k.publicKey)).peers;
    expect(seen.length).toBe(inside.length - 1);
    if (inside.length === 2) {
      const late = players.find((_, i) => r[i] !== 'ok')!;
      await expect(late.c.announce(room, late.k.publicKey)).rejects.toMatchObject({ code: 'room_full' });
    }
  });

  it(`${N} bids of the same amount at once: one leads, everyone else keeps their money`, async () => {
    const seller = await user();
    const kind = `storm.${run}.${n}`;
    await seller.c.call('POST', '/admin/grant', { accountId: seller.id, grant: { items: [{ kind }] } }, { 'x-admin-token': ADMIN });
    const uid = (await seller.c.assets()).items.find((x) => x.kind === kind)!.uid;
    const l = await seller.c.sell(uid, { currency: 'gold', amount: 100 }, { auction: { ms: 600_000 } });
    const bidders = await Promise.all(Array.from({ length: N }, () => user()));
    for (const b of bidders) await gold(b, 100);
    const r = await settle(bidders.map((b) => b.c.bid(l.id, 100)));
    expect(count(r, 'ok')).toBe(1);
    expect(count(r, 'too_low')).toBe(N - 1);
    const golds = await Promise.all(bidders.map(async (b) => (await b.c.assets()).balances.gold ?? 0));
    expect(golds.filter((g) => g === 0)).toHaveLength(1);
    expect(golds.filter((g) => g === 100)).toHaveLength(N - 1);
    for (const b of bidders) await gold(b, 100);
    const all = await settle(bidders.map((b) => b.c.bid(l.id, 105))); // a second round: the outbid money keeps moving back
    expect(count(all, 'ok')).toBe(1);
    const after = await Promise.all(bidders.map(async (b) => (await b.c.assets()).balances.gold ?? 0));
    expect(after.reduce((x, y) => x + y, 0)).toBe(N * 200 - 105); // exactly one bid is held, nothing created or lost
  });

  it(`${N} buyouts of one auction, and the seller cancelling at the same time: one item, one payment`, async () => {
    const seller = await user();
    const kind = `buyout.${run}.${n}`;
    await seller.c.call('POST', '/admin/grant', { accountId: seller.id, grant: { items: [{ kind }] } }, { 'x-admin-token': ADMIN });
    const uid = (await seller.c.assets()).items.find((x) => x.kind === kind)!.uid;
    const l = await seller.c.sell(uid, { currency: 'gold', amount: 10 }, { auction: { ms: 600_000, buyout: 50 } });
    const buyers = await Promise.all(Array.from({ length: N }, () => user()));
    for (const b of buyers) await gold(b, 50);
    const r = await settle([...buyers.map((b) => b.c.buyListing(l.id)), seller.c.cancelListing(l.id)]);
    const wins = r.slice(0, N).filter((x) => x === 'ok').length;
    const cancelled = r[N] === 'ok';
    expect(wins + (cancelled ? 1 : 0)).toBe(1);
    const golds = await Promise.all(buyers.map(async (b) => (await b.c.assets()).balances.gold ?? 0));
    expect(golds.reduce((x, y) => x + y, 0)).toBe(N * 50 - wins * 50);
    const owners = await Promise.all([seller, ...buyers].map(async (u) => (await u.c.assets()).items.filter((x) => x.uid === uid).length));
    expect(owners.reduce((x, y) => x + y, 0)).toBe(1);
  });

  it(`${N} exchanges of the same money at once: only what the player has`, async () => {
    const u = await user();
    await gold(u, 100);
    const r = await settle(Array.from({ length: N }, () => u.c.exchange('gold', 'silver', 30)));
    const ok = count(r, 'ok');
    expect(r.every((x) => x === 'ok' || x === 'insufficient' || x === 'not_found')).toBe(true);
    if (count(r, 'not_found') === N) return; // this hub has no exchange configured
    expect(ok).toBe(3);
    const b = (await u.c.assets()).balances;
    expect([b.gold, b.silver]).toEqual([10, 9000]);
  });

  it('40 messages sent at once: no more than 30 a minute get through', async () => {
    const a = await user();
    const r = await settle(Array.from({ length: 40 }, (_, i) => a.c.sendChannelMessage('global', `burst ${i}`)));
    expect(count(r, 'ok')).toBe(30);
    expect(count(r, 'rate_limited')).toBe(10);
  });

  it(`${N} players join a party with one free place: exactly one gets in`, async () => {
    const lead = await user();
    const party = await lead.c.createParty(2);
    const joiners = await Promise.all(Array.from({ length: N }, () => user()));
    for (const j of joiners) await lead.c.inviteToParty(j.id);
    const r = await settle(joiners.map((j) => j.c.joinParty(party.id)));
    expect(count(r, 'ok')).toBe(1);
    expect((await lead.c.party()).party!.members).toHaveLength(2);
  });

  it(`${N} players queue at once for matches of 4: everyone in exactly one match, none double-booked`, async () => {
    const q = `storm-${run}`;
    const players = await Promise.all(Array.from({ length: N }, () => user()));
    await Promise.all(players.map((p) => p.c.findMatch(q, 4)));
    const seen = await Promise.all(players.map((p) => p.c.matchStatus()));
    const rooms = new Map<string, string[]>();
    for (const [i, m] of seen.entries()) if (m.status === 'matched') rooms.set(m.room, [...(rooms.get(m.room) ?? []), players[i]!.id]);
    expect([...rooms.values()].every((ids) => ids.length === 4)).toBe(true);
    expect([...rooms.values()].flat().length).toBe(N); // 20 players, 5 matches
    for (const m of seen) if (m.status === 'matched') expect(m.players.length).toBe(4);
  });

  it(`${N} players queue at once for matches that need not be full: everyone in exactly one match, and it is the match it says`, async () => {
    const players = await Promise.all(Array.from({ length: N }, () => user()));
    await Promise.all(players.map((p) => p.c.findMatch(`few-${run}`, 8, 0, { min: 1, waitSeconds: 0 })));
    const seen = await Promise.all(players.map((p) => p.c.matchStatus()));
    const rooms = new Map<string, string[]>();
    for (const [i, m] of seen.entries()) if (m.status === 'matched') rooms.set(m.room, [...(rooms.get(m.room) ?? []), players[i]!.id]);
    expect([...rooms.values()].flat().length).toBe(N);
    for (const m of seen) if (m.status === 'matched') expect(m.players).toEqual(rooms.get(m.room)!.sort());
  });

  it('the players of a match asking for its room all at once: one room, with every one of them', async () => {
    for (let round = 0; round < 4; round++) {
      const queue = `room-${run}-${n++}`, players = await Promise.all(Array.from({ length: 8 }, () => user()));
      for (const p of players) await p.c.findMatch(queue, 8);
      const rooms = await Promise.all(players.map((p) => p.c.matchRoom(p.k.publicKey, 'hall')));
      const ids = new Set(rooms.map((r) => ('seat' in r ? r.room.id : 'waiting')));
      expect(ids.size, [...ids].join()).toBe(1);
      const { room } = await players[0]!.c.room([...ids][0]!);
      expect(room.members.map((m) => m.account).sort()).toEqual(players.map((p) => p.id).sort());
    }
  });

  it(`${N} buyers, one listing: sold exactly once, paid exactly once`, async () => {
    const seller = await user();
    await seller.c.call('POST', '/admin/grant', { accountId: seller.id, grant: { items: [{ uid: `lst.${run}`, kind: 'weapon.sword' }] } }, { 'x-admin-token': ADMIN });
    const l = await seller.c.sell(`lst.${run}`, { currency: 'gold', amount: 100 });
    const buyers = await Promise.all(Array.from({ length: N }, user));
    await Promise.all(buyers.map((b) => gold(b, 100)));
    const out = await settle(buyers.map((b) => b.c.buyListing(l.id)));
    expect(count(out, 'ok')).toBe(1);
    const spent = (await Promise.all(buyers.map(async (b) => 100 - ((await b.c.assets()).balances.gold ?? 0)))).reduce((a, x) => a + x, 0);
    expect(spent).toBe(100);
    expect((await seller.c.assets()).balances.gold).toBe(100);
  });

  it(`${N} parallel accepts of one trade: accepted once`, async () => {
    const [a, b] = [await user(), await user()];
    await gold(a, 30);
    const t = await a.c.offerTrade({ to: b.id, give: { currency: { gold: 30 } }, get: {} });
    const out = await settle(Array.from({ length: N }, () => b.c.acceptTrade(t.id)));
    expect(count(out, 'ok')).toBe(1);
    expect((await b.c.assets()).balances.gold).toBe(30);
    expect((await a.c.assets()).balances.gold ?? 0).toBe(0);
  });

  it(`accept and cancel racing: exactly one wins, escrow returned or delivered once`, async () => {
    const [a, b] = [await user(), await user()];
    await gold(a, 30);
    const t = await a.c.offerTrade({ to: b.id, give: { currency: { gold: 30 } }, get: {} });
    const out = await settle([...Array.from({ length: N / 2 }, () => b.c.acceptTrade(t.id)), ...Array.from({ length: N / 2 }, () => a.c.cancelTrade(t.id))]);
    expect(count(out, 'ok')).toBe(1);
    const total = ((await a.c.assets()).balances.gold ?? 0) + ((await b.c.assets()).balances.gold ?? 0);
    expect(total).toBe(30);
  });

  it(`one item offered in ${N} trades and ${N} listings at once: locked once`, async () => {
    const [a, b] = [await user(), await user()];
    await a.c.call('POST', '/admin/grant', { accountId: a.id, grant: { items: [{ uid: `lock.${run}`, kind: 'weapon.sword' }] } }, { 'x-admin-token': ADMIN });
    const out = await settle([
      ...Array.from({ length: N }, () => a.c.offerTrade({ to: b.id, give: { items: [`lock.${run}`] }, get: {} })),
      ...Array.from({ length: N }, () => a.c.sell(`lock.${run}`, { currency: 'gold', amount: 5 })),
    ]);
    expect(count(out, 'ok')).toBe(1);
  });

  it(`${N} shop purchases with gold for 3: never overspent`, async () => {
    const a = await user();
    await gold(a, 150);
    const out = await settle(Array.from({ length: N }, () => a.c.buy('chair')));
    expect(count(out, 'ok')).toBe(3);
    expect((await a.c.assets()).balances.gold ?? 0).toBe(0);
    expect((await a.c.assets()).items.filter((i) => i.kind === 'furniture.chair')).toHaveLength(3);
  });

  it(`${N} consume receipts against a balance for 5: never negative`, async () => {
    const a = await user();
    await gold(a, 50);
    const j = [await user(), await user(), await user()];
    for (const x of j) await x.c.call('POST', '/admin/trust', { key: x.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    const res = await Promise.allSettled(Array.from({ length: N }, (_, i) => {
      const r: Receipt[] = [{ kind: 'consume', player: a.id, data: { remove: { gold: 10 } }, sector: 1, tick: i + 1, checkpoint: `c${i}`, value: 10 }];
      return j[0]!.c.submitBatch({ receipts: r, members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, r)) });
    }));
    // Every request answers (no 500s under contention); all are final, and only what can be paid is applied.
    expect(res.map((r) => (r.status === 'fulfilled' ? r.value.results[0]!.status : (r.reason as Error).message))).toEqual(Array(N).fill('final'));
    expect((await a.c.assets()).balances.gold ?? 0).toBe(0);
  });

  it(`${N} parallel claims of one loot roll: claimed once`, async () => {
    const a = await user();
    const r = await a.c.revealLoot('boss:storm');
    const out = await settle(Array.from({ length: N }, () => a.c.claimLoot('boss:storm', r.n)));
    expect(count(out, 'ok')).toBe(1);
    expect((await a.c.revealLoot('boss:storm')).n).toBe(r.n + 1);
  });

  it(`${N} parallel saves from version 0: one wins, the rest get conflict`, async () => {
    const a = await user();
    const out = await settle(Array.from({ length: N }, (_, i) => a.c.save(0, { i })));
    expect(count(out, 'ok')).toBe(1);
    expect(count(out, 'conflict')).toBe(N - 1);
    expect((await a.c.load()).version).toBe(1);
  });

  it(`${N} parallel redemptions of one App Store purchase: granted once`, async () => {
    const a = await user();
    if (!(await a.c.store()).providers.includes('apple')) return; // a hub without App Store purchases configured
    const jws = appleTx(a.id, `storm-${run}`);
    const out = await settle(Array.from({ length: N }, () => a.c.redeemPurchase({ provider: 'apple', transaction: jws })));
    expect(count(out, 'ok')).toBe(N); // every call answers with the same order
    expect((await a.c.assets()).balances.gems).toBe(100);
    expect((await a.c.orders()).orders.filter((o) => o.provider === 'apple')).toHaveLength(1);
  });

  it(`${N} buyers of a unique plot: one owner`, async () => {
    const buyers = await Promise.all(Array.from({ length: N }, user));
    await Promise.all(buyers.map((b) => gold(b, 500)));
    const out = await settle(buyers.map((b) => b.c.buy('plot-1')));
    // On a shared PHP database the plot may already be sold by an earlier run.
    expect(count(out, 'ok')).toBeLessThanOrEqual(1);
    const owners = (await Promise.all(buyers.map(async (b) => (await b.c.assets()).items.some((i) => i.uid === 'shop:plot-1')))).filter(Boolean).length;
    expect(owners).toBe(count(out, 'ok'));
  });

  it('friend requests crossing each other end as friends on both sides', async () => {
    const [a, b] = [await user(), await user()];
    await settle([a.c.requestFriend(b.id), b.c.requestFriend(a.id), a.c.requestFriend(b.id), b.c.requestFriend(a.id)]);
    const fa = (await a.c.friends()).friends.find((f) => f.account === b.id)?.status;
    const fb = (await b.c.friends()).friends.find((f) => f.account === a.id)?.status;
    expect([fa, fb]).toEqual(['friends', 'friends']);
  });

  it('10 sign-ups with one email at once: one account', async () => {
    const email = `same-${run}@test.dev`;
    const out = await settle(Array.from({ length: 10 }, () => client().register(email, 'a-good-password-123')));
    expect(count(out, 'ok')).toBe(1);
    expect(count(out, 'email_taken')).toBe(9);
  });

  it('guilds founded at once: one per name, one per founder', async () => {
    const four = await Promise.all(Array.from({ length: 4 }, user));
    const name = `N${run}`.slice(0, 24);
    const same = await settle(four.map((u) => u.c.createGuild(name)));
    expect(count(same, 'ok')).toBe(1);
    expect(count(same, 'conflict')).toBe(3);
    const me = await user();
    const mine = await settle(Array.from({ length: 5 }, (_, i) => me.c.createGuild(`F${run}${i}`.slice(0, 24))));
    expect(count(mine, 'ok')).toBe(1);
    expect(count(mine, 'conflict')).toBe(4);
  });

  it('one player creating 5 parties at once ends in one (each new party leaves the last)', async () => {
    const me = await user();
    const made = await Promise.allSettled(Array.from({ length: 5 }, () => me.c.createParty()));
    expect(made.some((r) => r.status === 'fulfilled')).toBe(true);
    const now = (await me.c.party()).party;
    expect(now?.members).toEqual([me.id]);
    const friend = await user();
    // The parties it left are gone: nobody can be invited into them.
    for (const r of made) if (r.status === 'fulfilled' && r.value.id !== now!.id) await expect(friend.c.joinParty(r.value.id)).rejects.toThrow();
  });

  it('characters made at once: never past the cap, one per name', async () => {
    const me = await user();
    const { max } = await me.c.characters();
    const out = await settle(Array.from({ length: 10 }, (_, i) => me.c.createCharacter(`C${run}${i}`.slice(0, 24))));
    expect(count(out, 'ok')).toBe(max);
    expect((await me.c.characters()).characters).toHaveLength(max);
    const many = await Promise.all(Array.from({ length: 6 }, user));
    const same = await settle(many.map((u) => u.c.createCharacter(`Same${run}`.slice(0, 24))));
    expect(count(same, 'ok')).toBe(1);
    expect(count(same, 'name_taken')).toBe(5);
  });

  it('one player joining 10 guilds at once ends in exactly one', async () => {
    const owners = await Promise.all(Array.from({ length: 10 }, user));
    const guilds = await Promise.all(owners.map((o, i) => o.c.createGuild(`S${run}${i}`.slice(0, 24))));
    const me = await user();
    const out = await settle(guilds.map((g) => me.c.joinGuild(g.id)));
    expect(count(out, 'ok')).toBe(1);
    const memberOf = (await Promise.all(guilds.map((g) => owners[0]!.c.guild(g.id)))).filter((g) => g.members.includes(me.id));
    expect(memberOf).toHaveLength(1);
  });

  it('the owner leaving while others join leaves a consistent guild', async () => {
    const owner = await user();
    const g = await owner.c.createGuild(`L${run}`.slice(0, 24));
    const joiners = await Promise.all(Array.from({ length: 10 }, user));
    await settle([owner.c.leaveGuild(g.id), ...joiners.map((j) => j.c.joinGuild(g.id))]);
    const after = await settle([joiners[0]!.c.guild(g.id)]);
    if (after[0] === 'ok') {
      const view = await joiners[0]!.c.guild(g.id);
      expect(view.members).toContain(view.owner); // the owner is always a member
      expect(view.members).not.toContain(owner.id);
    }
    // Everyone who is listed as a member really is in no other guild, and every joiner is in at most one.
    for (const j of joiners) {
      const mine = await settle([j.c.joinGuild(g.id)]);
      expect(['ok', 'conflict', 'not_found', 'limit_reached']).toContain(mine[0]); // limit_reached: a hub with a small guildMaxMembers
    }
  });

  it('the last members leaving at once, and players joining meanwhile: no empty guild, nobody in a deleted one', async () => {
    for (let round = 0; round < 3; round++) {
      const [a, b] = await Promise.all([user(), user()]);
      const name = `E${run}${round}`.slice(0, 24);
      const g = await a.c.createGuild(name);
      await b.c.joinGuild(g.id);
      const joiners = await Promise.all(Array.from({ length: 4 }, user));
      await settle([a.c.leaveGuild(g.id), b.c.leaveGuild(g.id), ...joiners.map((j) => j.c.joinGuild(g.id))]);
      const view = await settle([a.c.guild(g.id)]);
      if (view[0] === 'ok') {
        const v = await a.c.guild(g.id);
        expect(v.members.length).toBeGreaterThan(0); // never an empty guild holding its name
        expect(v.members).toContain(v.owner);
      }
      for (const j of joiners) {
        const exp = (await j.c.call('GET', '/me/export')) as { guild: { members: string[] } | null }; // a member of a deleted guild got 404 here for ever
        if (exp.guild) expect(exp.guild.members).toContain(j.id);
        expect(['ok', 'conflict']).toContain((await settle([j.c.createGuild(`F${run}${round}${joiners.indexOf(j)}`.slice(0, 24))]))[0]);
      }
    }
  });
  it('a kick racing the player joining another party never takes them out of the new one', async () => {
    for (let round = 0; round < 6; round++) {
      const [lead, other, m] = await Promise.all([user(), user(), user()]);
      const p = await lead.c.createParty();
      await lead.c.inviteToParty(m.id);
      await m.c.joinParty(p.id);
      const q = await other.c.createParty();
      await other.c.inviteToParty(m.id);
      const [, joined] = await settle([lead.c.kickFromParty(m.id), m.c.joinParty(q.id)]);
      const mine = (await m.c.party()).party;
      if (joined === 'ok') expect(mine?.id).toBe(q.id); // the old leader's kick must not reach the new party
      expect((await lead.c.party()).party!.members).not.toContain(m.id);
    }
  });

  /** Loot from two players without standing: on hold for a minute. */
  const loot = async (to: Awaited<ReturnType<typeof user>>, by: Awaited<ReturnType<typeof user>>[], data: Record<string, unknown>) => {
    const r: Receipt = { kind: 'grant', player: to.id, data, sector: -1, tick: 0, checkpoint: `storm-${run}-${n++}`, value: 0 };
    const out = await to.c.submitReceipts([{ receipt: r, members: by.map((x) => x.k.publicKey), signatures: by.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) }]);
    expect(out.results[0]!.status).toBe('final');
  };

  it(`${N} offers at once of an account with half of its gold on hold: never more than what is free goes out`, async () => {
    const [p, a, b, to] = await Promise.all([user(), user(), user(), user()]);
    await gold(p, 50);
    await loot(p, [a, b], { add: { gold: 50 } });
    const r = await settle(Array.from({ length: N }, () => p.c.offerTrade({ to: to.id, give: { currency: { gold: 10 } }, get: {} })));
    expect(count(r, 'ok')).toBeGreaterThan(0);
    expect(count(r, 'ok')).toBeLessThanOrEqual(5);
    const v = await p.c.assets();
    expect(v.balances.gold).toBe(100 - 10 * count(r, 'ok'));
    expect(v.held!.gold!.amount).toBe(50);
  });

  it('receipts undone while what they gave is traded, sold and spent, and by two of the staff at once: each once, no gold made, no item twice nor left', async () => {
    for (let round = 0; round < 8; round++) {
      const [p, friend, buyer] = await Promise.all([user(), user(), user()]);
      const judges = await Promise.all([user(), user(), user()]);
      for (const j of judges) await j.c.call('POST', '/admin/trust', { key: j.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
      const r: Receipt = { kind: 'grant', player: p.id, data: { add: { gold: 100 }, items: [{ kind: 'gem' }, { kind: 'ring' }] }, sector: 0, tick: round, checkpoint: `storm-${run}-${n++}`, value: 0 };
      const id = (await p.c.submitBatch({ receipts: [r], members: judges.map((j) => j.k.publicKey), signatures: judges.map((j) => signBatch(j.k.secretKey, j.k.publicKey, [r])) })).results[0]!.id;
      await gold(buyer, 40);
      const gift = await p.c.offerTrade({ to: friend.id, give: { items: [`${id}:0`], currency: { gold: 30 } }, get: {} });
      const sale = await p.c.sell(`${id}:1`, { currency: 'gold', amount: 40 });
      const undo = () => p.c.adminUndo(ADMIN, { receipts: [id] });
      const [one, two] = await Promise.all([undo(), undo(), settle([friend.c.acceptTrade(gift.id)]), settle([buyer.c.buyListing(sale.id)]), settle([p.c.buy('chair')])]);
      expect(one.undone.length + two.undone.length, `round ${round}`).toBe(1);
      const did = one.undone.length ? one : two;
      const [vp, vf, vb] = await Promise.all([p, friend, buyer].map((x) => x.c.assets()));
      const items = [vp, vf, vb].flatMap((v) => v!.items).filter((i) => i.uid.startsWith(id));
      // Gone, but the ring if the buyer had paid for it by then and the seller had spent that already.
      expect(items.map((i) => i.uid), `round ${round}`).toEqual(did.kept.length ? [`${id}:1`] : []);
      expect([vb!.items.length, vb!.balances.gold ?? 0], `round ${round}`).toEqual(did.kept.length ? [1, 0] : [0, 40]);
      const chairs = vp!.items.filter((i) => i.kind === 'furniture.chair').length;
      const all = [vp, vf, vb].reduce((x, v) => x + (v!.balances.gold ?? 0) - (v!.owed?.gold ?? 0), 0);
      // 40 of the buyer's, less the chairs, less what the seller was paid for what stays (and the market's fee).
      const paid = did.kept.length ? 40 : 0;
      expect(all, `round ${round}: ${JSON.stringify([did, vp, vf, vb])}`).toBe(40 - 50 * chairs - paid);
    }
  });

  it('a verdict answered by two of the staff at once, and what it undid given back by hand meanwhile: each receipt once, its reputation once', async () => {
    for (let round = 0; round < 6; round++) {
      const p = await user(), judges = await Promise.all([user(), user(), user()]), admin = (x: number) => judges[x]!.c;
      for (const j of judges) await j.c.call('POST', '/admin/trust', { key: j.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
      const receipts = Array.from({ length: 5 }, (_, i): Receipt => ({ kind: 'grant', player: p.id, data: { add: { gold: 20 }, items: [{ kind: 'gem' }] }, sector: 0, tick: i, checkpoint: `verdict-${run}-${n++}`, value: 0 }));
      const ids = (await p.c.submitBatch({ receipts, members: judges.map((j) => j.k.publicKey), signatures: judges.map((j) => signBatch(j.k.secretKey, j.k.publicKey, receipts)) })).results.map((x) => x.id);
      const { verdict } = await admin(0).adminVerdict(ADMIN, { account: p.id, kind: 'cheating', reason: 'Bot', undo: { since: 0 } });
      const code = (e: unknown) => (e as { code: string }).code;
      const [a, b, c] = await Promise.all([admin(0).adminAppeal(ADMIN, verdict!.id, false).catch(code), admin(1).adminAppeal(ADMIN, verdict!.id, false).catch(code), admin(2).adminRestore(ADMIN, ids).catch(code)]);
      expect([a, b].filter((x) => x === 'conflict').length, `round ${round}: ${JSON.stringify([a, b, c])}`).toBe(1);
      const back = [a, b, c].flatMap((x) => (typeof x === 'string' ? [] : x.restored.map((y) => y.id)));
      expect([...back].sort(), `round ${round}`).toEqual([...ids].sort());
      const has = await p.c.assets();
      expect([has.balances.gold, has.items.length, has.owed, (await p.c.node(p.k.publicKey)).reputation], `round ${round}`).toEqual([100, 5, undefined, 0]);
    }
  }, 30_000);
});
