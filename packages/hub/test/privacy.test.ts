// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What one player can learn about another, through every read endpoint:
 * never their email, password hash, save, balances, memberships or ledger.
 * Runs against the PHP hub too when M2P_PHP_HUB is set.
 */
import { describe, expect, it } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair } from '@mesh2play/proof';

const ADMIN = 'admin-token-123';
const node = createHub({ secret: 'd'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e9 });
const targets: [string, () => HubClient][] = [['node', () => new HubClient({ url: 'http://h', fetch: (i, init) => node.fetch(new Request(i, init)) })]];
if (process.env.M2P_PHP_HUB) targets.push(['php', () => new HubClient({ url: process.env.M2P_PHP_HUB! })]);

describe.each(targets)('privacy (%s hub)', (_name, mk) => {
  it("another player sees nothing private: email, hash, save, balances, memberships, ledger", async () => {
    const tag = Math.random().toString(36).slice(2);
    const A = mk(), B = mk();
    const a = await A.register(`alice-${tag}@mail.test`, 'a-good-password');
    const b = await B.register(`bob-${tag}@mail.test`, 'a-good-password');
    const kb = generateKeyPair();
    await B.registerKey(kb.secretKey, kb.publicKey);
    await mk().call('POST', '/admin/grant', { accountId: b.account.id, grant: { add: { gold: 100 }, entitle: { vip: 30 }, items: [{ uid: `bob-sword-${tag}`, kind: 'weapon.sword' }] } }, { 'x-admin-token': ADMIN });
    await B.save(0, { secretNote: `bob-save-${tag}` });
    await B.call('POST', `/friends/${a.account.id}`, {});
    const seen: unknown[] = [];
    for (const p of ['/me', '/friends', `/assets?account=${b.account.id}`, `/nodes/${kb.publicKey}`, '/market', '/trades', '/store/orders', '/worlds', '/save', '/me/export']) {
      try {
        seen.push(await A.call('GET', p));
      } catch (e) {
        seen.push(String(e));
      }
    }
    const text = JSON.stringify(seen);
    for (const secret of [`bob-${tag}`, `bob-save-${tag}`, '$2', kb.secretKey]) expect(text, secret).not.toContain(secret);
    const theirs = await A.assets(b.account.id);
    expect(theirs.items.map((i) => i.uid)).toEqual([`bob-sword-${tag}`]); // items: for trade and inspect screens
    expect(theirs.balances).toEqual({});
    expect(theirs.entitlements).toEqual({});
    await expect(A.ledger({ player: b.account.id })).rejects.toMatchObject({ code: 'forbidden' });
    expect((await B.assets()).balances.gold).toBe(100); // all of your own
  });
});
