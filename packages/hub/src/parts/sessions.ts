// Mesh2Play — developed by Serot.Dev — MIT License
/** Sessions and edge tickets: who a request comes from. */
import { toBase64Url } from '@mesh2play/core';
import { fail } from '../errors';
import type { HubStatus } from '../options';
import { safeEqual } from '../payments';
import { textOf } from '../text';
import type { Hub } from './hub';
import type { PrivacyHelpers } from './privacy';
import type { Account, State } from './state';
import type { StatusHelpers } from './status';

export type SessionsHelpers = ReturnType<typeof sessionsHelpers>;
export function sessionsHelpers({
  o, now, hmac, isBanned, accounts, guestTtl, erase, gate, revocations, status, wakeSome, mayEnter,
}: State & StatusHelpers & PrivacyHelpers) {
  const ttl = o.sessionTtl ?? 7 * 24 * 3600;
  let revokedFetchedAt = -Infinity;
  /** The anchor hub's clock at the last answer that arrived: the next pull starts there (a minute early). */
  let revokedSince = 0;

  async function issue(a: Account) {
    const payload = toBase64Url(JSON.stringify({ sub: a.id, v: a.sv, exp: Math.floor(now() / 1000) + ttl }));
    return `${payload}.${await hmac(`token|${payload}`)}`;
  }

  /** `payload.signature` from `Authorization: Bearer …`; anything else (a third part, a trailing dot) is no token, as in the PHP hub. */
  const bearer = (req: Request): [string?, string?] => {
    const parts = (req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '').split('.');
    return parts.length === 2 ? [parts[0], parts[1]] : [];
  };

  /** Whether the account may be used at all: if not, it is told which one it is (to ask why, and appeal). */
  const notBanned = (a: Account): void => {
    if (isBanned(a)) fail(403, 'banned', { account: a.id });
  };

  async function authed(req: Request): Promise<Account> {
    const [payload, sig] = bearer(req);
    if (!payload || !sig || !safeEqual(await hmac(`token|${payload}`), sig)) fail(401, 'unauthorized');
    let claims: { sub: string; v: number; exp: number };
    try {
      claims = JSON.parse(textOf(payload!));
    } catch {
      return fail(401, 'unauthorized');
    }
    const a = accounts.get(claims.sub);
    if (!a || claims.exp * 1000 < now()) fail(401, 'unauthorized');
    notBanned(a!); // (a ban ends its sessions: it is told why, not only that this one is over)
    if (a!.sv !== claims.v) fail(401, 'unauthorized');
    if (a!.guest) {
      // A guest unused for too long is gone, whatever its token says.
      if ((a!.seen ?? 0) + guestTtl < now()) {
        erase(a!);
        fail(401, 'unauthorized');
      }
      a!.seen = now();
    }
    gate(a!);
    return a!;
  }

  /** Signed in with a full account: what keeps progress on the hub is not for guests (403 `guest`). */
  async function member(req: Request): Promise<Account> {
    const a = await authed(req);
    if (a.guest) fail(403, 'guest');
    return a;
  }

  const ownsKey = (a: { keys: string[] }, k: unknown): string => {
    if (typeof k !== 'string' || !a.keys.includes(k)) fail(403, 'forbidden');
    return k as string;
  };
  /**
   * The anchor hub's clock minus this edge's clock, learnt from the anchor hub's answers. A request is signed
   * with the anchor hub's time: it accepts 60 s either way, and an edge whose clock was further off
   * (a small machine without NTP) was refused every time and silently stopped hearing of bans.
   */
  let homeOffset = 0;
  /** Signs edge hub ↔ anchor hub requests with the shared secret (valid for 60 s). */
  const edgeAuth = async () => {
    const ts = now() + homeOffset;
    return `Edge ${ts}.${await hmac(`revocations|${ts}`)}`;
  };
  /** Edge hubs: refresh the revocation list from the anchor hub (fails open: tickets still expire). */
  async function pullRevocations() {
    // A clock set back (NTP, or a machine without a battery-backed clock) must not stop the polls until it catches up.
    const since = now() - revokedFetchedAt;
    if (!o.homeUrl || (since >= 0 && since < (o.revocationPollMs ?? 10_000))) return;
    revokedFetchedAt = now();
    try {
      // From the last answer that arrived, by the anchor hub's own clock: counting from the last
      // attempt lost every ban made during an outage longer than a minute.
      const homeBase = o.homeUrl.replace(/\/$/, '');
      const ask = async () => (o.fetch ?? fetch)(`${homeBase}/v1/edge/revocations?since=${Math.max(0, revokedSince - 60_000)}`, { headers: { authorization: await edgeAuth() }, signal: AbortSignal.timeout(5000) });
      let res = await ask();
      if (res.status === 401) {
        // Perhaps our clock: read the anchor hub's (public /health) and try once more.
        const h = (await (await (o.fetch ?? fetch)(`${homeBase}/v1/health`, { signal: AbortSignal.timeout(5000) })).json()) as { time?: number };
        if (typeof h.time === 'number' && Number.isFinite(h.time)) {
          const off = h.time - now();
          if (Math.abs(off) > 30_000 && Math.abs(off - homeOffset) > 30_000) console.warn(`mesh2play edge hub: this machine's clock is ${Math.round(off / 1000)} s off the anchor hub's; using the anchor hub's time (set up NTP)`);
          homeOffset = off;
          res = await ask();
        }
      }
      if (!res.ok) return;
      const { revocations: list, status: home, now: homeNow } = (await res.json()) as { revocations: { account: string; at: number }[]; status?: HubStatus; now?: number };
      for (const r of list.slice(0, 100_000)) if (typeof r.account === 'string' && Number.isFinite(r.at)) revocations.set(r.account, Math.max(r.at, revocations.get(r.account) ?? 0));
      // An edge hub follows the anchor hub's status.
      if (home && typeof home.rev === 'number' && typeof home.maintenance === 'boolean') {
        const newer = home.rev !== status.rev;
        for (const k of Object.keys(status) as (keyof HubStatus)[]) if (home[k] !== undefined) (status as unknown as Record<string, unknown>)[k] = home[k];
        if (newer) wakeSome();
      }
      if (typeof homeNow === 'number' && Number.isFinite(homeNow)) revokedSince = homeNow;
    } catch {
      /* home unreachable: keep the last list */
    }
  }

  /** Signalling accepts a session token (anchor hub) or an edge ticket (any hub sharing the secret). */
  async function signalAuth(req: Request): Promise<{ id: string; keys: string[] }> {
    const [payload, sig] = bearer(req);
    if (payload && sig && safeEqual(await hmac(`edge|${payload}`), sig)) {
      let ok: { id: string; keys: string[]; roles: string[] } | undefined;
      try {
        const c = JSON.parse(textOf(payload)) as { t: string; sub: string; keys: string[]; iat?: number; exp: number; r?: string[] };
        if (c.t === 'edge' && Array.isArray(c.keys) && c.exp * 1000 >= now()) {
          await pullRevocations();
          const at = revocations.get(c.sub);
          if (at === undefined || at < (c.iat ?? 0)) ok = { id: c.sub, keys: c.keys, roles: Array.isArray(c.r) ? c.r.filter((x) => typeof x === 'string') : [] };
        }
      } catch {
        /* fall through */
      }
      if (!ok) fail(401, 'unauthorized');
      if (!mayEnter(ok!.id, ok!.roles)) fail(503, 'maintenance');
      return { id: ok!.id, keys: ok!.keys };
    }
    if (o.edgeOnly) fail(401, 'unauthorized');
    return authed(req);
  }

  return { issue, bearer, notBanned, authed, member, ownsKey, signalAuth };
}

export function sessionsRoutes({ o, now, hmac, route, authed, qInt, revocations, status }: Hub): void {
  /** Edge ticket: short-lived, stateless proof of "account X owns keys K". */
  async function issueTicket(a: Account) {
    const exp = Math.floor(now() / 1000) + (o.edgeTicketTtl ?? 900);
    const payload = toBase64Url(JSON.stringify({ t: 'edge', sub: a.id, keys: a.keys, iat: now(), exp, r: a.roles ?? [] }));
    return { ticket: `${payload}.${await hmac(`edge|${payload}`)}`, expires: exp };
  }

  route('POST', '/edge/ticket', async (req) => issueTicket(await authed(req)));
  /** Anchor hub → edge hubs: accounts whose tickets are void. Authenticated with the shared secret. */
  route('GET', '/edge/revocations', async (req, url) => {
    const m = /^Edge (\d{1,16})\.([0-9a-f]{64})$/.exec(req.headers.get('authorization') ?? '');
    if (!m || Math.abs(now() - Number(m[1])) > 60_000 || !safeEqual(await hmac(`revocations|${m[1]}`), m[2]!)) fail(401, 'unauthorized');
    const since = Math.max(0, qInt(url, 'since', 0));
    // Older revocations only cover expired tickets; 5 minutes more for an edge whose clock is behind.
    const horizon = now() - (o.edgeTicketTtl ?? 900) * 1000 - 300_000;
    for (const [acc, at] of revocations) if (at < horizon) revocations.delete(acc);
    return { revocations: [...revocations].filter(([, at]) => at >= since).map(([account, at]) => ({ account, at })), now: now(), status };
  });
}
