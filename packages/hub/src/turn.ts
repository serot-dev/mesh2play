// Mesh2Play — developed by Serot.Dev — MIT License
// TURN servers whose credentials come from a provider's API: the hub asks for short-lived ones per
// player and hands them out in GET /v1/ice, so the provider's key never leaves the hub and a password
// copied out of a page stops working once it expires.

/** One STUN or TURN server, as `RTCPeerConnection` takes it. */
export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

/**
 * Where a hub gets TURN credentials. `credentials` returns TURN servers with a username and password
 * for one account, valid about `ttl` seconds. The hub caches them per account (a player asking again
 * gets the same ones until half their life is gone), so the provider is asked about once per player
 * and session, not on every request. Write one for any service with an API; `cloudflareTurn` is ready.
 */
export interface TurnProvider {
  /** A short name, for the hub's log when the provider fails. */
  readonly name: string;
  /** How long the credentials last, in seconds. */
  readonly ttl: number;
  credentials(account: string): Promise<IceServer[]>;
}

/** Options of `cloudflareTurn`. */
export interface CloudflareTurnOptions {
  /** The TURN key's id (Cloudflare dashboard → Realtime → TURN Server). */
  keyId: string;
  /** The TURN key's API token. Keep it on the hub only. */
  apiToken: string;
  /** How long each player's credentials last, in seconds (default 14,400: 4 h; 600 to 172,800). */
  ttl?: number;
  /** The API's address (default `https://rtc.live.cloudflare.com`); for tests. */
  endpoint?: string;
  /** For tests and other runtimes. */
  fetch?: typeof fetch;
  /** Gives up after this long (default 5,000 ms): the player still gets STUN. */
  timeoutMs?: number;
}

const ICE_URL = /^(stun|stuns|turn|turns):[^\s]{1,250}$/;

/**
 * TURN servers only, checked: what a provider answers is outside data. Entries without credentials,
 * with a url that is not a TURN url, or too many, are dropped; STUN the hub already hands out.
 */
export function turnOnly(list: unknown): IceServer[] {
  if (!Array.isArray(list)) return [];
  const out: IceServer[] = [];
  for (const s of list.slice(0, 8)) {
    if (!s || typeof s !== 'object') continue;
    const e = s as { urls?: unknown; username?: unknown; credential?: unknown };
    const urls = (Array.isArray(e.urls) ? e.urls : [e.urls]).filter(
      (u): u is string => typeof u === 'string' && ICE_URL.test(u) && /^turns?:/.test(u),
    );
    if (!urls.length || typeof e.username !== 'string' || typeof e.credential !== 'string') continue;
    if (e.username.length > 512 || e.credential.length > 512) continue;
    out.push({ urls: urls.slice(0, 8), username: e.username, credential: e.credential });
  }
  return out;
}

/**
 * Cloudflare Realtime TURN: each player gets its own credentials from Cloudflare's API (1,000 GB a
 * month free at the time of writing). Ports 80 and 443 (`turns:`) are included, so players behind
 * firewalls that only let the web through can still connect.
 */
export function cloudflareTurn(o: CloudflareTurnOptions): TurnProvider {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(o.keyId)) throw new Error('cloudflareTurn: keyId looks wrong');
  if (o.apiToken.length < 16) throw new Error('cloudflareTurn: apiToken looks wrong');
  const ttl = Math.max(600, Math.min(172_800, Math.floor(o.ttl ?? 14_400)));
  const base = (o.endpoint ?? 'https://rtc.live.cloudflare.com').replace(/\/+$/, '');
  return {
    name: 'cloudflare',
    ttl,
    async credentials() {
      const r = await (o.fetch ?? fetch)(`${base}/v1/turn/keys/${o.keyId}/credentials/generate-ice-servers`, {
        method: 'POST',
        headers: { authorization: `Bearer ${o.apiToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl }),
        signal: AbortSignal.timeout(o.timeoutMs ?? 5000),
      });
      if (r.status !== 201 && r.status !== 200) throw new Error(`cloudflare TURN answered ${r.status}`);
      const body = (await r.json()) as { iceServers?: unknown };
      const servers = turnOnly(Array.isArray(body.iceServers) ? body.iceServers : [body.iceServers]);
      if (!servers.length) throw new Error('cloudflare TURN answered no TURN server');
      return servers;
    },
  };
}
