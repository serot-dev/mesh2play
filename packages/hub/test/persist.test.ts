// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { parseState, stringifyState } from '../src/persist';
import { generateKeyPair, signBatch, verifyMerkleProof, MerkleTree, type Receipt } from '@mesh2play/proof';

const ADMIN = 'admin-token-123';
const opts = { secret: 'p'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6, catalog: [{ sku: 'chair', kind: 'furniture.chair', price: { currency: 'gold', amount: 10 } }] };
const clientOf = (hub: ReturnType<typeof createHub>, token?: string) => new HubClient({ url: 'http://hub', token, fetch: (i, init) => hub.fetch(new Request(i, init)) });

async function world(hub: ReturnType<typeof createHub>) {
  let n = 0;
  const user = async () => {
    const c = clientOf(hub);
    const r = await c.register(`p${n++}@x.dev`, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k };
  };
  const me = await user();
  const judges = [await user(), await user(), await user()];
  for (const j of judges) await j.c.call('POST', '/admin/trust', { key: j.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
  const submit = (r: Receipt[]) => judges[0]!.c.submitBatch({ receipts: r, members: judges.map((j) => j.k.publicKey), signatures: judges.map((j) => signBatch(j.k.secretKey, j.k.publicKey, r)) });
  return { me, judges, submit };
}

describe('Node hub persistence', () => {
  it("a snapshot of an older version, with a score for each of a player's devices: one row for the player", async () => {
    const laps = { ...opts, lowerIsBetter: ['laps'] }, hub = createHub(laps);
    const { me, judges } = await world(hub);
    const phone = generateKeyPair();
    await me.c.registerKey(phone.secretKey, phone.publicKey);
    const old = parseState<{ boards: Map<string, Map<string, number>> }>(hub.snapshot());
    for (const board of ['laps', 'most']) old.boards.set(board, new Map([[phone.publicKey, 70], [me.k.publicKey, 90]]));
    const back = clientOf(createHub({ ...laps, restore: stringifyState(old) }), judges[0]!.c.token!);
    expect((await back.leaderboard('laps')).entries).toEqual([{ player: me.id, score: 70 }]);
    expect((await back.leaderboard('most')).entries).toEqual([{ player: me.id, score: 90 }]);
  });

  it('a snapshot restores accounts, sessions, holdings and the ledger exactly', async () => {
    const hub = createHub(opts);
    const { me, judges, submit } = await world(hub);
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 50 }, items: [{ uid: 'sword:1', kind: 'weapon.sword', attrs: { dmg: 7 } }] }, sector: 1, tick: 1, checkpoint: 'c', value: 5 };
    await submit([r]);
    await me.c.buy('chair');
    await me.c.save(0, { level: 3 });
    await me.c.sharedPut(`player:${me.id}`, 'house', 0, { walls: 4 });
    await me.c.sendChannelMessage('global', 'hello world');
    const hero = await me.c.createCharacter('Aragorn');
    await me.c.saveCharacter(hero.id, 0, { level: 12 });
    const before = { assets: await me.c.assets(), ledger: await me.c.ledger(), save: await me.c.load() };

    const restored = createHub({ ...opts, restore: hub.snapshot() });
    const again = clientOf(restored, me.c.token!); // the same session token still works
    expect(await again.assets()).toEqual(before.assets);
    expect(await again.ledger()).toEqual(before.ledger);
    expect(await again.load()).toEqual(before.save);
    expect((await again.characters()).characters).toEqual([hero]);
    expect(await again.loadCharacter(hero.id)).toEqual({ version: 1, data: { level: 12 } });
    expect(await again.sharedGet(`player:${me.id}`, 'house')).toEqual({ version: 1, data: { walls: 4 } }); // the world stays
    const msgs = await again.messages(0, ['global']);
    expect(msgs.messages.map((m) => m.text)).toEqual(['hello world']);
    await again.sendChannelMessage('global', 'after the restart');
    expect((await again.messages(msgs.cursor, ['global'])).messages.map((m) => m.text)).toEqual(['after the restart']); // ids keep growing
    const login = clientOf(restored);
    await login.login('p0@x.dev', 'a-good-password');
    expect((await login.me()).id).toBe(me.id);
    // Replaying an already-final receipt after a restart credits nothing.
    const j = judges.map((x) => ({ c: clientOf(restored, x.c.token!), k: x.k }));
    const replay = await j[0]!.c.submitBatch({ receipts: [r], members: j.map((x) => x.k.publicKey), signatures: j.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
    expect(replay.results[0]!.status).toBe('final');
    expect((await again.assets()).balances.gold).toBe(40);
  });

  it('archiving moves old receipts out, keeps them provable and never credits them twice', async () => {
    let t = 1_000_000;
    const hub = createHub({ ...opts, now: () => t });
    const { me, submit } = await world(hub);
    const mk = (tick: number): Receipt => ({ kind: 'grant', player: me.id, data: { add: { gold: 10 } }, sector: 1, tick, checkpoint: 'c', value: 1 });
    await submit([mk(1), mk(2)]);
    t += 10_000;
    await submit([mk(3)]);
    const a = await hub.archive(t - 5_000);
    expect(a.count).toBe(2);
    const rows = a.ndjson.split('\n').map((l) => JSON.parse(l));
    const tree = new MerkleTree(rows);
    expect(tree.root).toBe(a.root);
    expect(verifyMerkleProof(a.root, rows[1], tree.proof(1))).toBe(true);
    const l = await me.c.ledger();
    expect(l.entries.map((e) => e.receipt.tick)).toEqual([3]);
    expect(l.archivedBefore).toBe(a.archivedBefore);
    const again = await submit([mk(1)]);
    expect(again.results[0]!.status).toBe('final'); // known: not applied again
    expect((await me.c.assets()).balances.gold).toBe(30);
    // and the archive survives a restart
    const restored = createHub({ ...opts, now: () => t, restore: hub.snapshot() });
    expect((await clientOf(restored, me.c.token!).ledger()).archivedBefore).toBe(a.archivedBefore);
  });
});

describe('Node hub persistence: auctions, status and roles', () => {
  it('an auction with a bid survives a restart and ends with the winner', async () => {
    const hub = createHub(opts);
    const seller = clientOf(hub), bidder = clientOf(hub);
    const s = await seller.register('s-auc@x.dev', 'a-good-password');
    const b = await bidder.register('b-auc@x.dev', 'a-good-password');
    await seller.adminGrant(ADMIN, s.account.id, { items: [{ kind: 'relic' }] });
    await bidder.adminGrant(ADMIN, b.account.id, { add: { gold: 100 } });
    const uid = (await seller.assets()).items[0]!.uid;
    const l = await seller.sell(uid, { currency: 'gold', amount: 10 }, { auction: { ms: 1000 } });
    await bidder.bid(l.id, 40);
    await seller.adminStatus(ADMIN, { clientVersion: '1.2.3' });
    await seller.adminRoles(ADMIN, b.account.id, ['tester']);
    const again = createHub({ ...opts, restore: hub.snapshot() });
    const b2 = clientOf(again);
    await b2.login('b-auc@x.dev', 'a-good-password');
    expect((await b2.me()).roles).toEqual(['tester']);
    expect((await b2.status()).clientVersion).toBe('1.2.3');
    expect((await b2.listing(l.id)).auction?.bid).toBe(40);
    await new Promise((r) => setTimeout(r, 1100));
    expect((await b2.listing(l.id)).status).toBe('sold');
    expect((await b2.assets()).items.map((i) => i.uid)).toEqual([uid]);
    expect((await b2.assets()).balances.gold).toBe(60);
  });
  it("a player's data that looks like the snapshot's own tags comes back exactly", async () => {
    const hub = createHub(opts);
    const { me } = await world(hub);
    const tricky = { $map: [['a', 1]], nested: { $set: [1, 2] }, deeper: { $$map: [] }, fine: { $map: 1, other: 2 } };
    await me.c.sharedPut(`player:${me.id}`, 'save', 0, tricky);
    const again = createHub({ ...opts, restore: hub.snapshot() });
    expect((await clientOf(again, me.c.token).sharedGet(`player:${me.id}`, 'save')).data).toEqual(tricky);
  });

  it('signals reach a player that was already polling before a restart', async () => {
    let hub = createHub(opts);
    const { me, judges: [other] } = await world(hub);
    let mine = me.c, theirs = other!.c;
    const meet = async (...texts: string[]) => {
      await mine.announce('m:arena', me.k.publicKey);
      await theirs.announce('m:arena', other!.k.publicKey);
      for (const t of texts) await theirs.signal('m:arena', other!.k.publicKey, me.k.publicKey, t);
    };
    await meet('one', 'two');
    const before = await mine.poll('m:arena', me.k.publicKey, 0);
    expect(before.messages.map((m) => m.data)).toEqual(['one', 'two']);
    await new Promise((r) => setTimeout(r, 5));
    hub = createHub({ ...opts, restore: hub.snapshot() });
    [mine, theirs] = [clientOf(hub, mine.token!), clientOf(hub, theirs.token!)];
    await meet('three');
    expect((await mine.poll('m:arena', me.k.publicKey, before.cursor)).messages.map((m) => m.data)).toEqual(['three']);
  });
});
