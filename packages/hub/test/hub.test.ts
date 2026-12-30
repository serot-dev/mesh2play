// Mesh2Play — developed by Serot.Dev — MIT License
import { generateKeyPair, publicKeyOf, signBatch, signValue } from '@mesh2play/proof';
import { createLocalJWKSet } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { HubClient } from '@mesh2play/hub';
import { cloudflareTurn, createHub, runConformance, toNodeHandler } from '@mesh2play/hub/server';
import { verifyGoogleIdToken } from '../src/auth/google';
import { GOOGLE_CLIENT, TEST_BUNDLE, TEST_ROOT_FP, TEST_ROOT_P384_FP, appleTx, googleCredential, googleToken, signApple, signAppleP384 } from './iap-fixture';
import { googleCerts, googlePlayMock } from './google-play-mock.mjs';
import { CF_KEY, CF_TOKEN, CF_TURN_URLS, cloudflareTurnMock } from './cloudflare-turn-mock.mjs';

const iapStore = {
  apple: { bundleId: TEST_BUNDLE, environment: 'Sandbox' as const, rootFingerprints: [TEST_ROOT_FP] },
  google: {
    packageName: 'com.mesh2play.test', serviceAccount: { client_email: 'tests@mesh2play.iam', private_key: readFileSync(new URL('./fixtures/google-test-sa.key', import.meta.url), 'utf8') },
    tokenUrl: 'http://google/token', apiBase: 'http://google', fetch: googlePlayMock() as typeof fetch,
  },
};
const iapProduct = { id: 'gems_iap', name: '100 gems', price: { amount: 99, currency: 'eur' }, grants: { add: { gems: 100 } }, apple: 'com.mesh2play.test.gems', google: 'gems_test' };

describe('reference hub', () => {
  it('passes the conformance suite', async () => {
    const hub = createHub({ secret: 's'.repeat(40), adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 100_000, store: {
        products: [{ id: 'starter', name: 'Starter pack', price: { amount: 499, currency: 'eur' }, grants: { add: { gems: 500 }, items: [{ kind: 'mount.horse' }], entitle: { vip: 30 } }, limit: 1 }, iapProduct],
        iap: iapStore,
        webhookSecret: 'custom-webhook-secret',
        stripe: { secretKey: 'sk_test_x', webhookSecret: 'whsec_test', fetch: (async () => new Response(JSON.stringify({ id: 'cs_test_1', url: 'https://checkout.stripe.test/cs_test_1' }))) as typeof fetch },
      }, worlds: [{ id: 'eu1', name: 'Europe 1', region: 'eu', capacity: 5000 }, { id: 'global', name: 'Global' }], currencies: { crystals: { earnable: false, tradeable: false } }, exchange: [{ from: 'silver', to: 'gold', give: 100, get: 1 }, { from: 'gold', to: 'silver', give: 1, get: 100 }], markets: { global: {}, desert: { currencies: ['sand'], feeBp: 1000, auctions: false }, fast: { bidStepBp: 1000, auctionMaxMs: 60000, noteMax: 0 } }, lowerIsBetter: ['laps.*'], sumBoards: ['kills.*'], committeeBoards: ['race.*'], googleClientId: GOOGLE_CLIENT, verifyGoogle: (cred, id) => verifyGoogleIdToken(cred, id, createLocalJWKSet(googleCerts())), committeeSpaces: ['sleep'], committeeKeepDays: 8 / 86_400, guildMaxMembers: 3, committeeValuePerHour: 1000, witnessedValuePerHour: 5000, edges: [{ url: 'wss://edge.test/eu', key: publicKeyOf('a5'.repeat(32)), region: 'eu' }], guests: { perIpPerHour: 4 }, roomLimits: { 'cap-': 2 }, roomTypes: { duel: { max: 2, spectators: 1, visibility: ['public', 'private', 'friends', 'guild', 'invite'], holdSeconds: 10 }, trio: { max: 3, reserved: 1, visibility: ['private'] }, hall: { max: 20, visibility: ['guild', 'invite'], persistent: true, guests: false } }, turn: { urls: ['turn:turn.test:3478'], secret: 'turn-secret-0123456789', ttl: 3600 }, turnProvider: cloudflareTurn({ keyId: CF_KEY, apiToken: CF_TOKEN, fetch: cloudflareTurnMock() as typeof fetch }), staffRoles: { admin: ['*'], gm: ['grant', 'resolve', 'kick', 'announce', 'maintenance', 'flags'], moderator: ['ban', 'judge', 'mute', 'kick', 'flags'], lead: ['roles', 'mute', 'kick'] }, economyPolicy: (e) => (e.kind?.startsWith('cursed') || e.kinds?.some((k) => k.startsWith('cursed')) ? 'cursed_item' : null), catalog: [{ sku: 'chair', kind: 'furniture.chair', price: { currency: 'gold', amount: 50 } }, ...Array.from({ length: 50 }, (_, i) => ({ sku: `plot-${i + 1}`, kind: 'house.plot', price: { currency: 'gold', amount: 500 }, unique: true }))] });
    const client = () => new HubClient({ url: 'http://hub.test', fetch: (input, init) => hub.fetch(new Request(input, init)) });
    const results = await runConformance({ client, adminToken: 'admin-token-123', worlds: ['eu1', 'global'], store: { product: 'starter', webhookSecret: 'custom-webhook-secret', stripeWebhookSecret: 'whsec_test' }, iap: { apple: appleTx, google: googleToken }, money: true, leadRole: true, lowerBoards: true, sumBoards: true, committeeBoards: true, google: { clientId: GOOGLE_CLIENT, credential: googleCredential }, committeeSpaces: true, committeeKeepMs: 8000, guildCap: 3, committeeCap: 1000, witnessedCap: 5000, edge: { url: 'wss://edge.test/eu', region: 'eu', secret: 'a5'.repeat(32) }, guests: { perIpPerHour: 4 }, roomCap: { prefix: 'cap-', max: 2 }, rooms: true, ice: { stun: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'], turn: { urls: ['turn:turn.test:3478'], secret: 'turn-secret-0123456789', ttl: 3600 }, provider: { urls: CF_TURN_URLS, secret: CF_TOKEN } } });
    expect(results.some((r) => r.name.includes('App Store'))).toBe(true);
    expect(results.some((r) => r.name.startsWith('guests:'))).toBe(true);
    expect(results.some((r) => r.name.startsWith('rooms: a full room'))).toBe(true);
    expect(results.some((r) => r.name.startsWith('ice:'))).toBe(true);
    expect(results.some((r) => r.name.startsWith('edge hubs:'))).toBe(true);
    expect(results.filter((r) => r.name.startsWith('rooms:')).length).toBeGreaterThanOrEqual(7);
    const failed = results.filter((r) => !r.ok);
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
    expect(results.length).toBeGreaterThanOrEqual(12);
  }, 60_000);

  it('works with a separate edge hub sharing the secret', async () => {
    const secret = 'e'.repeat(40);
    const home = createHub({ secret, adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 100_000, marketFeeBp: 500, catalog: [{ sku: 'chair', kind: 'furniture.chair', price: { currency: 'gold', amount: 50 } }, ...Array.from({ length: 50 }, (_, i) => ({ sku: `plot-${i + 1}`, kind: 'house.plot', price: { currency: 'gold', amount: 500 }, unique: true }))] });
    const edge = createHub({ secret, edgeOnly: true, ratePerMinute: 100_000, homeUrl: 'http://home', revocationPollMs: 0, fetch: ((i: RequestInfo | URL, init?: RequestInit) => home.fetch(new Request(i, init))) as typeof fetch });
    const client = () => new HubClient({ url: 'http://home', fetch: (i, init) => home.fetch(new Request(i, init)) });
    const edgeClient = (token: string) => new HubClient({ url: 'http://edge', token, fetch: (i, init) => edge.fetch(new Request(i, init)) });
    const results = await runConformance({ client, edgeClient, edgeRevokes: true, adminToken: 'admin-token-123', marketFeeBp: 500 });
    expect(results.filter((r) => !r.ok)).toEqual([]);
    // Tickets renew themselves through the home client.
    const c = client();
    await c.register('renew@test.dev', 'a-good-password');
    const e = await c.edge('http://edge', (i, init) => edge.fetch(new Request(i, init)));
    e.token = 'expired.ticket';
    expect((await e.health()).ok).toBe(true);
    await expect(e.poll('room', 'a'.repeat(64))).rejects.toMatchObject({ code: 'forbidden' }); // renewed, then key check
  }, 60_000);

  it('an edge whose anchor hub was down for minutes still learns of a ban made meanwhile', async () => {
    const secret = 'e'.repeat(40);
    let t = 1_000_000, down = false;
    const home = createHub({ secret, adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 1e6, now: () => t });
    const edge = createHub({ secret, edgeOnly: true, ratePerMinute: 1e6, homeUrl: 'http://home', revocationPollMs: 0, now: () => t,
      fetch: (async (i: RequestInfo | URL, init?: RequestInit) => (down ? Promise.reject(new Error('down')) : home.fetch(new Request(i, init)))) as typeof fetch });
    const c = new HubClient({ url: 'http://home', fetch: (i, init) => home.fetch(new Request(i, init)) });
    const { account } = await c.register('edge-ban@test.dev', 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    const e = new HubClient({ url: 'http://edge', token: (await c.edgeTicket()).ticket, fetch: (i, init) => edge.fetch(new Request(i, init)) });
    await e.poll('room', k.publicKey); // works, and the edge has pulled once
    down = true;
    t += 10_000;
    await c.call('POST', '/admin/ban', { accountId: account.id, banned: true }, { 'x-admin-token': 'admin-token-123' });
    for (let i = 0; i < 30; i++) { t += 10_000; await e.health(); } // five minutes of failed pulls
    down = false;
    t += 10_000;
    await e.health(); // the pull that works again
    await expect(e.poll('room', k.publicKey)).rejects.toMatchObject({ status: 401 });
  });

  it('an edge whose clock is 10 minutes off the anchor hub still hears of bans (it uses the anchor hub\'s time)', async () => {
    const secret = 'k'.repeat(40);
    let t = 5_000_000;
    const home = createHub({ secret, adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 1e6, now: () => t });
    for (const skew of [600_000, -600_000]) {
      const edge = createHub({ secret, edgeOnly: true, ratePerMinute: 1e6, homeUrl: 'http://home', revocationPollMs: 0, now: () => t + skew,
        fetch: (async (i: RequestInfo | URL, init?: RequestInit) => home.fetch(new Request(i, init))) as typeof fetch });
      const c = new HubClient({ url: 'http://home', fetch: (i, init) => home.fetch(new Request(i, init)) });
      const { account } = await c.register(`skew${skew}@test.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      const e = new HubClient({ url: 'http://edge', token: (await c.edgeTicket()).ticket, fetch: (i, init) => edge.fetch(new Request(i, init)) });
      const warn = console.warn;
      console.warn = () => {};
      try {
        if (skew < 0) await e.poll('room', k.publicKey); // 10 minutes behind: the ticket is still valid there
        t += 1_000;
        await c.call('POST', '/admin/ban', { accountId: account.id, banned: true }, { 'x-admin-token': 'admin-token-123' });
        t += 1_000;
        await expect(e.poll('room', k.publicKey)).rejects.toMatchObject({ status: 401 });
      } finally {
        console.warn = warn;
      }
    }
  });

  it('an edge whose clock is set back still polls the anchor hub (it waited for the clock to catch up)', async () => {
    const secret = 'b'.repeat(40);
    let t = 9_000_000, et = 9_000_000;
    const home = createHub({ secret, adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 1e6, now: () => t });
    const edge = createHub({ secret, edgeOnly: true, ratePerMinute: 1e6, homeUrl: 'http://home', now: () => et,
      fetch: (async (i: RequestInfo | URL, init?: RequestInit) => home.fetch(new Request(i, init))) as typeof fetch });
    const c = new HubClient({ url: 'http://home', fetch: (i, init) => home.fetch(new Request(i, init)) });
    const { account } = await c.register('setback@test.dev', 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    const e = new HubClient({ url: 'http://edge', token: (await c.edgeTicket()).ticket, fetch: (i, init) => edge.fetch(new Request(i, init)) });
    await e.poll('room', k.publicKey); // pulled once at et
    et -= 30_000; // NTP sets the edge's clock back 30 s
    t += 11_000;
    await c.call('POST', '/admin/ban', { accountId: account.id, banned: true }, { 'x-admin-token': 'admin-token-123' });
    et += 11_000; // 11 s later in real time: a poll is due, though the clock reads earlier than the last one
    await expect(e.poll('room', k.publicKey)).rejects.toMatchObject({ status: 401 });
  });

  it('rate limits per IP', async () => {
    let t = 0;
    const hub = createHub({ secret: 's'.repeat(40), ratePerMinute: 3, now: () => t });
    const call = () => hub.fetch(new Request('http://hub.test/v1/health', { headers: { 'cf-connecting-ip': '1.2.3.4' } }));
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await call()).status);
    expect(statuses).toEqual([200, 200, 200, 429]);
    t = 60_000;
    expect((await call()).status).toBe(200);
    t = 120_000;
    expect((await call()).status).toBe(200);
    t = 60_000; // the clock goes back a minute (NTP): the bucket used to be drained by it
    expect((await call()).status).toBe(200);
  });
});

describe('committee spaces', () => {
  it("a guest's signature counts for nothing, nor a banned player's", async () => {
    const hub = createHub({ secret: 's'.repeat(40), adminToken: 'admin-token-123', committeeSpaces: ['sleep'], guests: { perIpPerHour: 10 } });
    const client = () => new HubClient({ url: 'http://hub.test', fetch: (u, i) => hub.fetch(new Request(u, i)) });
    let n = 0;
    const player = async (guest = false) => {
      const c = client();
      if (guest) await c.guest();
      else await c.register(`p${++n}@test.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      return { c, k, id: (await c.me()).id };
    };
    const [a, b, writer, g] = [await player(), await player(), await player(), await player(true)];
    const data = { s: { open: true }, at: 1 };
    const sig = (x: { k: { publicKey: string; secretKey: string } }) => [x.k.publicKey, signValue(x.k.secretKey, { t: 'm2p.shared', space: 'sleep', key: 'door', version: 0, data })] as [string, string];
    await expect(writer.c.sharedPut('sleep', 'door', 0, data, [sig(a), sig(g)])).rejects.toMatchObject({ code: 'forbidden' });
    await writer.c.adminBan('admin-token-123', b.id, true);
    await expect(writer.c.sharedPut('sleep', 'door', 0, data, [sig(a), sig(b)])).rejects.toMatchObject({ code: 'forbidden' });
    await writer.c.adminBan('admin-token-123', b.id, false);
    expect((await writer.c.sharedPut('sleep', 'door', 0, data, [sig(a), sig(b)])).version).toBe(1);
  });
});

describe('players behind one address', () => {
  it('each signed-in player has their own limit; anonymous requests and forged tokens share the address\'s', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 5, now: () => 0, ipOf: () => '100.64.0.1' }); // one carrier-grade NAT address
    const f = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
    const players = [];
    for (let i = 0; i < 4; i++) {
      const c = new HubClient({ url: 'http://hub', fetch: f });
      await c.register(`nat${i}@test.dev`, 'a-good-password'); // 4 of the address's 5
      players.push(c);
    }
    // Signed in, each of the 4 makes its own 15 requests a minute, three times the rate (60 from one
    // address): a player in a room polls every 2 s, with bridges and handshakes on top.
    for (const c of players) for (let k = 0; k < 15; k++) await c.me();
    await expect(players[0]!.me()).rejects.toMatchObject({ code: 'rate_limited' }); // one player is still limited
    expect((await f('http://hub/v1/health')).status).toBe(200); // the address's 5th anonymous request
    expect((await f('http://hub/v1/health')).status).toBe(429);
    const forged = await f('http://hub/v1/me', { headers: { authorization: `Bearer ${players[1]!.token!.split('.')[0]}.${'0'.repeat(64)}` } });
    expect(forged.status).toBe(429); // a made-up token counts as anonymous
  });

  it('four players whose accounts fall in the same row of the address\'s limit each keep their own pace', async () => {
    let t = 0;
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 5, now: () => t, ipOf: () => '100.64.0.2' });
    const f = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
    // The address's share is kept in 8 rows, by the account's last hex digit: sign-ups until four
    // accounts share one (25 are enough), a minute apart every 4 (the address's limit for sign-ups).
    const rows = new Map<number, HubClient[]>();
    let same: HubClient[] | undefined;
    for (let i = 0; i < 25 && !same; i++) {
      if (i % 4 === 3) t += 60_000;
      const c = new HubClient({ url: 'http://hub', fetch: f });
      const { account } = await c.register(`row${i}@test.dev`, 'a-good-password');
      const row = parseInt(account.id.slice(-1), 16) % 8;
      rows.set(row, [...(rows.get(row) ?? []), c]);
      if (rows.get(row)!.length === 4) same = rows.get(row);
    }
    for (const c of same!) for (let k = 0; k < 15; k++) await c.me(); // each at its own limit
    await expect(same![0]!.me()).rejects.toMatchObject({ code: 'rate_limited' });
  });
});

describe('App Store refunds', () => {
  it('a signed REFUND notification marks the order refunded; forged ones are refused', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, store: { products: [iapProduct], iap: iapStore } });
    const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    const { account } = await c.register('iap@x.dev', 'a-good-password');
    const order = await c.redeemPurchase({ provider: 'apple', transaction: appleTx(account.id, 'tx-refund-1') });
    const notify = (signedPayload: string) => hub.fetch(new Request('http://hub/v1/store/webhook/apple', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signedPayload }) }));
    const payload = { notificationType: 'REFUND', data: { bundleId: TEST_BUNDLE, signedTransactionInfo: appleTx(account.id, 'tx-refund-1') } };
    expect((await notify(signApple(payload, { leaf: 'other-leaf.pem' }))).status).toBe(401); // leaf without the App Store OID
    expect((await c.orders()).orders.find((x) => x.id === order.id)!.status).toBe('fulfilled');
    expect((await notify(signApple(payload))).status).toBe(200);
    expect((await c.orders()).orders.find((x) => x.id === order.id)!.status).toBe('refunded');
  });

  it('verifies a P-384 / SHA-384 chain like Apple\'s real one', async () => {
    const { verifyAppleTransaction } = await import('../src/iap');
    const jws = signAppleP384({ bundleId: TEST_BUNDLE, environment: 'Production', transactionId: 't384', productId: 'p', appAccountToken: 'ABC' });
    expect(await verifyAppleTransaction(jws, { bundleId: TEST_BUNDLE, rootFingerprints: [TEST_ROOT_P384_FP] })).toMatchObject({ transactionId: 't384', account: 'abc', revoked: false });
    await expect(verifyAppleTransaction(jws, { bundleId: TEST_BUNDLE, rootFingerprints: [TEST_ROOT_FP] })).rejects.toThrow(/untrusted/);
    const parts = jws.split('.');
    await expect(verifyAppleTransaction(`${parts[0]}.${parts[1]}.${parts[2]!.slice(0, -4)}AAAA`, { bundleId: TEST_BUNDLE, rootFingerprints: [TEST_ROOT_P384_FP] })).rejects.toThrow(/signature/);
  });

  it('pins the real Apple root by default', async () => {
    const { verifyAppleJws, APPLE_ROOT_G3_SHA256 } = await import('../src/iap');
    expect(APPLE_ROOT_G3_SHA256).toHaveLength(64);
    await expect(verifyAppleJws(appleTx('a', 'b'), {})).rejects.toThrow(/untrusted root/); // our test chain is not Apple's
  });
});

describe('friend limits', () => {
  it('caps pending requests so nobody can flood an inbox', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 1_000_000 });
    const mk = async (n: number) => {
      const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      return { c, id: (await c.register(`f${n}@x.dev`, 'a-good-password')).account.id };
    };
    const spammer = await mk(0);
    const targets = await Promise.all(Array.from({ length: 101 }, (_, i) => mk(i + 1)));
    for (const t of targets.slice(0, 100)) await spammer.c.requestFriend(t.id);
    await expect(spammer.c.requestFriend(targets[100]!.id)).rejects.toMatchObject({ code: 'limit_reached' });
    await spammer.c.requestFriend(targets[0]!.id); // repeating a pending request is a no-op, not an error
  }, 60_000);
});

describe('pickEdge', () => {
  it('is stable and only moves the rooms of a removed edge', async () => {
    const { pickEdge } = await import('@mesh2play/hub');
    const edges = ['https://e1', 'https://e2', 'https://e3', 'https://e4'];
    const rooms = Array.from({ length: 2000 }, (_, i) => `room-${i}`);
    const before = rooms.map((r) => pickEdge(r, edges));
    const counts = edges.map((e) => before.filter((x) => x === e).length);
    expect(Math.min(...counts)).toBeGreaterThan(380);
    const after = rooms.map((r) => pickEdge(r, edges.slice(0, 3)));
    rooms.forEach((_, i) => before[i] !== 'https://e4' && expect(after[i]).toBe(before[i]));
  });

  it('a sender flooding a player’s queue cannot push out the others’ signals', async () => {
    // Found in the full review: a full queue dropped its oldest signals, whoever sent them, so one
    // sender could bury the handshake signals of everyone else.
    const hub = createHub({ secret: 'q'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6 });
    const mk = async (n: string) => {
      const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      await c.register(`${n}@x.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      return { c, key: k.publicKey };
    };
    const [victim, friend, flooder] = [await mk('victim'), await mk('friend'), await mk('flooder')];
    for (const p of [victim, friend, flooder]) await p.c.announce('r', p.key);
    await friend.c.signal('r', friend.key, victim.key, 'the-real-offer');
    for (let i = 0; i < 300; i++) await flooder.c.signal('r', flooder.key, victim.key, `junk-${i}`);
    const got = (await victim.c.poll('r', victim.key)).messages;
    expect(got.some((m) => m.data === 'the-real-offer')).toBe(true);
    expect(got.length).toBeLessThanOrEqual(200);
  });

  it('spreads signalling rooms over the edges, the same edge for a room everywhere', async () => {
    const { pickEdge } = await import('@mesh2play/hub');
    const edges = ['https://e1', 'https://e2', 'https://e3', 'https://e4'];
    const rooms = Array.from({ length: 400 }, (_, i) => pickEdge(`r:${i.toString(16)}`, edges));
    expect(new Set(rooms).size).toBe(4);
    expect(pickEdge('m:platform-race', edges)).toBe(pickEdge('m:platform-race', [...edges].reverse()));
  });
});

describe('extension points', () => {
  it('custom routes can authenticate players and hooks see final receipts', async () => {
    const seen: string[] = [];
    const hub = createHub({ secret: 'x'.repeat(40), bcryptCost: 4, ratePerMinute: 1e6, judgeMinReputation: 0, hooks: { onReceiptFinal: (r) => seen.push(r.kind) } });
    const app = async (req: Request) =>
      new URL(req.url).pathname === '/game/hello' ? Response.json({ hello: (await hub.authenticate(req))?.email ?? null }) : hub.fetch(req);
    const c = new HubClient({ url: 'http://hub', fetch: (i, init) => app(new Request(i, init)) });
    await c.register('ext@x.dev', 'a-good-password');
    expect(await (await app(new Request('http://hub/game/hello', { headers: { authorization: `Bearer ${c.token}` } }))).json()).toEqual({ hello: 'ext@x.dev' });
    const { generateKeyPair, signBatch } = await import('@mesh2play/proof');
    const judges = await Promise.all([0, 1, 2].map(async (i) => {
      const j = new HubClient({ url: 'http://hub', fetch: (x, init) => app(new Request(x, init)) });
      await j.register(`j${i}@x.dev`, 'a-good-password');
      const k = generateKeyPair();
      await j.registerKey(k.secretKey, k.publicKey);
      return { j, k };
    }));
    const r = { kind: 'quest_done', player: 'someone', data: { quest: 'q1' }, sector: 1, tick: 1, checkpoint: 'c', value: 1 };
    await judges[0]!.j.submitBatch({ receipts: [r], members: judges.map((x) => x.k.publicKey), signatures: judges.map((x) => signBatch(x.k.secretKey, x.k.publicKey, [r])) });
    expect(seen).toEqual(['quest_done']);
  });
});

describe('your own endpoints (extraRoutes)', () => {
  it('serves them after the built-in ones, with the account, params, body and errors', async () => {
    const hub = createHub({
      secret: 's'.repeat(32), bcryptCost: 4,
      extraRoutes: [
        { method: 'GET', path: '/game/daily/:day', handler: async (ctx) => ({ me: (await ctx.account()).id, day: ctx.params.day }) },
        { method: 'POST', path: '/game/echo', handler: async (ctx) => ({ got: await ctx.body() }) },
        { method: 'GET', path: '/game/nope', handler: (ctx) => ctx.fail(409, 'conflict') },
        { method: 'GET', path: '/me', handler: () => ({ hijacked: true }) }, // cannot shadow a built-in
      ],
    });
    const c = new HubClient({ url: 'http://h', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    await expect(c.call('GET', '/game/daily/mon')).rejects.toThrow(/401/);
    const r = await c.register('x@test.dev', 'a-good-password');
    expect(await c.call('GET', '/game/daily/mon')).toEqual({ me: r.account.id, day: 'mon' });
    expect(await c.call('POST', '/game/echo', { a: 1 })).toEqual({ got: { a: 1 } });
    await expect(c.call('GET', '/game/nope')).rejects.toThrow(/409/);
    expect(await c.call('GET', '/me')).not.toHaveProperty('hijacked');
  });

  it('what fails inside is in the server\'s log, with where, and never in the answer', async () => {
    const hub = createHub({ secret: 's'.repeat(32), bcryptCost: 4, extraRoutes: [{ method: 'GET', path: '/game/broken', handler: () => { throw new Error('the shop table is gone'); } }] });
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const r = await hub.fetch(new Request('http://h/v1/game/broken?email=ana@test.dev'));
      expect([r.status, await r.text()]).toEqual([500, '{"error":"internal"}']);
      const res = { status: 0, headersSent: false, writableEnded: false, writeHead(s: number) { this.status = s; }, end() { this.writableEnded = true; }, destroy() {} };
      // (Given what is not a handler: said too.)
      await toNodeHandler(hub as never)({ url: '/v1/health', method: 'GET', headers: {}, socket: {}, destroy() {}, async *[Symbol.asyncIterator]() {} }, res);
      expect(res.status).toBe(500);
      const lines = said.mock.calls.map(([x]) => String(x));
      expect(lines).toHaveLength(2);
      expect(lines[0]).toMatch(/^mesh2play hub: GET \/v1\/game\/broken failed: Error: the shop table is gone\n +at /);
      expect(lines[1]).toMatch(/GET \/v1\/health failed: TypeError/);
      expect(lines.join()).not.toContain('ana@test.dev');
    } finally {
      said.mockRestore();
    }
  });

  it('leaderboards keep the best 100 in order, ties by player, and refresh on every new score', async () => {
    const hub = createHub({ secret: 's'.repeat(40), adminToken: 'A', bcryptCost: 4, ratePerMinute: 1e9, lowerIsBetter: ['laps.*'] });
    const mk = async (i: number) => {
      const c = new HubClient({ url: 'http://h', fetch: (u, init) => hub.fetch(new Request(u, init)) });
      await c.register(`lb${i}@x.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      await c.call('POST', '/admin/trust', { key: k.publicKey, trusted: true }, { 'x-admin-token': 'A' });
      return { c, k };
    };
    const judges = await Promise.all([0, 1, 2].map(mk));
    let tick = 0;
    const submit = async (rows: [string, string, number][]) => {
      const receipts = rows.map(([board, player, score]) => ({ kind: 'score', player, data: { board, score }, sector: 1, tick: ++tick, checkpoint: `c${tick}`, value: 1 }));
      await judges[0]!.c.submitBatch({ receipts, members: judges.map((j) => j.k.publicKey), signatures: judges.map((j) => signBatch(j.k.secretKey, j.k.publicKey, receipts)) });
    };
    const scores = Array.from({ length: 250 }, (_, i) => [`p${String(i).padStart(3, '0')}`, (i * 37) % 60] as const);
    await submit(scores.map(([p, s]) => ['big', p, s]));
    await submit(scores.map(([p, s]) => ['laps.oval', p, s + 1]));
    const want = (up: boolean, add = 0) => [...scores].map(([player, s]) => ({ player, score: s + add })).sort((x, y) => (up ? x.score - y.score : y.score - x.score) || (x.player < y.player ? -1 : 1));
    expect((await judges[0]!.c.leaderboard('big', 100)).entries).toEqual(want(false).slice(0, 100));
    expect((await judges[0]!.c.leaderboard('laps.oval', 100)).entries).toEqual(want(true, 1).slice(0, 100));
    expect((await judges[0]!.c.leaderboard('big', 5)).entries).toEqual(want(false).slice(0, 5));
    await submit([['big', 'p249', 1000], ['laps.oval', 'p248', 0]]); // a new best on each board shows on the next read
    expect((await judges[0]!.c.leaderboard('big', 1)).entries).toEqual([{ player: 'p249', score: 1000 }]);
    expect((await judges[0]!.c.leaderboard('laps.oval', 1)).entries).toEqual([{ player: 'p248', score: 0 }]);
    expect((await judges[0]!.c.leaderboard('nobody-here')).entries).toEqual([]);
  });
});
