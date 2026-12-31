// Mesh2Play — developed by Serot.Dev — MIT License
/** Economy (economy.ts): holdings, shop, trades, market and containers. */
import { z } from 'zod';
import { ECONOMY_RULES } from '../economy';
import { fail } from '../errors';
import { cleanText } from '../text';
import type { Hub } from './hub';

export function economyRoutes({ o, authed, economy, member, route, qStr, qInt, body, blocked, staff, log }: Hub): void {
  const Currency = z.string().regex(ECONOMY_RULES.currency);
  const Uid = z.string().regex(ECONOMY_RULES.uid);
  const PriceSchema = z.object({ currency: Currency, amount: z.number().int().positive() });
  const BundleSchema = z.object({ items: z.array(Uid).max(ECONOMY_RULES.maxBundleItems).optional(), currency: z.record(Currency, z.number().int().positive()).optional() });
  const econ = async (req: Request) => {
    const a = await authed(req);
    economy.sweep();
    return a;
  };
  /** The economy's writes: not for guests (what they would earn is not kept). */
  const econWrite = async (req: Request) => {
    const a = await member(req);
    economy.sweep();
    return a;
  };

  route('GET', '/assets', async (req, url) => {
    const a = await econ(req);
    const account = qStr(url, 'account', 36) ?? a.id;
    const view = o.publicHoldings ?? 'items';
    if (account !== a.id && view === 'none') fail(403, 'forbidden');
    const r = economy.assets(account, { after: qStr(url, 'after', 128), limit: qInt(url, 'limit', 1000) || 1000 });
    // Someone else's: items only unless the game shares balances and memberships too.
    return account === a.id || view === 'all' ? r : { account: r.account, next: r.next, balances: {}, items: r.items, entitlements: {} };
  });
  route('GET', '/shop', async (req, url) => {
    await econ(req);
    return { entries: economy.shop({ category: qStr(url, 'category', 64), currency: qStr(url, 'currency', 32) }) };
  });
  route('POST', '/shop/buy', async (req) => {
    const a = await econWrite(req);
    const { sku } = await body(req, z.object({ sku: z.string().min(1).max(128) }));
    return economy.buy(a.id, sku);
  });
  route('GET', '/trades', async (req) => ({ trades: economy.myTrades((await econ(req)).id) }));
  route('POST', '/trades', async (req) => {
    const a = await econWrite(req);
    const t = await body(req, z.object({ to: z.string().max(36), give: BundleSchema, get: BundleSchema, ttlMs: z.number().int().positive().optional() }));
    return economy.offer(a.id, t.to, t.give, t.get, t.ttlMs, blocked); // nobody you blocked, or who blocked you, sends you offers
  });
  route('POST', '/trades/:id/accept', async (req, _u, [id]) => economy.accept((await econWrite(req)).id, id!));
  route('POST', '/trades/:id/cancel', async (req, _u, [id]) => economy.cancelTrade((await econ(req)).id, id!));
  route('GET', '/market', async (req, url) => {
    const a = await econ(req);
    const price = (name: string) => (url.searchParams.has(name) ? qInt(url, name, 0) : undefined);
    const type = qStr(url, 'type', 8);
    if (type !== undefined && type !== 'fixed' && type !== 'auction') fail(400, 'bad_request');
    return economy.market({
      viewer: a.id,
      market: qStr(url, 'market', 32), type: type as 'fixed' | 'auction' | undefined,
      kind: qStr(url, 'kind', 64), category: qStr(url, 'category', 64), currency: qStr(url, 'currency', 32),
      minPrice: price('minPrice'), maxPrice: price('maxPrice'), limit: qInt(url, 'limit', 50) || 50, after: qStr(url, 'after', 64),
    });
  });
  route('POST', '/market', async (req) => {
    const a = await econWrite(req);
    const b = await body(req, z.object({
      uid: Uid, price: PriceSchema, market: z.string().max(32).optional(), note: z.string().max(8000).optional(),
      auction: z.object({ ms: z.number(), buyout: z.number().optional() }).optional(),
    }));
    const note = b.note === undefined || b.note === '' ? '' : cleanText(b.note, 2000) ?? fail(400, 'bad_request');
    return economy.list(a.id, b.uid, b.price, { market: b.market, note: note!, auction: b.auction });
  });
  route('GET', '/market/:id', async (req, _u, [id]) => {
    const a = await econ(req);
    return economy.listing(id!, a.id);
  });
  route('POST', '/market/:id/bid', async (req, _u, [id]) => {
    const a = await econWrite(req);
    const { amount } = await body(req, z.object({ amount: z.number() }));
    return economy.bid(a.id, id!, amount);
  });
  /** Public: currency rules, exchanges and markets, for the game to show money and markets. */
  route('GET', '/economy', async () => economy.config());
  route('POST', '/exchange', async (req) => {
    const a = await econWrite(req);
    const b = await body(req, z.object({ from: z.string().max(32), to: z.string().max(32), amount: z.number() }));
    return { balances: economy.exchange(a.id, b.from, b.to, b.amount) };
  });
  route('POST', '/market/:id/buy', async (req, _u, [id]) => economy.buyListing((await econWrite(req)).id, id!));
  route('POST', '/market/:id/cancel', async (req, _u, [id]) => economy.cancelListing((await econ(req)).id, id!));
  route('GET', '/assets/:uid/contents', async (req, _u, [uid]) => {
    const a = await econ(req);
    const c = economy.contents(uid!);
    // What is inside someone else's container is part of their holdings: hidden when the game hides them.
    if (c.owner !== a.id && (o.publicHoldings ?? 'items') === 'none') fail(404, 'not_found');
    return c;
  });
  route('PUT', '/assets/:uid/contents', async (req, _u, [uid]) => {
    const a = await econWrite(req);
    const coord = z.number().int().optional();
    const b = await body(req, z.object({
      version: z.number().int().min(0),
      entries: z.array(z.object({ uid: Uid, slot: z.string().optional(), x: coord, y: coord, z: coord, rot: coord })).max(ECONOMY_RULES.maxEntries),
    }));
    return economy.setContents(a.id, uid!, b.version, b.entries);
  });

  route('POST', '/admin/grant', async (req) => {
    const who = await staff(req, 'grant');
    const b = await body(req, z.object({ accountId: z.string().max(36), grant: z.record(z.string(), z.unknown()) }));
    const out = economy.adminGrant(b.accountId, b.grant);
    log(who, 'grant', b.accountId, b.grant);
    return out;
  });
}
