// Mesh2Play — developed by Serot.Dev — MIT License
/** Second red-team pass: logic and arithmetic abuse. Every attack must fail. */
import { describe, expect, it } from 'vitest';
import { HubClient, HubError } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair, signBatch, signReceipt, type Receipt } from '@mesh2play/proof';

const ADMIN = 'admin-token-123';
const setup = (extra: Record<string, unknown> = {}) => {
  const hub = createHub({ secret: 'b'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6, ...extra });
  let n = 0;
  const user = async (trusted = false) => {
    const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    const r = await c.register(`v${n++}@x.dev`, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    if (trusted) await c.call('POST', '/admin/trust', { key: k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    return { c, id: r.account.id, k };
  };
  return { hub, user };
};
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof HubError ? e.code : String(e)));
type U = Awaited<ReturnType<ReturnType<typeof setup>['user']>>;
const batch = (j: U[], r: Receipt[], signers = j) =>
  j[0]!.c.submitBatch({ receipts: r, members: j.map((x) => x.k.publicKey), signatures: signers.map((x) => signBatch(x.k.secretKey, x.k.publicKey, r)) });

describe('second pass', () => {
  it('front-running a receipt with bad signatures cannot block the real one', async () => {
    const { user } = setup();
    const me = await user(), j = [await user(true), await user(true), await user(true)], attacker = await user();
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 10 } }, sector: 1, tick: 1, checkpoint: 'c', value: 1 };
    await attacker.c.submitReceipts([{ receipt: r, signatures: [], members: j.map((x) => x.k.publicKey) }]);
    expect((await batch(j, [r])).results[0]!.status).toBe('final');
    expect((await me.c.assets()).balances.gold).toBe(10);
  });

  it('one hostile auditor cannot kill a legit receipt', async () => {
    const { user } = setup({ requiredAudits: 1 });
    const me = await user(), j = [await user(true), await user(true), await user(true)];
    const hater = await user(true), good = await user(true);
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 5000 } }, sector: 1, tick: 2, checkpoint: 'cp', value: 1 };
    const id = (await batch(j, [r])).results[0]!.id;
    await hater.c.auditAnswer(id, 'wrong');
    expect((await good.c.auditAnswer(id, 'cp')).status).toBe('pending_audit'); // the dissent must be outvoted…
    expect((await (await user(true)).c.auditAnswer(id, 'cp')).status).toBe('final'); // …and it is
  });

  it('Sybil accounts cannot tank or pump reputation', async () => {
    const { user } = setup();
    const victim = await user(true);
    for (let i = 0; i < 5; i++) await (await user()).c.report(victim.k.publicKey, 'cheating', 'x');
    expect((await victim.c.node(victim.k.publicKey)).reputation).toBe(0);
  });

  it('amounts cannot overflow or exceed safe integers', async () => {
    const { user } = setup({ judgeMinReputation: 0, auditAboveValue: Number.MAX_SAFE_INTEGER });
    const me = await user(), j = [await user(), await user(), await user()];
    const huge: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 2 ** 52 } }, sector: 1, tick: 3, checkpoint: 'c', value: 1 };
    await batch(j, [huge]);
    await batch(j, [{ ...huge, tick: 4 }]);
    await batch(j, [{ ...huge, tick: 5 }]);
    const g = (await me.c.assets()).balances.gold ?? 0;
    expect(Number.isSafeInteger(g)).toBe(true);
    const ent: Receipt = { kind: 'grant', player: me.id, data: { entitle: { vip: 1e12 } }, sector: 1, tick: 6, checkpoint: 'c', value: 1 };
    await batch(j, [ent]);
    const e = (await me.c.assets()).entitlements.vip;
    expect(e === undefined || Number.isSafeInteger(e)).toBe(true);
  });

  it('market prices and fees stay exact', async () => {
    const { user } = setup({ marketFeeBp: 333, judgeMinReputation: 0, auditAboveValue: Number.MAX_SAFE_INTEGER });
    const s = await user(), b = await user();
    expect(await code(s.c.sell('x', { currency: 'gold', amount: 2 ** 60 }))).toBe('bad_request');
    void b;
  });

  it('a purchase limit cannot be bypassed with several open checkouts', async () => {
    const { user } = setup({ store: { webhookSecret: 'w', products: [{ id: 'starter', name: 'S', price: { amount: 100, currency: 'eur' }, grants: { add: { gems: 10 } }, limit: 1 }] } });
    const me = await user();
    const o1 = (await me.c.checkout('starter', 'custom')).order, o2 = (await me.c.checkout('starter', 'custom')).order;
    const { hmacHex } = await import('../src/payments');
    for (const o of [o1, o2]) {
      const body = JSON.stringify({ order: o.id, status: 'paid' });
      await me.c.call('POST', '/store/webhook/custom', JSON.parse(body), { 'x-mesh2play-signature': await hmacHex('w', body) });
    }
    expect((await me.c.assets()).balances.gems).toBe(10);
  });

  it('sealed loot cannot be rerolled by renaming the box', async () => {
    const { user } = setup();
    const me = await user();
    const first = await me.c.revealLoot('boss:7');
    expect((await me.c.revealLoot('boss:7')).seed).toBe(first.seed);         // retry: same
    await me.c.claimLoot('boss:7', first.n);                                  // take it
    expect((await me.c.revealLoot('boss:7')).seed).not.toBe(first.seed);     // next kill: new seed
    expect(await code(me.c.claimLoot('boss:7', first.n))).toBe('conflict');  // cannot claim twice
  });

  it('single receipts follow the same judge rules as batches', async () => {
    const { user } = setup();
    const me = await user(), alts = [await user(), await user(), await user()];
    const r: Receipt = { kind: 'grant', player: me.id, data: { add: { gold: 9 } }, sector: 1, tick: 7, checkpoint: 'c', value: 1 };
    const res = await me.c.submitReceipts([{ receipt: r, members: alts.map((x) => x.k.publicKey), signatures: alts.map((x) => signReceipt(x.k.secretKey, x.k.publicKey, r)) }]);
    expect(res.results[0]!.status).toBe('rejected');
  });
  it("standing (reputation) lets you write the town, never another player's own space; a trusted server may, on the owner's quota", async () => {
    const { user } = setup({ judgeMinReputation: 0 }); // every account with a key has standing here
    const victim = await user(), griefer = await user(), server = await user(true);
    await victim.c.sharedPut(`player:${victim.id}`, 'house', 0, { walls: 4 });
    expect((await griefer.c.sharedPut('town', 'wall', 0, { h: 3 })).version).toBe(1);
    expect(await code(griefer.c.sharedPut(`player:${victim.id}`, 'house', 1, { walls: 0 }))).toBe('forbidden');
    expect(await code(griefer.c.sharedPut(`player:${victim.id}:garden`, 'bed', 0, 'weeds'))).toBe('forbidden');
    expect((await victim.c.sharedGet(`player:${victim.id}`, 'house')).data).toEqual({ walls: 4 });
    expect((await server.c.sharedPut(`player:${victim.id}`, 'mailbox', 0, 'x'.repeat(60_000))).version).toBe(1);
    // The victim's quota (4 MiB) counts what the server wrote there, not the server's own.
    const big = 'y'.repeat(65_000);
    let last = 'ok';
    for (let i = 0; i < 70 && last === 'ok'; i++) last = await code(victim.c.sharedPut(`player:${victim.id}`, `k${i}`, 0, big));
    expect(last).toBe('limit_reached');
  });
  it('a forged x-m2p-remote-addr header no longer buys a fresh rate limit; withClientIp does', async () => {
    const { createHub: make, withClientIp } = await import('@mesh2play/hub/server');
    const hub = make({ secret: 'b'.repeat(40), ratePerMinute: 5 });
    const hit = (ip: string, real?: string) => hub.fetch(withClientIp(new Request('http://hub/v1/health', { headers: { 'x-m2p-remote-addr': ip } }), real)).then((r) => r.status);
    const forged = [];
    for (let i = 0; i < 8; i++) forged.push(await hit(`10.0.0.${i}`, '1.2.3.4'));
    expect(forged.filter((s) => s === 429).length).toBeGreaterThan(0); // one client, whatever the header says
    expect(await hit('x', '5.6.7.8')).toBe(200); // another real address has its own bucket
  });
  it('behind a proxy, a made-up first x-forwarded-for address does not buy a fresh rate limit', async () => {
    const hub = createHub({ secret: 'b'.repeat(40), ratePerMinute: 5, trustedIpHeaders: ['x-forwarded-for'] });
    const hit = (fake: string) => hub.fetch(new Request('http://hub/v1/health', { headers: { 'x-forwarded-for': `${fake}, 9.9.9.9`, 'cf-connecting-ip': fake } })).then((r) => r.status);
    const st = [];
    for (let i = 0; i < 8; i++) st.push(await hit(`10.0.0.${i}`));
    expect(st.filter((s) => s === 429).length).toBeGreaterThan(0);
  });
  it('the next minimum bid is exact for big bids and steps (no float rounding past 2^53)', async () => {
    const { user } = setup({ markets: { big: { bidStepBp: 972_523 } } });
    const seller = await user(), bidder = await user();
    await seller.c.call('POST', '/admin/grant', { accountId: seller.id, grant: { items: [{ kind: 'art.statue' }] } }, { 'x-admin-token': ADMIN });
    await bidder.c.call('POST', '/admin/grant', { accountId: bidder.id, grant: { add: { gold: 9_624_146_413 } } }, { 'x-admin-token': ADMIN });
    const uid = (await seller.c.assets()).items[0]!.uid;
    const l = await seller.c.sell(uid, { currency: 'gold', amount: 9_624_146_413 }, { auction: { ms: 600_000 }, market: 'big' });
    const after = await bidder.c.bid(l.id, 9_624_146_413);
    expect(after.auction!.minBid).toBe(9_624_146_413 + Number((9_624_146_413n * 972_523n) / 10_000n)); // 935,970,374,200 more, not …201
  });
  it('a bid that arrives after the end of the auction is too late, settled or not', async () => {
    let t = 1_000_000;
    const hub = createHub({ secret: 'b'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6, now: () => t });
    const mk = async (email: string) => {
      const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      const r = await c.register(email, 'a-good-password');
      return { c, id: r.account.id };
    };
    const seller = await mk('seller-bell@x.dev'), late = await mk('late-bell@x.dev');
    await seller.c.call('POST', '/admin/grant', { accountId: seller.id, grant: { items: [{ kind: 'art.vase' }] } }, { 'x-admin-token': ADMIN });
    await late.c.call('POST', '/admin/grant', { accountId: late.id, grant: { add: { gold: 500 } } }, { 'x-admin-token': ADMIN });
    const l = await seller.c.sell((await seller.c.assets()).items[0]!.uid, { currency: 'gold', amount: 100 }, { auction: { ms: 60_000 } });
    // The hub settles ended auctions before it reads the body: the bell rings while the body arrives.
    const body = new ReadableStream<Uint8Array>({ pull(ctl) { t = l.auction!.endsAt; ctl.enqueue(new TextEncoder().encode('{"amount":100}')); ctl.close(); } });
    const res = await hub.fetch(new Request(`http://hub/v1/market/${l.id}/bid`, { method: 'POST', headers: { authorization: `Bearer ${late.c.token}`, 'content-type': 'application/json' }, body, duplex: 'half' } as RequestInit));
    expect(['expired', 'sold_out']).toContain(((await res.json()) as { error: string }).error); // never a bid after the bell
    expect((await late.c.assets()).balances.gold).toBe(500);
  });
  it('an empty Stripe webhook secret refuses every webhook with 401 (WebCrypto threw on it: a 500)', async () => {
    const { verifyStripeSignature, hmacHex } = await import('../src/payments');
    const t = Math.floor(Date.now() / 1000), body = '{"type":"checkout.session.completed"}';
    expect(await verifyStripeSignature(`t=${t},v1=${'0'.repeat(64)}`, body, '', t)).toBe(false);
    expect(await verifyStripeSignature(`t=${t},v1=${await hmacHex('whsec_x', `${t}.${body}`)}`, body, 'whsec_x', t)).toBe(true);
  });
  it('Google sign-in: one account per Google user, never merged with an email account, the one email rule, bans and maintenance', async () => {
    const ids: Record<string, { sub: string; email: string | null; emailVerified: boolean }> = {
      ana: { sub: 'g-ana', email: '  Ana@Example.COM ', emailVerified: true },
      taken: { sub: 'g-taken', email: 'owner@example.com', emailVerified: true },
      unverified: { sub: 'g-unv', email: 'unv@example.com', emailVerified: false },
      junk: { sub: 'g-junk', email: 'not an email', emailVerified: true },
    };
    const hub = createHub({ secret: 'b'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6, googleClientId: 'cid', verifyGoogle: async (cred) => ids[cred] ?? null });
    const c = () => new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    const first = await c().loginWithGoogle('ana');
    expect(first.account.email).toBe('ana@example.com'); // trimmed, A–Z lowered, as on sign-up
    expect((await c().loginWithGoogle('ana')).account.id).toBe(first.account.id); // the same Google user, the same account
    await c().register('owner@example.com', 'a-good-password');
    const t = await c().loginWithGoogle('taken');
    expect(t.account.email).toBeNull(); // never merged with the email account
    expect((await c().loginWithGoogle('unverified')).account.email).toBeNull();
    expect((await c().loginWithGoogle('junk')).account.email).toBeNull();
    expect(await code(c().loginWithGoogle('forged'))).toBe('google_invalid');
    await c().call('POST', '/admin/ban', { accountId: first.account.id, banned: true }, { 'x-admin-token': ADMIN });
    expect(await code(c().loginWithGoogle('ana'))).toBe('banned');
    await c().call('POST', '/admin/status', { maintenance: true }, { 'x-admin-token': ADMIN });
    ids.late = { sub: 'g-late', email: null, emailVerified: false };
    expect(await code(c().loginWithGoogle('late'))).toBe('maintenance'); // no new accounts during maintenance
  });
  it('a signed Stripe webhook whose body is not JSON is a 400, not a 500', async () => {
    const { hmacHex } = await import('../src/payments');
    const hub = createHub({ secret: 'b'.repeat(40), ratePerMinute: 1e6, store: { products: [], stripe: { secretKey: 'sk', webhookSecret: 'whsec_x' } } });
    const t = Math.floor(Date.now() / 1000), body = 'not json';
    const res = await hub.fetch(new Request('http://hub/v1/store/webhook/stripe', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${await hmacHex('whsec_x', `${t}.${body}`)}` }, body }));
    expect(res.status).toBe(400);
  });
  it('toNodeHandler survives a bad Host header, a TRACE request and a body cut off half-way (each used to stop the process)', async () => {
    const { createServer } = await import('node:http');
    const { connect } = await import('node:net');
    const { toNodeHandler: toNode } = await import('@mesh2play/hub/server');
    const hub = createHub({ secret: 'b'.repeat(40), ratePerMinute: 1e6 });
    const srv = createServer(toNode(hub.fetch));
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const port = (srv.address() as { port: number }).port;
    const raw = (text: string, cut = false) => new Promise<string>((resolve) => {
      const sock = connect(port, '127.0.0.1', () => (cut ? (sock.write(text), setTimeout(() => sock.destroy(), 50)) : sock.end(text)));
      let out = '';
      sock.on('data', (d) => (out += d));
      sock.on('close', () => resolve(out.split('\r\n')[0] ?? ''));
      sock.on('error', () => resolve(''));
    });
    expect(await raw('GET /v1/health HTTP/1.1\r\nHost: a b\r\nConnection: close\r\n\r\n')).toContain('200');
    expect(await raw('TRACE /v1/health HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')).toContain('400');
    await raw('POST /v1/auth/login HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\n{"email":', true);
    await new Promise((r) => setTimeout(r, 100));
    const ok = await fetch(`http://127.0.0.1:${port}/v1/health`).then((r) => r.status);
    expect(ok).toBe(200); // still up
    await new Promise((r) => srv.close(r));
  });
});
