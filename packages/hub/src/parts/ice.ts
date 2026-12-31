// Mesh2Play — developed by Serot.Dev — MIT License
/** STUN and TURN for the players, and the edge hubs. */
import { toBase64 } from '@mesh2play/core';
import { DEFAULT_ICE_SERVERS, type IceServer } from '../ice';
import { enc } from '../text';
import type { Hub } from './hub';

export function iceRoutes({ o, now, route, authed, edges, edgePass }: Hub): void {
  // STUN/TURN for the players (GET /v1/ice), checked once here so a typo fails at start-up.
  const IceUrl = /^(stun|stuns|turn|turns):[^\s]{1,250}$/;
  const iceList: readonly { urls: string | string[]; username?: string; credential?: string }[] = o.iceServers ?? DEFAULT_ICE_SERVERS;
  const iceStatic = iceList.map((s) => {
    const urls = Array.isArray(s.urls) ? s.urls : [s.urls];
    if (!urls.length || !urls.every((u) => IceUrl.test(u))) throw new Error('iceServers: each url must start with stun:, stuns:, turn: or turns:');
    return { urls, ...(s.username !== undefined ? { username: s.username } : {}), ...(s.credential !== undefined ? { credential: s.credential } : {}) };
  });
  if (o.turn && (!o.turn.urls.length || !o.turn.urls.every((u) => /^turns?:/.test(u) && IceUrl.test(u)) || o.turn.secret.length < 16))
    throw new Error('turn: urls must start with turn: or turns:, and the secret needs at least 16 characters');
  const turnTtl = Math.max(60, Math.min(7 * 86400, Math.floor(o.turn?.ttl ?? 43_200)));
  const turnKey = o.turn
    ? crypto.subtle.importKey('raw', enc.encode(o.turn.secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign'])
    : null;
  // TURN from a provider (`turnProvider`): asked once per account and half-life, never twice at once
  // for the same account, and left alone for 30 s after it fails.
  const turnCache = new Map<string, { servers: IceServer[]; at: number; expires: number }>();
  const turnPending = new Map<string, Promise<IceServer[] | null>>();
  let providerDownUntil = 0;
  const providerTurn = async (account: string): Promise<{ servers: IceServer[]; left: number } | null> => {
    const p = o.turnProvider;
    if (!p) return null;
    const t = now();
    const hit = turnCache.get(account);
    if (hit && t < hit.at + (p.ttl * 1000) / 2) return { servers: hit.servers, left: Math.floor((hit.expires - t) / 1000) };
    if (t < providerDownUntil) return null;
    let ask = turnPending.get(account);
    if (!ask) {
      ask = p
        .credentials(account)
        .then((servers) => {
          if (turnCache.size >= 10_000) for (const [k, v] of turnCache) if (v.expires < now()) turnCache.delete(k);
          if (turnCache.size < 10_000) turnCache.set(account, { servers, at: now(), expires: now() + p.ttl * 1000 });
          return servers;
        })
        .catch((e: unknown) => {
          providerDownUntil = now() + 30_000;
          console.warn(`mesh2play hub: TURN provider ${p.name} failed (${e instanceof Error ? e.message : String(e)}); players get STUN only for 30 s`);
          return null;
        })
        .finally(() => turnPending.delete(account));
      turnPending.set(account, ask);
    }
    const servers = await ask;
    return servers ? { servers, left: p.ttl } : null;
  };

  // The servers the game uses for direct connections, so it is configured in one place. A TURN with
  // `turn` gets coturn's time-limited credentials: user `<expiry>:<account>`, password
  // base64(HMAC-SHA1(secret, user)).
  route('GET', '/ice', async (req) => {
    const a = await authed(req);
    const iceServers: { urls: string[]; username?: string; credential?: string }[] = [...iceStatic];
    const ttls: number[] = [];
    if (o.turn && turnKey) {
      const username = `${Math.floor(now() / 1000) + turnTtl}:${a.id}`;
      const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await turnKey, enc.encode(username)));
      iceServers.push({ urls: o.turn.urls, username, credential: toBase64(mac) });
      ttls.push(turnTtl);
    }
    const provided = await providerTurn(a.id);
    if (provided) {
      iceServers.push(...provided.servers);
      ttls.push(provided.left);
    }
    // How long, in seconds, until the shortest-lived credentials expire (0: none expire).
    return { iceServers, ttl: ttls.length ? Math.min(...ttls) : 0, ...(edges.length ? { edges, pass: await edgePass(a) } : {}) };
  });
}
