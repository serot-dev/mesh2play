// Mesh2Play — developed by Serot.Dev — MIT License
/** Requests: the table of routes, their parameters, and the JSON body with its limits. */
import { z } from 'zod';
import { fail } from '../errors';
import { enc, nesting, LONE_SURROGATE } from '../text';

export type Handler = (req: Request, url: URL, params: string[]) => Promise<unknown>;

export function requestsHelpers() {
  const Peer = z.string().regex(/^[0-9a-f]{64}$/);
  const Room = z.string().min(1).max(64).regex(/^[\w.:-]+$/);
  const routes: [string, RegExp, Handler][] = [];
  // Path parameters: the same patterns as the PHP hub (matched before decoding).
  const PARAM: Record<string, string> = { id: '[\\w-]{1,36}', uid: '[^/]{1,200}', hash: '[0-9a-f]{64}', board: '[^/]{1,64}', space: '[\\w.:-]{1,64}', key: '[\\w.:-]{1,128}' };
  const route = (method: string, path: string, h: Handler) => {
    const re = path.replace(/:(\w+)/g, (_, n: string) => {
      if (!PARAM[n]) throw new Error(`route ${path}: unknown parameter :${n}`); // a typo would match nothing
      return `(${PARAM[n]})`;
    });
    routes.push([method, new RegExp(`^/v1${re}$`), h]);
  };
  /** Integer query parameter, same rule as the PHP hub: missing → `def`, not an integer → 400. */
  const qInt = (url: URL, name: string, def: number): number => {
    const v = url.searchParams.get(name);
    if (v === null) return def;
    return /^-?\d{1,15}$/.test(v) ? Number(v) : fail(400, 'bad_request');
  };
  /** String query parameter, same rule as the PHP hub: longer than `max` bytes → 400. */
  const qStr = (url: URL, name: string, max: number): string | undefined => {
    const v = url.searchParams.get(name);
    return v === null ? undefined : enc.encode(v).length <= max ? v : fail(400, 'bad_request');
  };
  /** Percent-decodes a path parameter like PHP's rawurldecode, refusing invalid UTF-8. */
  const decodeParam = (v: string) => {
    try {
      return decodeURIComponent(v);
    } catch {
      return fail(400, 'bad_request');
    }
  };
  const strictUtf8 = new TextDecoder('utf-8', { fatal: true });
  const body = async <T>(req: Request, schema: z.ZodType<T>, max = 64 * 1024): Promise<T> => {
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > max) fail(413, 'too_large'); // bytes, like the PHP hub
    // Invalid UTF-8 is refused (as PHP's json_decode does), not silently turned into U+FFFD; a
    // leading byte-order mark is skipped in both hubs.
    let text: string;
    try {
      text = strictUtf8.decode(bytes);
    } catch {
      return fail(400, 'bad_request');
    }
    // Same rules as the PHP hub: at most 31 nested arrays/objects, no
    // `__proto__` keys (they would be dropped or change prototypes in JavaScript)
    // and no keys starting with NUL.
    if (nesting(text) > 31) fail(400, 'bad_request');
    let json: unknown;
    try {
      json = JSON.parse(text || '{}', (k, v: unknown) => {
        if (k === '__proto__' || k.charCodeAt(0) === 0) throw new Error('key'); // PHP cannot hold keys starting with NUL either
        if (LONE_SURROGATE.test(k) || (typeof v === 'string' && LONE_SURROGATE.test(v))) throw new Error('utf16'); // half a character: PHP refuses it too
        return v;
      });
    } catch {
      return fail(400, 'bad_request');
    }
    const r = schema.safeParse(json);
    if (!r.success) fail(400, 'bad_request');
    return r.data!;
  };

  return { Peer, Room, routes, route, qInt, qStr, decodeParam, body };
}
