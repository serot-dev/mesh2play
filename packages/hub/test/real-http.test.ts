// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * The conformance suite through a real Node HTTP server (toNodeHandler + sockets), not hub.fetch:
 * the path a deployed hub takes. A crash in the server glue went unnoticed by every other test.
 */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { createHub, runConformance, toNodeHandler } from '@mesh2play/hub/server';

let server: Server, edgeServer: Server, url = '', edgeUrl = '';
const hub = createHub({
  secret: 'r'.repeat(40), adminToken: 'admin-token-123', bcryptCost: 4, ratePerMinute: 1e9, worlds: [{ id: 'eu1', name: 'Europe 1' }],
  store: { products: [{ id: 'starter', name: 'Starter pack', price: { amount: 499, currency: 'eur' }, grants: { add: { gems: 500 } }, limit: 1 }], webhookSecret: 'custom-webhook-secret' },
  catalog: [{ sku: 'chair', kind: 'furniture.chair', price: { currency: 'gold', amount: 50 } }, ...Array.from({ length: 50 }, (_, i) => ({ sku: `plot-${i + 1}`, kind: 'house.plot', price: { currency: 'gold', amount: 500 }, unique: true }))],
});
beforeAll(async () => {
  server = createServer(toNodeHandler(hub.fetch));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  // An edge hub, also over real HTTP, pulling bans from the anchor hub over real HTTP.
  const edge = createHub({ secret: 'r'.repeat(40), edgeOnly: true, ratePerMinute: 1e9, homeUrl: url, revocationPollMs: 0 });
  edgeServer = createServer(toNodeHandler(edge.fetch));
  await new Promise<void>((r) => edgeServer.listen(0, '127.0.0.1', () => r()));
  edgeUrl = `http://127.0.0.1:${(edgeServer.address() as { port: number }).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await new Promise<void>((r) => edgeServer.close(() => r()));
});

describe('Node hub over real HTTP', () => {
  it('passes the conformance suite through sockets', async () => {
    const results = await runConformance({
      client: () => new HubClient({ url }), edgeClient: (token) => new HubClient({ url: edgeUrl, token }), edgeRevokes: true,
      adminToken: 'admin-token-123', worlds: ['eu1'], store: { product: 'starter', webhookSecret: 'custom-webhook-secret' },
    });
    const failed = results.filter((r) => !r.ok);
    expect(failed, JSON.stringify(failed, null, 2)).toEqual([]);
  }, 300_000);

  it('toNodeHandler keeps two Set-Cookie headers apart, and reads a body sent as text', async () => {
    const own = createServer(toNodeHandler(async (req) => {
      const h = new Headers();
      h.append('set-cookie', 'sid=1; HttpOnly');
      h.append('set-cookie', 'csrf=2; Path=/');
      return new Response(await req.text(), { headers: h });
    }));
    await new Promise<void>((r) => own.listen(0, '127.0.0.1', () => r()));
    const port = (own.address() as { port: number }).port;
    try {
      const r = await fetch(`http://127.0.0.1:${port}/x`, { method: 'POST', body: 'héllo' });
      expect(r.headers.getSetCookie()).toEqual(['sid=1; HttpOnly', 'csrf=2; Path=/']);
      expect(await r.text()).toBe('héllo');
    } finally {
      await new Promise<void>((r) => own.close(() => r()));
    }
  });
});
