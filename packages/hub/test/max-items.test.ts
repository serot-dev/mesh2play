// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

const ADMIN = 'admin-token-123';
const hub = createHub({
  secret: 'm'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9, maxItems: 3,
  catalog: [{ sku: 'chair', kind: 'furniture.chair', price: { currency: 'gold', amount: 1 } }],
});
const client = () => new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
let n = 0;
const user = async () => {
  const c = client();
  const r = await c.register(`mx${n++}@test.dev`, 'a-good-password');
  await c.adminGrant(ADMIN, r.account.id, { add: { gold: 100 } });
  return { c, id: r.account.id };
};
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e: { code?: string }) => e.code);

describe('maxItems: a big cap per account', () => {
  it('stops purchases and trades past it, never what was granted', async () => {
    const a = await user(), b = await user();
    for (let i = 0; i < 3; i++) await a.c.buy('chair');
    expect(await code(a.c.buy('chair'))).toBe('limit_reached');
    expect(await code(a.c.adminGrant(ADMIN, a.id, { items: [{ kind: 'gift' }] }))).toBe('ok'); // staff and earned items are never refused
    // b lists a chair; a (now 4 items) cannot buy it, and cannot take it in a one-way trade either
    const bc = await b.c.buy('chair');
    const l = await b.c.sell(bc.uid, { currency: 'gold', amount: 1 });
    expect(await code(a.c.buyListing(l.id))).toBe('limit_reached');
    await b.c.cancelListing(l.id);
    const t = await b.c.offerTrade({ to: a.id, give: { items: [bc.uid] }, get: {} });
    expect(await code(a.c.acceptTrade(t.id))).toBe('limit_reached');
    await b.c.cancelTrade(t.id);
    // a swap that does not grow a's count is fine
    const mine = (await a.c.assets()).items[0]!.uid;
    const swap = await b.c.offerTrade({ to: a.id, give: { items: [bc.uid] }, get: { items: [mine] } });
    expect(await code(a.c.acceptTrade(swap.id))).toBe('ok');
  });
});

describe('more caps and a safe configuration', () => {
  it('caps open trade offers and listings per account', async () => {
    const h = createHub({ secret: 'q'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9, maxOpenTrades: 2, maxOpenListings: 1 });
    const c = () => new HubClient({ url: 'http://hub', fetch: (i, init) => h.fetch(new Request(i, init)) });
    const a = c(), b = c();
    const ra = await a.register('cap-a@test.dev', 'a-good-password');
    const rb = await b.register('cap-b@test.dev', 'a-good-password');
    for (let i = 0; i < 2; i++) await a.offerTrade({ to: rb.account.id, give: {}, get: { currency: { gold: 1 } } });
    await expect(a.offerTrade({ to: rb.account.id, give: {}, get: { currency: { gold: 1 } } })).rejects.toMatchObject({ code: 'limit_reached' });
    await a.adminGrant(ADMIN, ra.account.id, { items: [{ kind: 'x' }, { kind: 'y' }] });
    const [i1, i2] = (await a.assets()).items;
    const l = await a.sell(i1!.uid, { currency: 'gold', amount: 1 });
    await expect(a.sell(i2!.uid, { currency: 'gold', amount: 1 })).rejects.toMatchObject({ code: 'limit_reached' });
    await a.cancelListing(l.id);
    await a.sell(i2!.uid, { currency: 'gold', amount: 1 });
  });
  it('refuses exchange rates that make money from nothing', () => {
    const base = { secret: 'q'.repeat(40) };
    expect(() => createHub({ ...base, exchange: [{ from: 'silver', to: 'gold', give: 100, get: 1 }, { from: 'gold', to: 'silver', give: 1, get: 101 }] })).toThrow(/from nothing/);
    expect(() => createHub({ ...base, exchange: [{ from: 'a', to: 'b', give: 1, get: 2 }, { from: 'b', to: 'c', give: 1, get: 2 }, { from: 'c', to: 'a', give: 4, get: 1 }] })).not.toThrow();
    expect(() => createHub({ ...base, exchange: [{ from: 'a', to: 'b', give: 1, get: 2 }, { from: 'b', to: 'c', give: 1, get: 2 }, { from: 'c', to: 'a', give: 3, get: 1 }] })).toThrow(/from nothing/);
    expect(() => createHub({ ...base, exchange: [{ from: 'gems', to: 'gold', give: 1, get: 100 }, { from: 'gold', to: 'silver', give: 1, get: 100 }] })).not.toThrow(); // one-way: fine
  });
});

describe('history does not grow for ever', () => {
  it('drops closed listings and trades after 30 days', async () => {
    let t = Date.UTC(2026, 0, 1);
    const h = createHub({ secret: 'w'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9, now: () => t });
    const c = () => new HubClient({ url: 'http://hub', fetch: (i, init) => h.fetch(new Request(i, init)) });
    const a = c();
    const r = await a.register('prune@test.dev', 'a-good-password');
    await a.adminGrant(ADMIN, r.account.id, { items: [{ kind: 'x' }] });
    const l = await a.sell((await a.assets()).items[0]!.uid, { currency: 'gold', amount: 1 });
    await a.cancelListing(l.id);
    t += 29 * 86_400_000;
    await a.login('prune@test.dev', 'a-good-password');
    expect((await a.listing(l.id)).status).toBe('cancelled');
    t += 2 * 86_400_000;
    await a.login('prune@test.dev', 'a-good-password');
    await expect(a.listing(l.id)).rejects.toMatchObject({ code: 'not_found' });
  });
});
