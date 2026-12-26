// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Red-team checks: each test is an attack a cheater could try with a modified
 * client. They must all FAIL to cheat.
 */
import { describe, expect, it } from 'vitest';
import { HubClient, HubError } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair, signBatch, type Receipt } from '@mesh2play/proof';

const ADMIN = 'admin-token-123';
const setup = (extra: Record<string, unknown> = {}) => {
  const hub = createHub({ secret: 'a'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6, ...extra,
    catalog: [{ sku: 'plot-1', kind: 'house.plot', price: { currency: 'gold', amount: 10 }, unique: true }] });
  let n = 0;
  const user = async () => {
    const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    const r = await c.register(`u${n++}@x.dev`, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k };
  };
  return { hub, user };
};
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof HubError ? e.code : String(e)));
const batch = async (judges: { c: HubClient; k: { secretKey: string; publicKey: string } }[], r: Receipt[]) =>
  judges[0]!.c.submitBatch({ receipts: r, members: judges.map((j) => j.k.publicKey), signatures: judges.map((j) => signBatch(j.k.secretKey, j.k.publicKey, r)) });

describe('attacks on the economy', () => {
  it('fresh Sybil accounts cannot mint gold for themselves', async () => {
    const { user } = setup();
    const me = await user(), alt1 = await user(), alt2 = await user();
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 1_000_000_000 } }, sector: 1, tick: 1, checkpoint: 'x', value: 1 };
    const res = await batch([alt1, alt2, me], [r]);
    expect(res.results[0]!.status).not.toBe('final');
    expect((await me.c.assets()).balances.gold ?? 0).toBe(0);
  });

  it('the beneficiary cannot judge their own receipt, even with trusted alts', async () => {
    const { user } = setup();
    const me = await user(), a = await user(), b = await user();
    for (const j of [me, a, b]) await j.c.call('POST', '/admin/trust', { key: j.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 5 } }, sector: 1, tick: 2, checkpoint: 'x', value: 1 };
    expect((await batch([me, a, b], [r])).results[0]!.status).toBe('rejected');
  });

  it('declared value cannot dodge the audit: big grants are audited', async () => {
    const { user } = setup();
    const me = await user(), j = [await user(), await user(), await user()];
    for (const x of j) await x.c.call('POST', '/admin/trust', { key: x.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 50_000 } }, sector: 1, tick: 3, checkpoint: 'cp', value: 1 };
    const res = await batch(j, [r]);
    expect(res.results[0]!.status).toBe('pending_audit');
    // An untrusted fresh account cannot confirm it by echoing the checkpoint…
    const lazy = await user();
    expect(await code(lazy.c.auditAnswer(res.results[0]!.id, 'cp'))).toBe('forbidden');
    expect((await me.c.assets()).balances.gold ?? 0).toBe(0);
  });

  it('one auditor cannot count twice', async () => {
    const { user } = setup({ requiredAudits: 2 });
    const me = await user(), j = [await user(), await user(), await user()], aud = await user();
    for (const x of [...j, aud]) await x.c.call('POST', '/admin/trust', { key: x.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    const r: Receipt = { kind: 'score', player: me.id, data: { board: 'b', score: 1 }, sector: 1, tick: 4, checkpoint: 'cp', value: 5000 };
    const res = await batch(j, [r]);
    await aud.c.auditAnswer(res.results[0]!.id, 'cp');
    // two audits are required: answering twice from the same account must not count twice
    expect((await aud.c.auditAnswer(res.results[0]!.id, 'cp')).status).toBe('pending_audit');
  });

  it('reputation cannot be farmed by one account reporting many times', async () => {
    const { user } = setup();
    const node = await user(), fan = await user();
    await fan.c.call('POST', '/admin/trust', { key: fan.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN }); // a reporter with standing
    for (let i = 0; i < 150; i++) await fan.c.report(node.k.publicKey, 'agree', 'ok');
    expect((await fan.c.node(node.k.publicKey)).reputation).toBe(1);
  });

  it('a grant cannot pre-claim a unique shop item', async () => {
    const { user } = setup();
    const me = await user(), j = [await user(), await user(), await user()];
    for (const x of j) await x.c.call('POST', '/admin/trust', { key: x.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    const r: Receipt = { kind: 'grant', player: me.id, data: { items: [{ uid: 'shop:plot-1', kind: 'house.plot' }, { kind: 'filler' }] }, sector: 1, tick: 5, checkpoint: 'x', value: 1 };
    await batch(j, [r]);
    expect((await me.c.assets()).items).toHaveLength(0);
    expect((await me.c.shop()).entries[0]!.available).toBe(true);
  });

  it('consuming a furnished container is refused instead of stranding its contents', async () => {
    const { user } = setup();
    const me = await user(), j = [await user(), await user(), await user()];
    for (const x of j) await x.c.call('POST', '/admin/trust', { key: x.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    const g: Receipt = { kind: 'grant', player: me.id, data: { items: [{ kind: 'house' }, { kind: 'sofa' }] }, sector: 1, tick: 6, checkpoint: 'x', value: 1 };
    const id = (await batch(j, [g])).results[0]!.id;
    await me.c.setContents(`${id}:0`, 0, [{ uid: `${id}:1`, x: 1, y: 1 }]);
    const c: Receipt = { kind: 'consume', player: me.id, data: { items: [`${id}:0`] }, sector: 1, tick: 7, checkpoint: 'x', value: 1 };
    await batch(j, [c]);
    // Refused (and flagged): the house still exists, so the sofa is never stranded inside a ghost container.
    const items = (await me.c.assets()).items;
    expect(items.map((i) => i.uid).sort()).toEqual([`${id}:0`, `${id}:1`]);
    expect((await me.c.contents(`${id}:0`)).entries[0]!.uid).toBe(`${id}:1`);
  });

  it('crafting is atomic: no output without paying the input', async () => {
    const { user } = setup();
    const me = await user(), j = [await user(), await user(), await user()];
    for (const x of j) await x.c.call('POST', '/admin/trust', { key: x.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    const craft: Receipt = { kind: 'transact', player: me.id, data: { remove: { iron: 3 }, items: [{ kind: 'weapon.sword' }] }, sector: 1, tick: 8, checkpoint: 'x', value: 1 };
    await batch(j, [craft]);
    expect((await me.c.assets()).items).toHaveLength(0); // had no iron: nothing crafted
    await batch(j, [{ ...craft, kind: 'grant', data: { add: { iron: 3 } }, tick: 9 }]);
    await batch(j, [{ ...craft, tick: 10 }]);
    const v = await me.c.assets();
    expect([v.items.length, v.balances.iron ?? 0]).toEqual([1, 0]);
  });
});

describe('attacks on privacy', () => {
  // Found in the full review: with holdings hidden, what was inside someone else's container (a
  // house's furniture, a chest) and its owner could still be read by anyone who knew its id.
  const furnished = async (extra: Record<string, unknown>) => {
    const { user } = setup(extra);
    const me = await user(), other = await user(), j = [await user(), await user(), await user()];
    for (const x of j) await x.c.call('POST', '/admin/trust', { key: x.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    const g: Receipt = { kind: 'grant', player: me.id, data: { items: [{ kind: 'house' }, { kind: 'sofa' }] }, sector: 1, tick: 8, checkpoint: 'x', value: 1 };
    const id = (await batch(j, [g])).results[0]!.id;
    await me.c.setContents(`${id}:0`, 0, [{ uid: `${id}:1`, x: 1, y: 1 }]);
    return { me, other, house: `${id}:0` };
  };

  it('holdings hidden: neither someone else’s items nor what is inside their containers', async () => {
    const { me, other, house } = await furnished({ publicHoldings: 'none' });
    expect(await code(other.c.assets(me.id))).toBe('forbidden');
    expect(await code(other.c.contents(house))).toBe('not_found');
    expect((await me.c.contents(house)).entries).toHaveLength(1); // the owner still sees it
  });

  it('holdings as items (the default): others see items and contents, not balances', async () => {
    const { me, other, house } = await furnished({});
    expect((await other.c.assets(me.id)).items).toHaveLength(2);
    expect((await other.c.contents(house)).entries).toHaveLength(1);
  });
});
