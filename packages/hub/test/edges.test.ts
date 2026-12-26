// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Odd requests the two hubs must read the same way: tokens, query strings, body bytes. Runs on
 * the Node hub, and also on the PHP hub when M2P_PHP_HUB is set (the fuzzers in examples/fuzz
 * found these).
 *   M2P_PHP_HUB=http://127.0.0.1:8789 npx vitest run packages/hub/test/edges.test.ts
 */
import { describe, expect, it } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';

type F = (i: string, init?: RequestInit) => Promise<Response>;
const node = createHub({ secret: 'd'.repeat(40), adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 1e9 });
const sides: [string, string, F][] = [['node', 'http://node', (i, init) => node.fetch(new Request(i, init))]];
if (process.env.M2P_PHP_HUB) sides.push(['php', process.env.M2P_PHP_HUB, (i, init) => fetch(i, init)]);

describe.each(sides)('%s hub: odd requests', (_name, url, f) => {
  const session = (async () => {
    const r = await new HubClient({ url, fetch: f as typeof fetch }).register(`e${Date.now()}${Math.random().toString(36).slice(2)}@x.io`, 'password-123');
    return r.token;
  })();
  const req = async (method: string, path: string, body?: BodyInit, token?: string) =>
    (await f(`${url}/v1${path}`, { method, body, headers: { authorization: `Bearer ${token ?? (await session)}`, 'content-type': 'application/json' } })).status;

  it('a token is exactly payload.signature', async () => {
    const t = await session;
    expect(await req('GET', '/me', undefined, t)).toBe(200);
    expect(await req('GET', '/me', undefined, `${t}.`)).toBe(401);
    expect(await req('GET', '/me', undefined, `${t}.x`)).toBe(401);
  });

  it('query names are literal and the first of a repeated name wins', async () => {
    expect(await req('GET', '/messages?after[]=1')).toBe(200); // `after[]` is another name: ignored
    expect(await req('GET', '/messages?after=0&after=abc')).toBe(200);
    expect(await req('GET', '/messages?after=abc&after=0')).toBe(400);
    expect(await req('GET', '/messages?channels=nope&channels=global')).toBe(400);
  });

  it('bodies: a byte-order mark is skipped; invalid UTF-8 and half characters are refused', async () => {
    expect(await req('POST', '/match', '﻿{"queue":"q","size":2}')).toBe(200);
    expect(await req('DELETE', '/match')).toBe(200);
    expect(await req('POST', '/match', new Uint8Array([0x7b, 0x22, 0x71, 0x75, 0x65, 0x75, 0x65, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d]))).toBe(400);
    expect(await req('POST', '/match', '{"queue":"\\ud800","size":2}')).toBe(400);
    expect(await req('POST', '/match', '{"queue":"\\ud83d\\ude00","size":2}')).not.toBe(500);
  });

  it('text is compared byte by byte (MariaDB used to call José and Jose the same name)', async () => {
    const t = Date.now().toString(36);
    const reg = async () => new HubClient({ url, fetch: f as typeof fetch }).register(`n${t}${Math.random().toString(36).slice(2)}@x.io`, 'password-123');
    const post = async (path: string, name: string) => (await f(`${url}/v1${path}`, { method: 'POST', body: JSON.stringify({ name }), headers: { authorization: `Bearer ${(await reg()).token}`, 'content-type': 'application/json' } })).status;
    const n = String(Date.now()).slice(-9); // digits: Greek names cannot have Latin letters in them
    for (const [x, y] of [[`José${t}`, `Jose${t}`], [`Σσ${n}`, `σς${n}`]]) {
      expect(await post('/guilds', x!)).toBe(200);
      expect(await post('/guilds', y!)).toBe(200);
      expect(await post('/characters', x!)).toBe(200);
      expect(await post('/characters', y!)).toBe(200);
    }
    expect(await post('/characters', `ab${t}`)).toBe(200);
    expect(await post('/characters', `AB${t}`)).toBe(409); // but A–Z case still counts as the same name
  });

  it('emails: only A–Z are lowered (the Kelvin sign is not a k)', async () => {
    const r = await f(`${url}/v1/auth/register`, { method: 'POST', body: JSON.stringify({ email: `\u212Aate${Date.now()}@x.io`, password: 'password-123' }), headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(400);
  });
});

