// Mesh2Play — developed by Serot.Dev — MIT License
/** Sessions: who a request comes from. */
import { toBase64Url } from '@mesh2play/core';
import { fail } from '../errors';
import { safeEqual } from '../payments';
import { textOf } from '../text';
import type { PrivacyHelpers } from './privacy';
import type { Account, State } from './state';
import type { StatusHelpers } from './status';

export type SessionsHelpers = ReturnType<typeof sessionsHelpers>;
export function sessionsHelpers({
  o, now, hmac, isBanned, accounts, guestTtl, erase, gate,
}: State & StatusHelpers & PrivacyHelpers) {
  const ttl = o.sessionTtl ?? 7 * 24 * 3600;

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
  return { issue, bearer, notBanned, authed, member, ownsKey };
}
