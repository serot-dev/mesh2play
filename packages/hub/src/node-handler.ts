// Mesh2Play — developed by Serot.Dev — MIT License
/** The hub behind Node's `http.createServer`, and the client's address in any runtime. */
import { broke } from './errors';

/** Largest request body either hub reads (signed webhooks); JSON routes allow 64 KiB, saves and purchases 80 KiB. */
export const MAX_BODY = 512 * 1024;

/** Client addresses given by the runtime, out of reach of request headers (which anyone can set). */
export const clientIps = new WeakMap<Request, string>();
/**
 * Tells the hub the client's address for this request, as the runtime knows it: Bun
 * (`server.requestIP(req)?.address`), Deno (`info.remoteAddr.hostname`). `toNodeHandler` does it
 * for you. Without an address (or `ipOf` / `trustedIpHeaders`), every client shares one
 * rate-limit bucket.
 */
export function withClientIp(req: Request, ip: string | null | undefined): Request {
  if (ip) clientIps.set(req, ip);
  return req;
}

/**
 * What `toNodeHandler` reads of Node's `IncomingMessage`, typed by shape so that a browser game
 * importing `@mesh2play/hub` (for `HubClient`) type-checks without `@types/node`.
 */
export interface NodeRequestLike extends AsyncIterable<Uint8Array | string> {
  url?: string;
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string };
  destroy(): void;
}

/** What `toNodeHandler` uses of Node's `ServerResponse` (see `NodeRequestLike`). */
export interface NodeResponseLike {
  readonly headersSent: boolean;
  readonly writableEnded: boolean;
  writeHead(status: number, headers: Record<string, string | string[]>): unknown;
  end(body?: string | Uint8Array): unknown;
  destroy(): void;
}

/** Adapts a fetch-style handler (`hub.fetch`) to Node's `http.createServer`. */
export function toNodeHandler(handler: (req: Request) => Promise<Response>) {
  const send = (res: NodeResponseLike, status: number, error: string) => {
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(`{"error":"${error}"}`);
  };
  return async (req: NodeRequestLike, res: NodeResponseLike): Promise<void> => {
    // Nothing a client sends may throw out of here: an unhandled rejection stops the whole Node
    // process. A Host header with a space ("a b"), a TRACE request or a body cut off half-way
    // each brought the hub down for every player.
    try {
      const chunks: Uint8Array[] = [];
      let size = 0;
      for await (const part of req) {
        const c = typeof part === 'string' ? new TextEncoder().encode(part) : part;
        size += c.length;
        if (size > MAX_BODY) {
          send(res, 413, 'too_large');
          req.destroy();
          return;
        }
        chunks.push(c);
      }
      let request: Request;
      try {
        // The path only: the Host header plays no part in routing, and a malformed one made the URL throw.
        const url = new URL(req.url ?? '/', 'http://localhost');
        request = new Request(`http://localhost${url.pathname}${url.search}`, {
          method: req.method,
          headers: req.headers as Record<string, string>,
          body: ['GET', 'HEAD'].includes(req.method ?? '') ? undefined : concatBytes(chunks),
        });
      } catch {
        return send(res, 400, 'bad_request'); // a method fetch refuses (TRACE, CONNECT), an unparsable path
      }
      let r: Response;
      try {
        r = await handler(withClientIp(request, req.socket.remoteAddress ?? 'unknown')); // the socket address, out of reach of the client's headers
      } catch (e) {
        broke(`${request.method} ${new URL(request.url).pathname}`, e);
        return send(res, 500, 'internal');
      }
      // Each Set-Cookie on its own line: Object.fromEntries joined two cookies into one broken header.
      const headers: Record<string, string | string[]> = Object.fromEntries(r.headers);
      const cookies = r.headers.getSetCookie?.() ?? [];
      if (cookies.length) headers['set-cookie'] = cookies;
      res.writeHead(r.status, headers);
      res.end(new Uint8Array(await r.arrayBuffer()));
    } catch {
      // The client went away mid-request, or the response could not be written: nothing to answer.
      if (!res.writableEnded) {
        try {
          send(res, 500, 'internal');
        } catch {
          res.destroy();
        }
      }
    }
  };
}

function concatBytes(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
