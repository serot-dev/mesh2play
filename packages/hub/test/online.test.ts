// Mesh2Play — developed by Serot.Dev — MIT License
import { generateKeyPair, publicKeyOf } from '@mesh2play/proof';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { ADMIN_PAGE } from '../src/admin-page';

const ADMIN = 'admin-token-123', EDGE = 'e5'.repeat(32), edges = [{ url: 'wss://edge.test', key: publicKeyOf(EDGE) }];
function setup(now = () => Date.now()) {
  const hub = createHub({ secret: 's'.repeat(40), adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6, now, edges });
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

  it('serves the staff page at /admin, never cached or framed', async () => {
    const { hub } = setup();
    const r = await hub.fetch(new Request('http://hub.test/admin'));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('content-security-policy')).toContain("connect-src 'self'");
    expect(r.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
    expect(await r.text()).toBe(ADMIN_PAGE);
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

  it('an edge hub started again is one; two that run at once with its key are two', async () => {
    let t = 1_000_000;
    const { client } = setup(() => t), c = client(), T = ADMIN;
    const how = async () => (await client().adminEdges(T)).edges[0]!;
    expect(await how()).toEqual({ ...edges[0], up: false, seen: null, since: null, players: 0, rooms: 0, copies: 0 });
    await c.signInAsEdge(EDGE, edges[0]!.key, t);
    await c.announce('m:app', edges[0]!.key);
    expect(await how()).toMatchObject({ up: true, seen: t, since: null, copies: 0 }); // nobody plays through it yet
    const ask = (run: string) => c.edgeRelay({ run: run.repeat(32), after: 0 });
    await ask('a');
    t += 5000;
    await ask('b');
    expect(await how()).toMatchObject({ since: t, copies: 1 });
    t += 5000;
    await ask('a');
    expect(await how()).toMatchObject({ since: t - 5000, copies: 2 });
    t += 85_000;
    await ask('b');
    t += 10_000;
    expect(await how()).toMatchObject({ up: false, seen: t - 10_000, copies: 1 }); // the other stopped, and it is in no room any more
  });
});
