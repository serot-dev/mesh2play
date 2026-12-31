// Mesh2Play — developed by Serot.Dev — MIT License
import { canonicalJson } from '@mesh2play/core';
import { z } from 'zod';
import { ADMIN_PAGE, ADMIN_PAGE_HEADERS } from './admin-page';
import { Fail, broke, fail } from './errors';
import { MAX_BODY, clientIps } from './node-handler';
import type { HubOptions } from './options';
import { addRoutes, hubParts } from './parts/hub';
import { snapshots } from './parts/snapshots';
import type { AccountView } from './types';

/**
 * Reference hub: a single `fetch(request) → response` handler that runs on
 * Node 20+, Bun, Deno, Cloudflare Workers (in one Durable Object: examples/server/cloudflare-worker.ts)… State is kept in memory, which is
 * perfect for development, tests and small games; the PHP hub persists it in
 * MySQL/PostgreSQL/SQLite with the exact same API.
 *
 * @example
 * ```ts
 * const hub = createHub({ secret: process.env.HUB_SECRET! });
 * // Node: http.createServer(toNodeHandler(hub.fetch))   Bun: Bun.serve({ fetch: hub.fetch })
 * ```
 */
export function createHub(o: HubOptions) {
  const hub = hubParts(o);
  addRoutes(hub);
  const { authed, body, decodeParam, noClientIp, rateLimitFor, reqIp, routes, sweep, view } = hub;
  const extra = (o.extraRoutes ?? []).map((route) => {
    const names: string[] = [];
    const re = new RegExp(`^/v1${route.path.replace(/:(\w+)/g, (_, n: string) => (names.push(n), '([^/]{1,200})'))}$`);
    return { route, names, re };
  });

  async function fetchHandler(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const origin = req.headers.get('origin');
    const cors: Record<string, string> =
      origin && o.allowedOrigins?.includes(origin)
        ? { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE', 'access-control-max-age': '600', vary: 'origin' }
        : {};
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const json = (status: number, data: unknown) =>
      new Response(canonicalJson(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...cors } }); // the same headers as the PHP hub
    try {
      const ip = o.ipOf?.(req)
        // (The last address of the list is the one your proxy added: the first ones are whatever the client sent.)
        ?? (o.trustedIpHeaders?.map((h) => req.headers.get(h)).find(Boolean)?.split(',').at(-1)?.trim() || undefined)
        ?? clientIps.get(req) ?? noClientIp();
      await rateLimitFor(req, ip);
      reqIp.set(req, ip);
      sweep();
      // Bodies over 512 KiB are refused before anything else, as in the PHP hub.
      let r = req;
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
        if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) fail(413, 'too_large');
        // Read in pieces and stop at the limit: a chunked body without a length (Bun, Deno, workers)
        // is never buffered whole just to be refused.
        const reader = req.body.getReader();
        const parts: Uint8Array[] = [];
        let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > MAX_BODY) {
            reader.cancel().catch(() => {}); // never an unhandled rejection
            fail(413, 'too_large');
          }
          parts.push(value);
        }
        const buf = new Uint8Array(size);
        let at = 0;
        for (const p of parts) {
          buf.set(p, at);
          at += p.length;
        }
        r = new Request(req.url, { method: req.method, headers: req.headers, body: buf });
        reqIp.set(r, ip);
      }
      // The staff page for `GET /v1/admin/online`: static, it asks for the token and keeps it in memory only.
      if (!o.edgeOnly && url.pathname === '/admin' && (r.method === 'GET' || r.method === 'HEAD')) {
        return new Response(ADMIN_PAGE, { status: 200, headers: ADMIN_PAGE_HEADERS });
      }
      for (const [method, re, h] of routes) {
        // Edge hubs also answer /status (they follow the anchor hub's), or players connected only to
        // an edge would never hear about maintenance or a new version; and public rooms, whose
        // presence lives on the edge (an anchor hub's list would be empty).
        if (o.edgeOnly && !/^\/v1\/(health|status$|worlds$|key$|signal\/)/.test(url.pathname)) break;
        const m = url.pathname.match(re);
        // HEAD is answered as GET (load balancers and uptime monitors check /v1/health with it); the
        // server sends no body for a HEAD.
        if (m && (method === r.method || (method === 'GET' && r.method === 'HEAD'))) return json(200, await h(r, url, m.slice(1).map(decodeParam)));
      }
      if (!o.edgeOnly) for (const x of extra) {
        const m = x.route.method === r.method && url.pathname.match(x.re);
        if (!m) continue;
        const params = Object.fromEntries(x.names.map((n, i) => [n, decodeParam(m[i + 1]!)]));
        const req2 = r;
        const out = await x.route.handler({
          req: req2, url, params, fail,
          account: async () => {
            const a = await authed(req2);
            return { id: a.id, keys: [...a.keys] };
          },
          body: () => body(req2, z.unknown()),
        });
        return json(200, out ?? null);
      }
      return json(404, { error: 'not_found' });
    } catch (e) {
      if (e instanceof Fail) return json(e.status, { ...e.more, error: e.code });
      if (e instanceof z.ZodError) return json(400, { error: 'bad_request' });
      broke(`${req.method} ${url.pathname}`, e);
      return json(500, { error: 'internal' });
    }
  }

  const { load, snapshot, archive } = snapshots(hub);
  if (o.restore) load(o.restore);

  return {
    fetch: fetchHandler,
    /**
     * Serialises the hub's state (accounts, holdings, receipts, ledger…) to a
     * string for `createHub({ restore })`. Write it atomically (temp file +
     * rename). It contains password hashes and personal data: store it like a database.
     */
    snapshot,
    /**
     * Moves final receipts older than `before` (ms) out of memory and returns
     * them as NDJSON with a SHA-256 Merkle root, for cold storage. Their ids
     * stay, so they can never be credited again; holdings are unaffected
     * (they are already applied). `GET /v1/ledger` then reports `archivedBefore`.
     */
    archive,
    /**
     * For your own endpoints next to the hub's: returns the logged-in account
     * of a request, or null. Compose with `fetch` (custom routes first).
     *
     * @example
     * ```ts
     * const hub = createHub({ secret });
     * export default { fetch: async (req: Request) => new URL(req.url).pathname === '/game/daily'
     *   ? Response.json(await daily((await hub.authenticate(req))!)) : hub.fetch(req) };
     * ```
     */
    authenticate: async (req: Request): Promise<AccountView | null> => {
      try {
        return view(await authed(req));
      } catch {
        return null;
      }
    },
  };
}
