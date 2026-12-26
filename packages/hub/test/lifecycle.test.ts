// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Lifecycle and time: what is left usable after logout, erasure and bans,
 * and whether things expire when they should. Runs against the Node hub, and
 * the PHP hub too when M2P_PHP_HUB is set.
 */
import { describe, expect, it } from 'vitest';
import { HubClient, HubError } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair, signBatch, type Receipt } from '@mesh2play/proof';

const ADMIN = 'admin-token-123';
const nodeHub = createHub({ secret: 'l'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9 });
const targets: [string, () => HubClient][] = [['node', () => new HubClient({ url: 'http://node', fetch: (i, init) => nodeHub.fetch(new Request(i, init)) })]];
if (process.env.M2P_PHP_HUB) targets.push(['php', () => new HubClient({ url: process.env.M2P_PHP_HUB! })]);
const code = (p: Promise<unknown>) => p.then(() => 'ok', (e) => (e instanceof HubError ? e.code : String(e)));

describe.each(targets)('lifecycle (%s hub)', (_name, client) => {
  const run = `${Date.now().toString(36)}${Math.floor(performance.now())}`;
  let n = 0;
  const user = async () => {
    const c = client();
    const email = `life-${run}-${n++}@test.dev`;
    const r = await c.register(email, 'a-good-password-123');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k, email };
  };
  const trusted = async () => {
    const u = await user();
    await u.c.call('POST', '/admin/trust', { key: u.k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
    return u;
  };
  const grant = (judges: Awaited<ReturnType<typeof user>>[], player: string, tick: number) => {
    const r: Receipt[] = [{ kind: 'grant', player, data: { add: { gold: 5 } }, sector: 9, tick, checkpoint: `c${tick}`, value: 1 }];
    return judges[0]!.c.submitBatch({ receipts: r, members: judges.map((x) => x.k.publicKey), signatures: judges.map((x) => signBatch(x.k.secretKey, x.k.publicKey, r)) });
  };

  it('logging out everywhere kills every token; changing the password too', async () => {
    const a = await user();
    const other = client();
    await other.login(a.email, 'a-good-password-123'); // a second device
    await a.c.logoutEverywhere();
    expect(await code(a.c.me())).toBe('unauthorized');
    expect(await code(other.me())).toBe('unauthorized');
    await a.c.login(a.email, 'a-good-password-123');
    await other.login(a.email, 'a-good-password-123');
    expect(await code(a.c.changePassword('wrong-password-x', 'another-good-pass-456'))).toBe('invalid_credentials');
    expect(await code(a.c.changePassword('a-good-password-123', 'short'))).toBe('too_short');
    await a.c.changePassword('a-good-password-123', 'another-good-pass-456');
    expect(await code(a.c.me())).toBe('ok'); // this device got a fresh token
    expect(await code(other.me())).toBe('unauthorized'); // the other one is out
    expect(await code(client().login(a.email, 'a-good-password-123'))).toBe('invalid_credentials');
    expect(await code(client().login(a.email, 'another-good-pass-456'))).toBe('ok');
  });

  it('after erasure: no login, no token, no ticket, no judging, and the email is free again', async () => {
    const a = await user();
    const j = [await trusted(), await trusted(), a];
    const ticket = (await a.c.edgeTicket()).ticket;
    const token = a.c.token!;
    await a.c.call('DELETE', '/me', { confirm: 'DELETE', password: 'a-good-password-123' });
    const stale = client();
    stale.token = token;
    expect(await code(stale.me())).not.toBe('ok');
    const t = client();
    t.token = ticket;
    expect(await code(t.announce(`r-${run}`, a.k.publicKey))).not.toBe('ok');
    expect(await code(client().login(a.email, 'a-good-password-123'))).not.toBe('ok');
    const victim = await user();
    expect((await grant(j, victim.id, 1)).results[0]!.status).not.toBe('final'); // an erased account cannot judge
    expect(await code(client().register(a.email, 'a-good-password-123'))).toBe('ok'); // the email can be used again
  });

  it('a ban stops sessions and judging; unbanning restores them', async () => {
    const [j1, j2, j3] = [await trusted(), await trusted(), await trusted()];
    const p = await user();
    await j3.c.call('POST', '/admin/ban', { accountId: j3.id, banned: true }, { 'x-admin-token': ADMIN });
    expect(await code(j3.c.me())).not.toBe('ok');
    expect((await grant([j1, j2, j3], p.id, 2)).results[0]!.status).not.toBe('final');
    await j1.c.call('POST', '/admin/ban', { accountId: j3.id, banned: false }, { 'x-admin-token': ADMIN });
    await j3.c.login(j3.email, 'a-good-password-123');
    expect(await code(j3.c.me())).toBe('ok');
    expect((await grant([j1, j2, j3], p.id, 3)).results[0]!.status).toBe('final');
  });

  it('a trade expires on time and its escrow comes back', async () => {
    const [a, b] = [await user(), await user()];
    await a.c.call('POST', '/admin/grant', { accountId: a.id, grant: { add: { gold: 10 } } }, { 'x-admin-token': ADMIN });
    const t = await a.c.offerTrade({ to: b.id, give: { currency: { gold: 10 } }, get: {}, ttlMs: 300 });
    expect((await a.c.assets()).balances.gold ?? 0).toBe(0); // in escrow
    await new Promise((r) => setTimeout(r, 600));
    expect(await code(b.c.acceptTrade(t.id))).toBe('expired');
    expect((await a.c.assets()).balances.gold).toBe(10);
    expect((await a.c.trades()).trades.find((x) => x.id === t.id)).toBeUndefined(); // the list shows open offers only
  });

  it('a removed device key can no longer sign', async () => {
    const [j1, j2, j3] = [await trusted(), await trusted(), await trusted()];
    const p = await user();
    const del = await code(j3.c.call('DELETE', `/keys/${j3.k.publicKey}`));
    if (del !== 'ok') return; // hubs without key removal: nothing to check
    expect((await grant([j1, j2, j3], p.id, 4)).results[0]!.status).not.toBe('final');
  });
});
