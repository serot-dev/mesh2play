// Mesh2Play — developed by Serot.Dev — MIT License
import { generateKeyPair } from '@mesh2play/trust';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { ADMIN_PAGE } from '../src/admin-page';

const ADMIN = 'admin-token-123';
function setup(now = () => Date.now()) {
  const hub = createHub({ secret: 's'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6, now });
  const client = () => new HubClient({ url: 'http://hub.test', fetch: (i, init) => hub.fetch(new Request(i, init)) });
  const player = async (email: string) => {
    const c = client();
    const r = await c.register(email, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, id: r.account.id, k };
  };
  return { hub, client, player };
}

describe("who is online (the staff's view)", () => {
  it('the PHP hub serves the very same staff page', () => {
    expect(readFileSync(new URL('../../../hub-php/src/admin.html', import.meta.url), 'utf8')).toBe(ADMIN_PAGE);
  });

  it('serves the staff page at /admin, never cached or framed, and not on an edge hub', async () => {
    const { hub } = setup();
    const r = await hub.fetch(new Request('http://hub.test/admin'));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-security-policy')).toContain("connect-src 'self'");
    expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(await r.text()).toBe(ADMIN_PAGE);
    const edge = createHub({ secret: 's'.repeat(40), edgeOnly: true, ratePerMinute: 1e6 });
    expect((await edge.fetch(new Request('http://edge.test/admin'))).status).toBe(404);
  });

  it('staff with the flags permission see it, other players do not', async () => {
    const { client, player } = setup();
    const mod = await player('mod@test.dev');
    const other = await player('other@test.dev');
    await client().adminRoles(ADMIN, mod.id, ['moderator']);
    await mod.c.login('mod@test.dev', 'a-good-password');
    await other.c.announce('room-1', other.k.publicKey);
    expect((await mod.c.adminOnline()).players.map((p) => p.peer)).toEqual([other.k.publicKey]);
    await expect(other.c.adminOnline()).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('a poll carries the note with the presence it refreshes, and the note goes when the player does', async () => {
    let t = 1_000_000;
    const { client, player } = setup(() => t);
    const a = await player('a@test.dev');
    await a.c.announce('room-1', a.k.publicKey, 'd=p;l=0');
    const note = async () => (await client().adminOnline(ADMIN)).players.find((p) => p.peer === a.k.publicKey)?.info;
    await a.c.poll('room-1', a.k.publicKey, 0, 0, { info: 'd=p;l=1' });
    expect(await note()).toBe('d=p;l=0'); // presence still fresh: nothing written, as in the PHP hub
    t += 31_000;
    await a.c.poll('room-1', a.k.publicKey, 0, 0, { info: 'd=p;l=1' });
    expect(await note()).toBe('d=p;l=1');
    t += 61_000;
    expect(await note()).toBeUndefined();
    expect((await client().adminOnline(ADMIN)).total).toBe(0);
  });
});
