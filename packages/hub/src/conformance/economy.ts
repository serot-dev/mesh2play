// Mesh2Play — developed by Serot.Dev — MIT License
/** Holdings, shop, trades, market, containers and money. */
import { signBatch, type Receipt } from '@mesh2play/proof';
import type { HubClient } from '../client';
import type { ShopEntry } from '../types';
import { assert, expectError, type Kit } from './kit';

export async function economyChecks({ o, check, uniq, user, judge, grant, codeOf }: Kit): Promise<void> {
  await check('economy: holdings come from final receipts', async () => {
    const a = await user();
    const id = await grant(a.id, { add: { gold: 1000 }, items: [{ kind: 'weapon.sword', attrs: { dmg: 7 } }] });
    let v = await a.c.assets();
    assert(v.balances.gold === 1000 && v.items.length === 1 && v.items[0]!.uid === `${id}:0` && v.items[0]!.attrs.dmg === 7 && v.next === null, `assets ${JSON.stringify(v)}`);
    await grant(a.id, { remove: { gold: 100 } }, 'consume');
    await grant(a.id, { remove: { gold: 5000 } }, 'consume'); // not enough: ignored and flagged
    await grant(a.id, { items: [{ uid: `${id}:0`, kind: 'weapon.sword' }] }); // duplicate uid: ignored
    v = await a.c.assets();
    assert(v.balances.gold === 900 && v.items.length === 1, `after consume ${JSON.stringify(v)}`);
    const other = await user();
    const seenByOther = await other.c.assets(a.id);
    // Others see the items (trade and inspect screens), not balances or memberships (they reveal spending).
    assert(seenByOther.items.length === 1 && Object.keys(seenByOther.balances).length === 0 && Object.keys(seenByOther.entitlements).length === 0, `other players see items only ${JSON.stringify(seenByOther)}`);
    const p = await grant(a.id, { items: [{ kind: 'gem' }, { kind: 'gem' }, { kind: 'gem' }] });
    const page1 = await a.c.assets(undefined, { limit: 2 });
    const page2 = await a.c.assets(undefined, { limit: 2, after: page1.next! });
    assert(page1.items.length === 2 && page1.next !== null && page2.items.length === 2 && page2.next === null
      && [...page1.items, ...page2.items].filter((i) => i.uid.startsWith(p)).length === 3, 'inventory pagination');
  });

  await check('shop: atomic purchases and unique items', async () => {
    const { entries } = await o.client().shop().catch(() => ({ entries: [] as ShopEntry[] }));
    const common = entries.find((e) => !e.unique);
    if (!common) return; // no catalog configured
    const rich = await user(), poor = await user();
    await grant(rich.id, { add: { [common.price.currency]: common.price.amount * 3 } });
    const item = await rich.c.buy(common.sku);
    const v = await rich.c.assets();
    assert(item.kind === common.kind && v.balances[common.price.currency] === common.price.amount * 2 && v.items.length === 1, 'bought');
    assert((await codeOf(poor.c.buy(common.sku))) === 'insufficient', 'cannot buy without funds');
    const plot = entries.find((e) => e.unique && e.available);
    if (plot) {
      const p1 = await user(), p2 = await user();
      for (const p of [p1, p2]) await grant(p.id, { add: { [plot.price.currency]: plot.price.amount } });
      const codes = (await Promise.all([codeOf(p1.c.buy(plot.sku)), codeOf(p2.c.buy(plot.sku))])).sort();
      assert(codes.join() === 'ok,sold_out', `unique item sold once: ${codes}`);
    }
  });

  await check('trades: escrow, atomic swap, no double spend', async () => {
    const a = await user(), b = await user();
    const sid = await grant(a.id, { add: { gems: 10 }, items: [{ kind: 'weapon.sword' }, { kind: 'armor.helm' }] });
    await grant(b.id, { add: { gold: 300 } });
    const sword = `${sid}:0`, helm = `${sid}:1`;
    const t = await a.c.offerTrade({ to: b.id, give: { items: [sword], currency: { gems: 4 } }, get: { currency: { gold: 200 } } });
    assert((await a.c.assets()).balances.gems === 6, 'gems held in escrow');
    assert((await codeOf(a.c.sell(sword, { currency: 'gold', amount: 1 }))) === 'item_locked', 'escrowed item cannot be sold');
    assert((await codeOf(a.c.acceptTrade(t.id))) === 'forbidden', 'only the receiver accepts');
    assert((await b.c.trades()).trades.some((x) => x.id === t.id), 'receiver sees the offer');
    const done = await b.c.acceptTrade(t.id);
    assert(done.status === 'done', 'done');
    const [va, vb] = [await a.c.assets(), await b.c.assets()];
    assert(va.balances.gold === 200 && va.balances.gems === 6 && vb.balances.gems === 4 && vb.balances.gold === 100, 'currencies moved');
    assert(vb.items.some((i) => i.uid === sword && i.locked === null) && !va.items.some((i) => i.uid === sword), 'sword moved');
    assert((await codeOf(b.c.acceptTrade(t.id))) === 'conflict', 'cannot accept twice');
    const t2 = await a.c.offerTrade({ to: b.id, give: { items: [helm] }, get: { currency: { gold: 5000 } } });
    assert((await codeOf(b.c.acceptTrade(t2.id))) === 'insufficient', 'buyer without funds');
    assert((await a.c.assets()).items.find((i) => i.uid === helm)?.locked === `trade:${t2.id}`, 'still escrowed');
    await b.c.cancelTrade(t2.id);
    assert((await a.c.assets()).items.find((i) => i.uid === helm)?.locked === null, 'cancel releases escrow');
    const t3 = await a.c.offerTrade({ to: b.id, give: { currency: { gems: 6 } }, get: {}, ttlMs: 1 });
    await new Promise((r) => setTimeout(r, 20));
    assert((await codeOf(b.c.acceptTrade(t3.id))) === 'expired' && (await a.c.assets()).balances.gems === 6, 'expired offers refund');
  });

  await check('market and shop: categories, currency and price filters', async () => {
    const s = await user();
    const cat = `cat${uniq()}`.slice(0, 30);
    const id = await grant(s.id, { items: [{ kind: `${cat}.sword` }, { kind: `${cat}.bow.long` }, { kind: `${cat}x.shield` }, { kind: cat }] });
    const prices = [100, 250, 400, 50];
    const listed: { id: string }[] = [];
    for (let i = 0; i < 4; i++) listed.push(await s.c.sell(`${id}:${i}`, { currency: 'gold', amount: prices[i]! }));
    const ids = async (q: Parameters<HubClient['market']>[0]) => (await s.c.market({ limit: 200, ...q })).listings.map((x) => x.id).sort().join();
    const want = (...n: number[]) => n.map((i) => listed[i]!.id).sort().join();
    assert(await ids({ category: cat }) === want(0, 1, 3), 'category holds its kinds and subkinds, not a longer name');
    assert(await ids({ category: `${cat}.bow` }) === want(1), 'subcategory');
    assert(await ids({ category: cat, minPrice: 100, maxPrice: 300 }) === want(0, 1), 'price range');
    assert(await ids({ category: cat, currency: 'gems' }) === '', 'currency');
    const shop = await s.c.shop({ category: 'furniture' });
    assert(shop.entries.every((e) => e.kind === 'furniture' || e.kind.startsWith('furniture.')), 'shop category');
  });

  await check('market: pages, so a new listing is never out of reach', async () => {
    const s = await user();
    const kind = `page.${uniq()}`.slice(0, 64);
    const id = await grant(s.id, { items: Array.from({ length: 5 }, () => ({ kind })) });
    const listed: string[] = [];
    for (let i = 0; i < 5; i++) listed.push((await s.c.sell(`${id}:${i}`, { currency: 'gold', amount: 10 + i })).id);
    const seen: string[] = [];
    let after: string | undefined;
    for (let pages = 0; pages < 5; pages++) {
      const page = await s.c.market({ kind, limit: 2, after });
      seen.push(...page.listings.map((x) => x.id));
      if (!page.next) break;
      after = page.next;
    }
    assert(seen.length === 5 && [...seen].sort().join() === [...listed].sort().join(), `all five, once each (${seen.length})`);
    await expectError(s.c.market({ kind, after: 'no-such-listing' }), 'bad_request');
  });

  await check('market: list, buy exactly once, cancel', async () => {
    const s = await user(), b1 = await user(), b2 = await user();
    const id = await grant(s.id, { items: [{ kind: 'ring.gold' }, { kind: 'ring.silver' }] });
    for (const b of [b1, b2]) await grant(b.id, { add: { gold: 500 } });
    const kind = 'ring.gold';
    const l = await s.c.sell(`${id}:0`, { currency: 'gold', amount: 400 });
    // Page through: a busy market holds more than one page of this kind.
    let found = false;
    for (let after: string | null | undefined; !found;) {
      const page = await b1.c.market({ kind, limit: 200, after: after ?? undefined });
      found = page.listings.some((x) => x.id === l.id && x.price.amount === 400);
      if (!page.next) break;
      after = page.next;
    }
    assert(found, 'listed');
    const codes = (await Promise.all([codeOf(b1.c.buyListing(l.id)), codeOf(b2.c.buyListing(l.id))])).sort();
    assert(codes.join() === 'ok,sold_out', `bought once: ${codes}`);
    const fee = Math.floor((400 * (o.marketFeeBp ?? 0)) / 10_000);
    assert((await s.c.assets()).balances.gold === 400 - fee, 'seller paid');
    const spent = [(await b1.c.assets()).balances.gold ?? 0, (await b2.c.assets()).balances.gold ?? 0].sort();
    assert(spent.join() === '100,500', `one buyer charged: ${spent}`);
    const l2 = await s.c.sell(`${id}:1`, { currency: 'gold', amount: 10 });
    assert((await codeOf(b1.c.cancelListing(l2.id))) === 'forbidden', 'only the seller cancels');
    await s.c.cancelListing(l2.id);
    assert((await s.c.assets()).items.find((i) => i.uid === `${id}:1`)?.locked === null, 'cancel unlocks');
  });

  await check('economy: no double spend under concurrency', async () => {
    const a = await user(), b = await user();
    const id = await grant(a.id, { add: { gold: 100 }, items: [{ kind: 'gem.ruby' }] });
    // 10 simultaneous trades each asking for 30 gold from a player who has 100: at most 3 can succeed.
    const offers = await Promise.all(Array.from({ length: 10 }, () => b.c.offerTrade({ to: a.id, give: {}, get: { currency: { gold: 30 } } })));
    const codes = await Promise.all(offers.map((t) => codeOf(a.c.acceptTrade(t.id))));
    const ok = codes.filter((c) => c === 'ok').length;
    const left = (await a.c.assets()).balances.gold ?? 0;
    assert(ok === 3 && left === 10 && (await b.c.assets()).balances.gold === 90, `accepted ${ok}, left ${left}: ${codes}`);
    // The same item listed twice at once: only one listing can exist.
    const lists = await Promise.all([0, 1, 2].map(() => codeOf(a.c.sell(`${id}:0`, { currency: 'gold', amount: 5 }))));
    assert(lists.filter((c) => c === 'ok').length === 1, `listed once: ${lists}`);
  });

  await check('composition: furniture in a house, parts on a car', async () => {
    const a = await user(), visitor = await user();
    const id = await grant(a.id, { items: [{ kind: 'house.plot' }, { kind: 'furniture.sofa' }, { kind: 'furniture.lamp' }, { kind: 'vehicle.car' }, { kind: 'part.engine', attrs: { level: 1 } }, { kind: 'part.engine' }] });
    const [house, sofa, lamp, car, engine, engine2] = [0, 1, 2, 3, 4, 5].map((n) => `${id}:${n}`) as [string, string, string, string, string, string];
    const l1 = await a.c.setContents(house, 0, [{ uid: sofa, x: 2, y: 3, rot: 90 }, { uid: lamp, x: 5, y: 1, z: 2 }]);
    assert(l1.version === 1 && l1.entries.length === 2 && l1.entries[1]!.z === 2, 'furnished');
    assert((await a.c.assets()).items.find((i) => i.uid === sofa)?.locked === `in:${house}`, 'contained items are locked');
    assert((await codeOf(a.c.sell(sofa, { currency: 'gold', amount: 1 }))) === 'item_locked', 'cannot sell placed furniture');
    assert((await codeOf(a.c.sell(house, { currency: 'gold', amount: 1 }))) === 'item_locked', 'cannot sell a furnished house');
    const seen = await visitor.c.contents(house);
    assert(seen.owner === a.id && seen.entries[0]!.uid === sofa && seen.entries[0]!.rot === 90, 'visitors see the contents');
    assert((await codeOf(visitor.c.setContents(house, 1, []))) === 'not_found', 'only the owner changes it');
    assert((await codeOf(a.c.setContents(house, 0, []))) === 'conflict', 'stale version');
    assert((await codeOf(a.c.setContents(house, 1, [{ uid: house }]))) === 'not_found', 'nothing contains itself');
    await a.c.setContents(house, 1, [{ uid: lamp, x: 0, y: 0 }]);
    assert((await a.c.assets()).items.find((i) => i.uid === sofa)?.locked === null, 'removed items are free again');
    await a.c.setContents(house, 2, []);
    assert((await a.c.sell(house, { currency: 'gold', amount: 1 })).kind === 'house.plot', 'empty container can be sold');
    // Slots: a car with one engine slot; upgrading an installed part.
    assert((await codeOf(a.c.setContents(car, 0, [{ uid: engine, slot: 'engine' }, { uid: engine2, slot: 'engine' }]))) === 'bad_request', 'slots are unique');
    await a.c.setContents(car, 0, [{ uid: engine, slot: 'engine' }]);
    await grant(a.id, { items: [{ uid: engine, attrs: { level: 2, tuned: true } }] }, 'modify');
    const eng = (await a.c.assets()).items.find((i) => i.uid === engine)!;
    assert(eng.attrs.level === 2 && eng.attrs.tuned === true && eng.locked === `in:${car}`, 'installed part upgraded by a signed receipt');
    await grant(a.id, { items: [{ uid: engine, attrs: { tuned: null } }] }, 'modify');
    assert(!('tuned' in (await a.c.assets()).items.find((i) => i.uid === engine)!.attrs), 'null removes an attribute');
  });

  await check('entitlements: memberships and permanent unlocks', async () => {
    const a = await user();
    const t0 = Date.now();
    await grant(a.id, { entitle: { vip: 30, founder: 0 } });
    let e = (await a.c.assets()).entitlements;
    assert(e.founder === null && typeof e.vip === 'number' && e.vip! > t0 + 29 * 86_400_000 && e.vip! < t0 + 31 * 86_400_000, `entitled ${JSON.stringify(e)}`);
    const first = e.vip!;
    await grant(a.id, { entitle: { vip: 30 } });
    e = (await a.c.assets()).entitlements;
    assert(Math.abs(e.vip! - first - 30 * 86_400_000) < 5000, 'buying again extends from the current expiry');
  });

  await check('economy: atomic transactions, reserved uids, no stranded contents', async () => {
    const me = await user();
    await grant(me.id, { items: [{ uid: `shop:fake-${uniq()}`, kind: 'house.plot' }] });
    assert((await me.c.assets()).items.length === 0, 'reserved uid prefixes cannot be granted');
    const craft = { remove: { iron: 3 }, items: [{ kind: 'weapon.sword' }] };
    await grant(me.id, craft, 'transact');
    assert((await me.c.assets()).items.length === 0, 'no output without paying the input');
    await grant(me.id, { add: { iron: 3 } });
    const id = await grant(me.id, craft, 'transact');
    let v = await me.c.assets();
    assert(v.items.length === 1 && v.items[0]!.uid === `${id}:0` && (v.balances.iron ?? 0) === 0, 'crafted atomically');
    const h = await grant(me.id, { items: [{ kind: 'house' }, { kind: 'sofa' }] });
    await me.c.setContents(`${h}:0`, 0, [{ uid: `${h}:1`, x: 1, y: 1 }]);
    await grant(me.id, { items: [`${h}:0`] }, 'consume');
    v = await me.c.assets();
    assert(v.items.some((i) => i.uid === `${h}:0`) && (await me.c.contents(`${h}:0`)).entries.length === 1, 'consuming a furnished container is refused');
    // A uid listed twice counts once, and the whole transaction applies (it used to stop halfway in Node).
    const ore = await grant(me.id, { add: { iron: 2 }, items: [{ kind: 'ore.lump' }] });
    await grant(me.id, { remove: { iron: 2 }, destroy: [`${ore}:0`, `${ore}:0`], items: [{ kind: 'ingot' }] }, 'transact');
    v = await me.c.assets();
    assert(!v.items.some((i) => i.uid === `${ore}:0`) && v.items.some((i) => i.kind === 'ingot') && (v.balances.iron ?? 0) === 0, `twice-listed uid: all or nothing ${JSON.stringify(v)}`);
  });

  if (o.adminToken) await check('market: auctions with bids, buyout, refunds, notes and expiry', async () => {
    const T = o.adminToken!;
    const fund = async (amount: number) => { const u = await user(); await o.client().adminGrant(T, u.id, { add: { gold: amount } }); return u; };
    const seller = await user(), b1 = await fund(1000), b2 = await fund(1000);
    const feeBp = (await o.client().economyConfig()).marketFeeBp;
    const mk = async () => { const kind = `relic.${uniq()}`; return (await o.client().adminGrant(T, seller.id, { items: [{ kind }] })).items.find((x) => x.kind === kind)!.uid; };
    const relic = await mk();
    await expectError(seller.c.sell(relic, { currency: 'gold', amount: 100 }, { auction: { ms: 10 } }), 'bad_request');
    await expectError(seller.c.sell(relic, { currency: 'gold', amount: 100 }, { auction: { ms: 60_000, buyout: 100 } }), 'bad_request');
    const l = await seller.c.sell(relic, { currency: 'gold', amount: 100 }, { auction: { ms: 60_000, buyout: 900 }, note: '  Shiny relic ' });
    assert(l.auction?.minBid === 100 && l.auction.bid === null && l.auction.buyout === 900 && l.note === 'Shiny relic' && l.market === 'global', 'auction view');
    await expectError(seller.c.bid(l.id, 200), 'conflict');
    await expectError(b1.c.bid(l.id, 99), 'too_low');
    const poor = await fund(50);
    await expectError(poor.c.bid(l.id, 100), 'insufficient'); // more than it has
    assert((await poor.c.assets()).balances.gold === 50, 'nothing taken by a refused bid');
    await b1.c.bid(l.id, 100);
    assert((await b1.c.assets()).balances.gold === 900, 'the bid is held');
    await expectError(b2.c.bid(l.id, 104), 'too_low');
    const v = await b2.c.bid(l.id, 105);
    assert(v.auction?.bidder === b2.id && v.auction.minBid === 110, 'outbid');
    assert((await b1.c.listing(l.id)).auction?.bidder === null && (await seller.c.listing(l.id)).auction?.bidder === b2.id, 'the leader is shown only to the bidder and the seller');
    assert((await b1.c.assets()).balances.gold === 1000, 'the outbid bidder gets the money back');
    await b2.c.bid(l.id, 120); // raising your own bid only pays the difference
    assert((await b2.c.assets()).balances.gold === 880, 'raise');
    await expectError(seller.c.cancelListing(l.id), 'conflict');
    assert((await b1.c.market({ type: 'auction', limit: 200 })).listings.some((x) => x.id === l.id), 'auction filter');
    assert(!(await b1.c.market({ type: 'fixed', limit: 200 })).listings.some((x) => x.id === l.id), 'fixed filter');
    const won = await b1.c.buyListing(l.id);
    assert(won.status === 'sold' && won.buyer === b1.id && won.auction?.bid === 900, 'buyout');
    assert((await b2.c.assets()).balances.gold === 1000, 'buyout by someone else gives the leader the money back');
    assert((await b1.c.assets()).items.some((x) => x.uid === relic), 'buyout wins at once');
    assert((await seller.c.assets()).balances.gold === 900 - Math.floor((900 * feeBp) / 10_000), 'the seller gets the buyout less the fee');
    // Ends with the highest bid winning; ends without bids gives the item back.
    const r2 = await mk(), r3 = await mk();
    const a2 = await seller.c.sell(r2, { currency: 'gold', amount: 50 }, { auction: { ms: 1500 } });
    const a3 = await seller.c.sell(r3, { currency: 'gold', amount: 50 }, { auction: { ms: 1500 } });
    await b2.c.bid(a2.id, 60);
    await expectError(b2.c.buyListing(a2.id), 'conflict'); // no buyout: only bids
    await new Promise((r) => setTimeout(r, 1700));
    const done = await b2.c.listing(a2.id);
    assert(done.status === 'sold' && done.buyer === b2.id, 'won at the end');
    assert((await b2.c.assets()).items.some((x) => x.uid === r2), 'the winner gets the item');
    assert((await seller.c.listing(a3.id)).status === 'expired', 'no bids: expired');
    await expectError(b1.c.bid(a3.id, 100), 'sold_out');
    await seller.c.sell(r3, { currency: 'gold', amount: 10 }); // the item is free again
  });

  if (o.money && o.adminToken) await check('money: currency rules, exchange, markets per zone', async () => {
    const T = o.adminToken!;
    const cfg = await o.client().economyConfig();
    assert(cfg.currencies.crystals?.earnable === false && cfg.exchange.length === 2 && cfg.markets.desert?.currencies?.[0] === 'sand', 'public config');
    const a = await user(), b = await user();
    await o.client().adminGrant(T, a.id, { add: { silver: 250, crystals: 10, sand: 100 } });
    await expectError(a.c.exchange('silver', 'gold', 250), 'bad_request');
    await expectError(a.c.exchange('silver', 'crystals', 100), 'not_found');
    await expectError(a.c.exchange('silver', 'gold', 300), 'insufficient');
    const ex = await a.c.exchange('silver', 'gold', 200);
    assert(ex.balances.silver === 50 && ex.balances.gold === 2, 'exchanged');
    await a.c.exchange('gold', 'silver', 1);
    assert((await a.c.assets()).balances.silver === 150, 'and back');
    // Gems: bought, never traded or earned.
    await expectError(a.c.offerTrade({ to: b.id, give: { currency: { crystals: 5 } }, get: {} }), 'not_accepted');
    await expectError(b.c.offerTrade({ to: a.id, give: {}, get: { currency: { crystals: 5 } } }), 'not_accepted');
    const it = (await o.client().adminGrant(T, a.id, { items: [{ kind: 'crystal.box' }] })).items.find((x) => x.kind === 'crystal.box')!.uid;
    await expectError(a.c.sell(it, { currency: 'crystals', amount: 5 }), 'not_accepted');
    const j = [await judge(), await judge(), await judge()];
    const mint: Receipt = { kind: 'grant', player: b.id, data: { add: { crystals: 1000 } }, sector: 1, tick: 1, checkpoint: `g-${uniq()}`, value: 1 };
    await j[0]!.c.submitBatch({ receipts: [mint], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [mint])) });
    assert((await b.c.assets()).balances.crystals === undefined, 'receipts never add a currency that is not earnable');
    // A zone market: its own currency and fee, no auctions; unknown markets do not exist.
    await expectError(a.c.sell(it, { currency: 'gold', amount: 5 }, { market: 'desert' }), 'not_accepted');
    await expectError(a.c.sell(it, { currency: 'sand', amount: 5 }, { market: 'desert', auction: { ms: 60_000 } }), 'not_accepted');
    await expectError(a.c.sell(it, { currency: 'sand', amount: 5 }, { market: 'moon' }), 'not_found');
    const l = await a.c.sell(it, { currency: 'sand', amount: 50 }, { market: 'desert' });
    assert((await b.c.market({ market: 'desert', limit: 200 })).listings.some((x) => x.id === l.id), 'zone filter');
    assert(!(await b.c.market({ market: 'global', limit: 200 })).listings.some((x) => x.id === l.id), 'not in the global market');
    await o.client().adminGrant(T, b.id, { add: { sand: 50 } });
    await b.c.buyListing(l.id);
    assert((await a.c.assets()).balances.sand === 145, 'zone fee (10%)');
    // A market's own auction rules, and the game's own policy.
    const box = (await o.client().adminGrant(T, a.id, { items: [{ kind: 'fast.box' }] })).items.find((x) => x.kind === 'fast.box')!.uid;
    await expectError(a.c.sell(box, { currency: 'gold', amount: 100 }, { market: 'fast', note: 'hi' }), 'bad_request');
    await expectError(a.c.sell(box, { currency: 'gold', amount: 100 }, { market: 'fast', auction: { ms: 120_000 } }), 'bad_request');
    const fast = await a.c.sell(box, { currency: 'gold', amount: 100 }, { market: 'fast', auction: { ms: 30_000 } });
    await o.client().adminGrant(T, b.id, { add: { gold: 500 } });
    assert((await b.c.bid(fast.id, 100)).auction?.minBid === 110, 'a 10% step on that market');
    const cursed = (await o.client().adminGrant(T, a.id, { items: [{ kind: 'cursed.ring' }] })).items.find((x) => x.kind === 'cursed.ring')!.uid;
    await expectError(a.c.sell(cursed, { currency: 'gold', amount: 5 }), 'cursed_item');
    await expectError(a.c.offerTrade({ to: b.id, give: { items: [cursed] }, get: {} }), 'cursed_item');
  });
}
