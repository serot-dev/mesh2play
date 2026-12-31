// Mesh2Play — developed by Serot.Dev — MIT License
/** Accounts: signing up and in (password, Google, guest, edge hub), and device keys. */
import { verifyValue } from '@mesh2play/proof';
import { z } from 'zod';
import { verifyGoogleIdToken, type GoogleIdentity } from '../auth/google';
import { checkPasswordPolicy, hashPassword, verifyPassword } from '../auth/passwords';
import { keyProof } from '../client';
import { EDGE_HELLO_MS, edgeHello } from '../edges';
import { fail } from '../errors';
import { enc, emailKey, validEmail } from '../text';
import type { Hub } from './hub';
import type { PrivacyHelpers } from './privacy';
import type { Account, State } from './state';

export function accountsHelpers({ o, now, accounts, guestTtl, erase }: State & PrivacyHelpers) {
  // Passwords: at most 200 bytes of input (the policy then allows 72), counted in bytes as in the PHP hub.
  const Password = z.string().max(200).refine((s) => enc.encode(s).length <= 200);
  let guestsSweptAt = 0;
  /** Deletes the guests unused for `ttlDays` (at most once a minute, unless `force`). */
  function sweepGuests(force = false): void {
    if (!o.guests || (!force && now() - guestsSweptAt < 60_000)) return;
    guestsSweptAt = now();
    for (const a of [...accounts.values()]) if (a.guest && (a.seen ?? 0) + guestTtl < now()) erase(a);
  }

  return { Password, sweepGuests };
}

export function accountsRoutes({
  o, Password, route, status, body, accounts, issue, view, throttle, notBanned, gate, reqIp, now, sweepGuests, Peer, edgeKeys, hubPublic, keyOwner,
  authed, absent, presence,
}: Hub): void {
  const Creds = z.object({ email: z.string().max(254), password: Password });
  /** Policy for a new password. A NUL character is refused: bcrypt implementations disagree on it. */
  const newPasswordOk = (pw: string) => {
    if (pw.includes('\0')) fail(400, 'bad_request');
    const problem = checkPasswordPolicy(pw);
    if (problem) fail(400, problem);
  };

  route('POST', '/auth/register', async (req) => {
    if (status.maintenance) fail(503, 'maintenance');
    const { email: raw, password } = await body(req, Creds);
    const email = emailKey(raw);
    if (!validEmail(email)) fail(400, 'invalid_email');
    newPasswordOk(password);
    const taken = () => [...accounts.values()].some((a) => a.email === email);
    if (taken()) fail(409, 'email_taken');
    const hash = await hashPassword(password, o.bcryptCost ?? 12);
    // Checked again after the (slow) hash: ten sign-ups at once with one email made ten accounts.
    if (taken()) fail(409, 'email_taken');
    const a: Account = { id: crypto.randomUUID(), email, hash, googleSub: null, keys: [], banned: false, sv: 0, created: now() };
    accounts.set(a.id, a);
    return { token: await issue(a), account: view(a) };
  });

  route('POST', '/auth/login', async (req) => {
    const { email: raw, password } = await body(req, Creds);
    const email = emailKey(raw);
    const lockKey = `email:${email}`;
    if (throttle.lockedFor(lockKey)) fail(429, 'locked');
    throttle.fail(lockKey); // counted before the slow comparison, or many at once would all be let through
    const a = [...accounts.values()].find((x) => x.email === email);
    if (!(await verifyPassword(password, a?.hash, o.bcryptCost ?? 12)) || !a) fail(401, 'invalid_credentials');
    throttle.succeed(lockKey);
    notBanned(a!);
    gate(a!);
    return { token: await issue(a!), account: view(a!) };
  });

  /** Who a Google credential says it is; and the account that Google user has here, if any. */
  async function googleUser(credential: string) {
    if (!o.googleClientId) fail(400, 'google_disabled');
    const id = (await (o.verifyGoogle ?? verifyGoogleIdToken)(credential, o.googleClientId!)) ?? fail(401, 'google_invalid');
    return { ...id!, account: [...accounts.values()].find((x) => x.googleSub === id!.sub) };
  }
  /** The email an account gets from Google: a verified one, valid by the one rule of both hubs, that no account has (never merged with it). */
  const googleEmail = (id: GoogleIdentity) => {
    // (The verifier lower-cases with JavaScript's rules, which differ from PHP's.)
    const key = id.emailVerified && id.email ? emailKey(id.email) : null;
    return key && validEmail(key) && ![...accounts.values()].some((x) => x.email === key) ? key : null;
  };
  const Credential = z.object({ credential: z.string().max(4096) });

  route('POST', '/auth/google', async (req) => {
    const id = await googleUser((await body(req, Credential)).credential);
    let a = id.account;
    if (!a && status.maintenance) fail(503, 'maintenance');
    if (!a) {
      a = { id: crypto.randomUUID(), email: googleEmail(id), hash: null, googleSub: id.sub, keys: [], banned: false, sv: 0, created: now() };
      accounts.set(a.id, a);
    }
    notBanned(a);
    gate(a);
    return { token: await issue(a), account: view(a) };
  });

  /**
   * A guest account: no email or password, nothing kept on the hub until it upgrades (see
   * `HubOptions.guests`). At most `perIpPerHour` from one address, and `max` at once.
   */
  route('POST', '/auth/guest', async (req) => {
    if (!o.guests) fail(400, 'guests_disabled');
    if (status.maintenance) fail(503, 'maintenance');
    const ip = reqIp.get(req) ?? '';
    const recent = (guestsMadeBy.get(ip) ?? []).filter((at) => at > now() - 3_600_000);
    if (recent.length >= Math.max(1, o.guests!.perIpPerHour ?? 5)) fail(429, 'rate_limited');
    sweepGuests(true);
    let count = 0;
    for (const a of accounts.values()) if (a.guest) count++;
    if (count >= Math.max(1, o.guests!.max ?? 100_000)) fail(503, 'guests_full');
    guestsMadeBy.set(ip, [...recent, now()]);
    if (guestsMadeBy.size > 100_000) for (const [k, v] of guestsMadeBy) if (!v.some((at) => at > now() - 3_600_000)) guestsMadeBy.delete(k);
    const a: Account = { id: crypto.randomUUID(), email: null, hash: null, googleSub: null, keys: [], banned: false, sv: 0, created: now(), guest: true, seen: now() };
    accounts.set(a.id, a);
    return { token: await issue(a), account: view(a) };
  });

  /**
   * An edge hub of `edges` comes in by its key: an account of its own, made the first time, with
   * neither email nor password. What it signs is for this hub and this minute.
   */
  route('POST', '/auth/edge', async (req) => {
    const { key, at, sig } = await body(req, z.object({ key: Peer, at: z.number().int(), sig: z.string().max(256) }));
    if (!edgeKeys.has(key) || Math.abs(now() - at) > EDGE_HELLO_MS || !verifyValue(key, edgeHello(await hubPublic, at), sig)) fail(401, 'unauthorized');
    let a = accounts.get(keyOwner.get(key) ?? '');
    if (!a) {
      a = { id: crypto.randomUUID(), email: null, hash: null, googleSub: null, keys: [key], banned: false, sv: 0, created: now() };
      accounts.set(a.id, a);
      keyOwner.set(key, a.id);
    }
    notBanned(a);
    return { token: await issue(a), account: view(a) };
  });

  /**
   * A guest becomes a full account, with an email and a password or with Google (`credential`): the
   * same account, characters and friends. From then on what it earns is kept. Other accounts: 409
   * `not_guest`; a Google user that has an account here already: 409 `google_taken`.
   */
  route('POST', '/auth/upgrade', async (req) => {
    const a = await authed(req);
    if (!a.guest) fail(409, 'not_guest');
    const b = await body(req, z.union([Credential, Creds]));
    if ('credential' in b) {
      const id = await googleUser(b.credential);
      if (id.account) fail(409, 'google_taken');
      if (!accounts.has(a.id) || !a.guest) fail(409, 'not_guest');
      Object.assign(a, { email: googleEmail(id), googleSub: id.sub });
    } else {
      const email = emailKey(b.email);
      if (!validEmail(email)) fail(400, 'invalid_email');
      newPasswordOk(b.password);
      const taken = () => [...accounts.values()].some((x) => x.email === email);
      if (taken()) fail(409, 'email_taken');
      const hash = await hashPassword(b.password, o.bcryptCost ?? 12);
      // Checked again after the (slow) hash, as on sign-up; and the guest may have expired meanwhile.
      if (taken()) fail(409, 'email_taken');
      if (!accounts.has(a.id) || !a.guest) fail(409, 'not_guest');
      Object.assign(a, { email, hash });
    }
    delete a.guest;
    delete a.seen;
    return { token: await issue(a), account: view(a) };
  });

  /**
   * A fresh token for a session that is still valid: a game calls it now and then (the SDK does
   * when half the session has gone by), so a player who plays every week is never logged out,
   * while a session unused for `sessionTtl` still expires. `logout-all` and a password change
   * end it as before.
   */
  route('POST', '/auth/renew', async (req) => {
    const a = await authed(req);
    return { token: await issue(a), account: view(a) };
  });

  /** Ends every session of the account, on every device (tokens are stateless: the session version moves on). */
  route('POST', '/auth/logout-all', async (req) => {
    (await authed(req)).sv++;
    return { ok: true };
  });
  /** Changes the password (current one required); every other session ends. */
  route('POST', '/auth/password', async (req) => {
    const a = await authed(req);
    const { password, newPassword } = await body(req, z.object({ password: Password, newPassword: Password }));
    const lockKey = `password:${a.id}`;
    if (throttle.lockedFor(lockKey)) fail(429, 'locked');
    throttle.fail(lockKey);
    if (!a.hash || !(await verifyPassword(password, a.hash))) fail(401, 'invalid_credentials');
    throttle.succeed(lockKey);
    newPasswordOk(newPassword);
    a.hash = await hashPassword(newPassword, o.bcryptCost ?? 12);
    a.sv++;
    return { token: await issue(a), account: view(a) };
  });

  route('GET', '/me', async (req) => view(await authed(req)));
  /** Guests made per address in the last hour (times, ms). */
  const guestsMadeBy = new Map<string, number[]>();

  route('POST', '/keys', async (req) => {
    const a = await authed(req);
    const { publicKey, proof } = await body(req, z.object({ publicKey: Peer, proof: z.string().max(256) }));
    if (!verifyValue(publicKey, keyProof(a.id), proof)) fail(400, 'bad_signature');
    const owner = keyOwner.get(publicKey);
    if (owner && owner !== a.id) fail(409, 'conflict');
    if (!a.keys.includes(publicKey)) {
      // A sixth device (or the same browser after clearing its data, which makes a new key) used
      // to be refused with too_many_keys: the player could not log in any more. Now the oldest key
      // is retired; that device registers again when it comes back.
      if (a.keys.length >= 5) {
        const old = a.keys.shift()!;
        a.retired = [...(a.retired ?? []), old];
        while (a.retired.length > 100) keyOwner.delete(a.retired.shift()!);
        for (const room of [...presence.keys()]) absent(room, old);
      }
      a.retired = (a.retired ?? []).filter((k) => k !== publicKey);
      a.keys.push(publicKey);
      keyOwner.set(publicKey, a.id);
    }
    return view(a);
  });
}
