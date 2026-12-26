// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Economy invariants under random play: three players grant, trade, list, buy, cancel and shop,
 * and after every step no gold has been created or lost (counting what trades hold in escrow,
 * the market fee and the shop), every item exists exactly once with one owner, and every lock
 * points to an open trade or listing. Ends with an account erased in the middle of open offers.
 * Runs on the Node hub, and on the PHP hub when M2P_PHP_HUB is set.
 *   M2P_PHP_HUB=http://127.0.0.1:8789 npx vitest run packages/hub/test/economy-invariants.test.ts
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { HubClient, HubError, type AssetsView } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

const ADMIN = 'admin-token-123';
const NODE_FEE_BP = 700;
type Side = [name: string, client: () => HubClient, feeBp: number];
const node = createHub({ secret: 'e'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9, marketFeeBp: NODE_FEE_BP, catalog: [{ sku: 'chair', kind: 'furniture.chair', price: { currency: 'gold', amount: 50 } }] });
const sides: Side[] = [['node', () => new HubClient({ url: 'http://node', fetch: (i, init) => node.fetch(new Request(i, init)) }), NODE_FEE_BP]];
if (process.env.M2P_PHP_HUB) sides.push(['php', () => new HubClient({ url: process.env.M2P_PHP_HUB! }), Number(process.env.M2P_PHP_FEE_BP ?? 0)]);

const fee = (amount: number, bp: number) => Math.floor(amount / 10_000) * bp + Math.floor(((amount % 10_000) * bp) / 10_000);
type Trade = { id: string; from: string; to: string; status: string; give: { items: string[]; currency: Record<string, number> } };
type Listing = { id: string; seller: string; uid: string; status?: string; price: { currency: string; amount: number } };

describe.each(sides)('economy invariants (%s hub)', (_name, client, feeBp) => {
  it('300 random steps: no gold made or lost, every item once, every lock real', { timeout: 300_000 }, async () => {
    const rng = new Rng(11);
    const run = `${Date.now().toString(36)}${rng.int(0, 1e6)}`;
    const users = await Promise.all([0, 1, 2].map(async (i) => {
      const c = client();
      const r = await c.register(`eco-${run}-${i}@test.dev`, 'a-good-password');
      return { c, id: r.account.id };
    }));
    const ids = new Set(users.map((u) => u.id));
    const itemKind = `eco.${run}`; // this run's items: the PHP database also holds listings from earlier runs
    const admin = users[0]!.c;
    let granted = 0, fees = 0, shop = 0, made = 0, n = 0, traded = 0, sold = 0;
    const call = async (p: Promise<unknown>) => {
      try {
        return await p;
      } catch (e) {
        if (e instanceof HubError && e.status < 500) return null; // refused: fine, as long as nothing changed
        throw e;
      }
    };
    const assets = (u: (typeof users)[number]) => u.c.call<AssetsView>('GET', '/assets?limit=500');
    const myTrades = async () => {
      const all = new Map<string, Trade>();
      for (const u of users) for (const t of (await u.c.call<{ trades: Trade[] }>('GET', '/trades')).trades) all.set(t.id, t);
      return [...all.values()];
    };
    const listings = async () => (await admin.call<{ listings: Listing[] }>('GET', `/market?limit=200&kind=${itemKind}`)).listings.filter((l) => ids.has(l.seller));

    const check = async (step: string) => {
      const views = await Promise.all(users.map(assets));
      const trades = await myTrades();
      const open = trades.filter((t) => t.status === 'open');
      const escrow = open.reduce((s, t) => s + (t.give.currency.gold ?? 0), 0);
      const gold = views.reduce((s, v) => s + (v.balances.gold ?? 0), 0);
      expect(gold + escrow + fees + shop, `${step}: gold`).toBe(granted);
      const items = views.flatMap((v) => v.items);
      expect(new Set(items.map((i) => i.uid)).size, `${step}: an item twice`).toBe(items.length);
      expect(items.length, `${step}: items made vs held`).toBe(made);
      const ls = await listings();
      for (const i of items) {
        if (i.locked?.startsWith('trade:')) expect(open.some((t) => `trade:${t.id}` === i.locked), `${step}: lock ${i.locked} without an open trade`).toBe(true);
        if (i.locked?.startsWith('market:')) expect(ls.some((l) => `market:${l.id}` === i.locked && l.uid === i.uid && l.seller === i.owner), `${step}: lock ${i.locked} without its listing`).toBe(true);
      }
      for (const l of ls) expect(items.some((i) => i.uid === l.uid && i.owner === l.seller && i.locked === `market:${l.id}`), `${step}: listing ${l.id} of an item not locked for it`).toBe(true);
    };

    for (let step = 0; step < 300; step++) {
      const who = users[rng.int(0, 2)]!, other = users.filter((u) => u !== who)[rng.int(0, 1)]!;
      const kind = rng.int(0, 9);
      const mine = (await assets(who)).items.filter((i) => !i.locked);
      if (kind === 0) {
        const g = rng.int(1, 300), uid = `eco-${run}-${n++}`;
        if (await call(admin.call('POST', '/admin/grant', { accountId: who.id, grant: { add: { gold: g }, items: [{ uid, kind: itemKind, attrs: {} }] } }, { 'x-admin-token': ADMIN }))) {
          granted += g;
          made++;
        }
      } else if (kind <= 2) {
        const give = { items: mine.length && rng.chance(6000) ? [mine[rng.int(0, mine.length - 1)]!.uid] : [], currency: rng.chance(5000) ? { gold: rng.int(1, 200) } : {} };
        await call(who.c.call('POST', '/trades', { to: other.id, give, get: { currency: rng.chance(5000) ? { gold: rng.int(1, 100) } : {} } }));
      } else if (kind <= 4) {
        const open = (await myTrades()).filter((t) => t.status === 'open');
        const t = open[rng.int(0, Math.max(0, open.length - 1))];
        if (t) {
          const act = rng.chance(6000) ? 'accept' : 'cancel';
          const party = act === 'accept' ? t.to : rng.chance(5000) ? t.from : t.to; // drawn once, not per user
          const by = users.find((u) => u.id === party)!;
          if ((await call(by.c.call('POST', `/trades/${t.id}/${act}`, {}))) && act === 'accept') traded++;
        }
      } else if (kind <= 6) {
        const sellable = mine.filter((i) => i.kind === itemKind); // the listing query filters by this run's kind
        if (sellable.length) await call(who.c.call('POST', '/market', { uid: sellable[rng.int(0, sellable.length - 1)]!.uid, price: { currency: 'gold', amount: rng.int(1, 400) } }));
      } else if (kind <= 8) {
        const ls = await listings();
        const l = ls[rng.int(0, Math.max(0, ls.length - 1))];
        if (l) {
          if (rng.chance(7000)) {
            if (await call(who.c.call('POST', `/market/${l.id}/buy`, {}))) {
              fees += fee(l.price.amount, feeBp);
              sold++;
            }
          } else await call(users.find((u) => u.id === l.seller)!.c.call('POST', `/market/${l.id}/cancel`, {}));
        }
      } else if (await call(who.c.call('POST', '/shop/buy', { sku: 'chair' }))) {
        shop += 50;
        made++;
      }
      await check(`step ${step} (kind ${kind})`);
    }

    expect({ traded: traded > 5, sold: sold > 5 }, `traded ${traded}, sold ${sold}`).toEqual({ traded: true, sold: true }); // the steps really traded and sold

    // One player erases the account in the middle of open trades and listings.
    const gone = users[2]!;
    const before = await Promise.all(users.slice(0, 2).map(assets));
    const held = (await assets(gone));
    await gone.c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password' });
    users.pop();
    ids.delete(gone.id);
    made -= held.items.length;
    const escrowOfGone = 0; // what it held in escrow came back to it, and went with it
    granted -= (held.balances.gold ?? 0) + escrowOfGone;
    // Its open trades gave back what they held: recount from what is left.
    const after = await Promise.all(users.map(assets));
    for (const v of after) for (const i of v.items) if (i.locked?.startsWith('trade:')) {
      const t = (await myTrades()).find((x) => `trade:${x.id}` === i.locked);
      expect(t?.status, 'a lock on a trade with the erased player').toBe('open');
      expect([t!.from, t!.to].includes(gone.id)).toBe(false);
    }
    expect(after.flatMap((v) => v.items).length).toBeGreaterThanOrEqual(before.flatMap((v) => v.items).length - 0);
  });
});
