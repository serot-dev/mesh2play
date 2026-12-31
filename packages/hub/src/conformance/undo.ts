// Mesh2Play — developed by Serot.Dev — MIT License
/** Undoing receipts and all they caused. */
import { canonicalJson } from '@mesh2play/core';
import { assert, expectError, type Kit } from './kit';

export async function undoChecks({ o, check, uniq, user, grant, expectGrantRejected }: Kit): Promise<void> {
  if (o.adminToken) await check('undo: a receipt undone takes back what it gave wherever it went, and what was made with it; what somebody paid for and cannot be paid back stays with them, and the seller loses the price; what was spent is owed; a preview changes nothing', async () => {
    const T = o.adminToken, admin = o.client();
    const cheat = await user(), friend = await user(), buyer = await user(), nobody = await user();
    const id = await grant(cheat.id, { add: { gold: 100 }, items: [{ kind: 'weapon.sword' }, { kind: 'armor.shield' }, { kind: 'ring' }, { kind: 'ore.lump' }], entitle: { pass: 5 } });
    const [sword, shield, ring, ore] = [0, 1, 2, 3].map((i) => `${id}:${i}`) as [string, string, string, string];
    await grant(buyer.id, { add: { gold: 60 } });
    // A gift to a friend, who makes something with it and an iron of its own.
    const gift = async (from: typeof cheat, to: typeof cheat, items: string[]) => to.c.acceptTrade((await from.c.offerTrade({ to: to.id, give: { items }, get: {} })).id);
    await gift(cheat, friend, [sword, ore]);
    await grant(friend.id, { add: { iron: 3 } });
    const craft = await grant(friend.id, { remove: { iron: 3 }, destroy: [ore], items: [{ kind: 'ingot' }] }, 'transact');
    // Sold on the market: whoever bought it paid for it. And one more for sale, with nobody there yet.
    await buyer.c.buyListing((await cheat.c.sell(shield, { currency: 'gold', amount: 60 })).id);
    await cheat.c.sell(ring, { currency: 'gold', amount: 10 });
    // Half of its gold is spent.
    const had = (await cheat.c.assets()).balances.gold!;
    await grant(cheat.id, { remove: { gold: had - 30 } }, 'consume');
    const before = async () => JSON.stringify(await Promise.all([cheat, friend, buyer].map((x) => x.c.assets())));
    await expectError(nobody.c.adminUndo(undefined, { receipts: [id] }), 'forbidden');
    await expectError(admin.adminUndo(T, { receipts: [id], account: cheat.id, since: 0 } as never), 'bad_request');
    await expectError(admin.adminUndo(T, { account: cheat.id } as never), 'bad_request');
    const as = await before(), seen = await admin.adminUndo(T, { receipts: [id], preview: true });
    assert((await before()) === as && (await cheat.c.receipt(id)).status === 'final', 'a preview changes nothing');
    const done = await admin.adminUndo(T, { receipts: [id] });
    assert(canonicalJson(done) === canonicalJson(seen), `as the preview said (${JSON.stringify([seen, done])})`);
    assert(canonicalJson(done.undone) === canonicalJson([{ id: craft, account: friend.id }, { id, account: cheat.id }]), `with what was made with it (${JSON.stringify(done.undone)})`);
    // The ring is out of the market and gone, the sword too; the friend has its iron again and no ingot.
    const [c2, f2, b2] = [await cheat.c.assets(), await friend.c.assets(), await buyer.c.assets()];
    assert(c2.items.length === 0 && f2.items.length === 0 && f2.balances.iron === 3, `taken back (${JSON.stringify([c2, f2])})`);
    assert((await cheat.c.market({ limit: 200 })).listings.every((l) => l.uid !== ring), 'not for sale any more');
    assert(b2.items.map((i) => i.uid).join() === shield && !b2.balances.gold, 'whoever paid keeps it');
    const got = done.kept[0]?.paid.currency.gold ?? 0;
    assert(done.kept.length === 1 && done.kept[0]!.seller === cheat.id && got > 0 && got <= 60, `kept, with what was paid for it (${JSON.stringify(done.kept)})`);
    assert(c2.entitlements.pass === undefined, 'its days too');
    // It had 30 left of 100 and what it was paid: the rest it owes, and pays from what it earns next.
    assert(!c2.balances.gold && c2.owed?.gold === 100 + got - 30, `owed (${JSON.stringify(c2)})`);
    await grant(cheat.id, { add: { gold: c2.owed!.gold! - 5 } });
    let c3 = await cheat.c.assets();
    assert(!c3.balances.gold && c3.owed?.gold === 5, 'what it earns pays it');
    await grant(cheat.id, { add: { gold: 12 } });
    c3 = await cheat.c.assets();
    assert(c3.balances.gold === 7 && c3.owed === undefined, `paid (${JSON.stringify(c3)})`);
    // Said in the ledger, and never twice.
    const line = (await cheat.c.ledger()).entries.find((x) => x.receipt.kind === 'undo');
    assert(line?.receipt.data.receipt === id && (await cheat.c.receipt(id)).status === 'undone', 'in the ledger');
    const twice = await admin.adminUndo(T, { receipts: [id, 'f'.repeat(64)] });
    assert(twice.undone.length === 0 && canonicalJson(twice.skipped) === canonicalJson([{ id, reason: 'undone' }, { id: 'f'.repeat(64), reason: 'not_found' }]), `once (${JSON.stringify(twice)})`);
    await expectError(admin.adminResolve(T, id, 'final'), 'conflict');
    // Nobody else writes such a line.
    await expectGrantRejected({ kind: 'undo', player: buyer.id, data: { receipt: id }, sector: 0, tick: 0, checkpoint: '', value: 0 });
  });

  if (o.adminToken) await check('undo: everything an account got since a time, the newest first, with its scores; what changed an item is put back; a sale is undone too, the buyer with all its money back', async () => {
    const T = o.adminToken, admin = o.client();
    const p = await user(), rival = await user(), buyer = await user();
    const board = `best-${uniq()}`;
    const old = await grant(p.id, { items: [{ kind: 'weapon.bow', attrs: { level: 1, name: 'Ash' } }] });
    await grant(p.id, { board, score: 40 }, 'score');
    await grant(rival.id, { board, score: 70 }, 'score');
    await new Promise((r) => setTimeout(r, 30));
    assert((await admin.adminUndo(T, { account: p.id, since: 0, preview: true })).undone.length === 2, 'two so far');
    const since = (await o.client().health()).time;
    await new Promise((r) => setTimeout(r, 30));
    await grant(p.id, { items: [{ uid: `${old}:0`, attrs: { level: 9, fire: true, name: null } }] }, 'modify');
    await grant(p.id, { board, score: 900 }, 'score');
    await grant(p.id, { board, score: 50 }, 'score');
    const gem = await grant(p.id, { items: [{ kind: 'gem' }] });
    await grant(buyer.id, { add: { gold: 80 } });
    await p.c.acceptTrade((await buyer.c.offerTrade({ to: p.id, give: { currency: { gold: 80 } }, get: { items: [`${gem}:0`] } })).id);
    await grant(p.id, { remove: { gold: 50 } }, 'consume');
    const out = await admin.adminUndo(T, { account: p.id, since });
    assert(out.undone.length === 5 && !out.more && out.kept.length === 0 && out.undone.every((x) => x.account === p.id), `five receipts (${JSON.stringify(out)})`);
    const bow = (await p.c.assets()).items;
    assert(bow.length === 1 && canonicalJson(bow[0]!.attrs) === canonicalJson({ level: 1, name: 'Ash' }), `as it was (${JSON.stringify(bow)})`);
    assert(canonicalJson((await p.c.leaderboard(board)).entries) === canonicalJson([{ player: rival.id, score: 70 }, { player: p.id, score: 40 }]), 'its best before');
    assert(canonicalJson(out.refunds) === canonicalJson([{ from: p.id, to: buyer.id, currency: 'gold', amount: 80, fee: 0 }]), `the sale undone (${JSON.stringify(out.refunds)})`);
    // The gem is gone from the buyer, who has its money again (the 50 the seller spent came back with that receipt).
    const [pa, ba] = [await p.c.assets(), await buyer.c.assets()];
    assert(ba.items.length === 0 && ba.balances.gold === 80 && !pa.balances.gold, `money back, none made (${JSON.stringify([pa.balances, ba.balances])})`);
  });

  if (o.adminToken) await check('undo: the whole chain: dropped and picked up by another, sold, sold again on the market and given away; every buyer has all its money back and nobody else loses any; if one of them spent it, whoever paid last keeps the item', async () => {
    const T = o.adminToken, admin = o.client();
    const cheat = await user(), finder = await user(), first = await user(), last = await user();
    const all = [cheat, finder, first, last];
    const gold = async () => (await Promise.all(all.map((x) => x.c.assets()))).map((v) => v.balances.gold ?? 0);
    const has = async () => (await Promise.all(all.map((x) => x.c.assets()))).map((v) => v.items.length);
    for (const x of [first, last]) await grant(x.id, { add: { gold: 500 } });
    const buys = async (from: typeof cheat, to: typeof cheat, uid: string, amount: number) => to.c.buyListing((await from.c.sell(uid, { currency: 'gold', amount })).id);
    const chain = async () => {
      const uid = `chain-${uniq()}`;
      const id = await grant(cheat.id, { items: [{ uid, kind: 'weapon.axe' }] });
      await grant(cheat.id, { items: [uid] }, 'consume');
      await grant(finder.id, { items: [{ uid, kind: 'weapon.axe' }] });
      await buys(finder, first, uid, 100);
      await buys(first, last, uid, 300);
      return { id, uid };
    };
    const before = await gold();
    const a = await chain();
    await finder.c.acceptTrade((await last.c.offerTrade({ to: finder.id, give: { items: [a.uid] }, get: {} })).id);
    const out = await admin.adminUndo(T, { receipts: [a.id] });
    assert(canonicalJson(await has()) === canonicalJson([0, 0, 0, 0]) && canonicalJson(await gold()) === canonicalJson(before), `as if it had never been (${JSON.stringify([before, await gold(), out])})`);
    assert(out.kept.length === 0 && out.refunds.length === 2 && out.refunds.every((r, i) => r.amount + r.fee === [300, 100][i] && r.to === [last.id, first.id][i]), `each whole, the last first (${JSON.stringify(out.refunds)})`);
    // Again, and the one that sold it last spends what it got.
    const b = await chain();
    await grant(first.id, { remove: { gold: (await gold())[2]! - 5 } }, 'consume');
    const was = await gold();
    const kept = await admin.adminUndo(T, { receipts: [b.id] });
    const now = await gold();
    assert(canonicalJson(await has()) === canonicalJson([0, 0, 0, 1]) && kept.refunds.length === 0 && kept.kept[0]?.owner === last.id && kept.kept[0].seller === finder.id, `whoever paid keeps it (${JSON.stringify(kept)})`);
    assert(now[1] === 0 && now[2] === was[2] && now[3] === was[3], 'only the first to sell it loses what it was paid');
    // Taken all the same if asked: the buyer has back what there is, and nothing is made.
    const c = await grant(cheat.id, { items: [{ kind: 'cap' }] });
    await buys(cheat, last, `${c}:0`, 50);
    await grant(cheat.id, { remove: { gold: (await gold())[0]! - 10 } }, 'consume');
    const some = await admin.adminUndo(T, { receipts: [c], take: true });
    assert(canonicalJson(some.refunds) === canonicalJson([{ from: cheat.id, to: last.id, currency: 'gold', amount: 10, fee: 0 }]) && (await has())[3] === 1, `what there is (${JSON.stringify(some)})`);
  });
}
