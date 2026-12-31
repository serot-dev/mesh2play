// Mesh2Play — developed by Serot.Dev — MIT License
/** Staff: roles and permissions, bans, mutes, kicks, and what they did. */
import { canonicalJson } from '@mesh2play/core';
import { z } from 'zod';
import { fail } from '../errors';
import { verdictView } from '../justice';
import { DEFAULT_STAFF_ROLES } from '../options';
import { safeEqual } from '../payments';
import { emailKey } from '../text';
import type { AdminAccountRow } from '../types';
import type { Hub } from './hub';
import type { SessionsHelpers } from './sessions';
import type { Account, State } from './state';

/** A role name: lower-case letters, digits, `_` and `-`, up to 24 (same rule in PHP). */
export const ROLE = /^[a-z][a-z0-9_-]{0,23}$/;

export type StaffHelpers = ReturnType<typeof staffHelpers>;
export function staffHelpers({ o, authed, accounts, staffLog, now, seats }: State & SessionsHelpers) {
  const staffRoles = o.staffRoles ?? DEFAULT_STAFF_ROLES;
  const permsOf = (roles: readonly string[] = []) => new Set(roles.flatMap((r) => (Object.hasOwn(staffRoles, r) ? staffRoles[r]! : [])));
  /** The admin token, or a staff session with `perm`. Returns who acts ('token' or an account id) and whether it may do everything. */
  const staff = async (req: Request, ...any: string[]): Promise<{ actor: string; all: boolean; may: ReadonlySet<string> }> => {
    if (req.headers.has('x-admin-token')) {
      if (!o.adminToken || !safeEqual(req.headers.get('x-admin-token') ?? '', o.adminToken)) fail(403, 'forbidden');
      return { actor: 'token', all: true, may: new Set(['*']) };
    }
    if (!req.headers.has('authorization')) fail(403, 'forbidden');
    const a = await authed(req);
    const p = permsOf(a.roles);
    if (!p.has('*') && !any.some((x) => p.has(x))) fail(403, 'forbidden');
    return { actor: a.id, all: p.has('*'), may: p };
  };
  /** Only a full admin acts on another member of staff (a moderator cannot ban an admin). */
  const target = (who: { all: boolean }, id: string): Account => {
    const a = accounts.get(id) ?? fail(404, 'not_found');
    if (!who.all && permsOf(a!.roles).size > 0) fail(403, 'forbidden');
    return a!;
  };
  const log = (who: { actor: string }, action: string, targetId: string, detail: unknown = '') => {
    staffLog.push({ at: now(), actor: who.actor, action, target: targetId, detail: (typeof detail === 'string' ? detail : canonicalJson(detail)).slice(0, 512) });
    if (staffLog.length > 1000) staffLog.splice(0, staffLog.length - 1000);
  };
  /** Ends the account's sessions (and its edge pass) and frees its seats (it can sign in again unless banned). */
  const kick = (a: Account) => {
    a.sv++;
    seats.delete(a.id);
  };

  return { staffRoles, permsOf, staff, target, log, kick };
}

export function staffRoutes({
  route, staff, body, target, now, setBan, view, log, kick, permsOf, accounts, authed, keyOwner, isBanned, economy, justice, flags, staffLog, qInt,
  presence, peerInfo, staffRoles, characters,
}: Hub): void {
  route('POST', '/admin/ban', async (req) => {
    const who = await staff(req, 'ban');
    const { accountId, banned, until } = await body(req, z.object({ accountId: z.string().max(36), banned: z.boolean(), until: z.number().int().min(0).optional() }));
    const a = target(who, accountId);
    if (banned && until !== undefined && until <= now()) fail(400, 'bad_request');
    setBan(who, a, banned, until);
    return view(a);
  });

  route('POST', '/admin/mute', async (req) => {
    const who = await staff(req, 'mute');
    const { accountId, until } = await body(req, z.object({ accountId: z.string().max(36), until: z.number().int().min(0) }));
    const a = target(who, accountId);
    if (until > now()) a.mutedUntil = until;
    else delete a.mutedUntil;
    log(who, until > now() ? 'mute' : 'unmute', a.id, String(until));
    return { id: a.id, mutedUntil: a.mutedUntil ?? 0 };
  });

  route('POST', '/admin/kick', async (req) => {
    const who = await staff(req, 'kick');
    const { accountId } = await body(req, z.object({ accountId: z.string().max(36) }));
    kick(target(who, accountId));
    log(who, 'kick', accountId);
    return { ok: true };
  });

  route('POST', '/admin/roles', async (req) => {
    const who = await staff(req, 'roles');
    const { accountId, roles } = await body(req, z.object({ accountId: z.string().max(36), roles: z.array(z.string().regex(ROLE)).max(8) }));
    const a = target(who, accountId); // only a full admin changes another member of staff
    if (!who.all) {
      // Nobody hands out more than they have: every permission of the new roles must be the caller's own.
      const mine = permsOf(accounts.get(who.actor)?.roles);
      if ([...permsOf(roles)].some((p) => !mine.has(p))) fail(403, 'forbidden');
    }
    a!.roles = [...new Set(roles)].sort();
    if (!a!.roles.length) delete a!.roles;
    kick(a!); // the new roles count from the next sign-in
    log(who, 'roles', a!.id, roles.join(','));
    return view(a!);
  });

  /** The roles this hub knows, and what each may do. */
  route('GET', '/admin/roles', async (req) => {
    await staff(req, 'roles');
    return { roles: staffRoles };
  });

  /** Who asks, and what it may do (`*`: everything): what the staff page shows. */
  route('GET', '/admin/me', async (req) => {
    if (req.headers.has('x-admin-token')) return { actor: (await staff(req)).actor, may: ['*'] };
    if (!req.headers.has('authorization')) fail(403, 'forbidden');
    const a = await authed(req), may = [...permsOf(a.roles)].sort();
    if (!may.length) fail(403, 'forbidden');
    return { actor: a.id, may };
  });

  /** An account, by its id, one of its keys or its email: what the staff needs to help or judge it. */
  route('GET', '/admin/account', async (req, url) => {
    const { may } = await staff(req, 'flags', 'judge', 'ban', 'mute', 'kick', 'grant', 'undo', 'roles', 'accounts'), q = (url.searchParams.get('q') ?? '').trim();
    if (!q || q.length > 254) fail(400, 'bad_request');
    const id = q.includes('@') ? [...accounts.values()].find((x) => x.email === q.toLowerCase())?.id : keyOwner.get(q) ?? q;
    const a = accounts.get(id ?? '') ?? fail(404, 'not_found');
    const judge = may.has('*') || may.has('judge');
    return {
      account: view(a!), bannedUntil: isBanned(a!) ? a!.bannedUntil ?? 0 : null, mutedUntil: (a!.mutedUntil ?? 0) > now() ? a!.mutedUntil! : null,
      balances: economy.assets(a!.id, { limit: 1 }).balances, items: economy.itemsOf(a!.id),
      ...(judge ? { reports: justice.about(a!.id), verdicts: justice.list({ account: a!.id }).map(verdictView) } : {}),
    };
  });

  /**
   * The accounts, the newest first, a page at a time (`after` = the `next` of the page before):
   * those whose email, id or character's name starts with `q`, or with that device key; and of
   * them (`is`) those with a role, banned or muted.
   */
  route('GET', '/admin/accounts', async (req, url) => {
    const raw = url.searchParams.get('q') ?? '', is = url.searchParams.get('is') ?? '', after = url.searchParams.get('after') ?? '';
    await staff(req, 'accounts', ...(is === 'roles' ? ['roles'] : []));
    const limit = Math.min(100, Math.max(1, qInt(url, 'limit', 50))), from = /^(\d{1,15})\.([\w-]{1,36})$/.exec(after);
    // (U+FFFD: what was not UTF-8.)
    if ([...raw].length > 254 || /[\0\ufffd]/.test(raw) || !['', 'roles', 'banned', 'muted'].includes(is) || (after && !from)) fail(400, 'bad_request');
    const q = emailKey(raw), name = q.toLowerCase(), t = now(), made = (a: Account) => a.created ?? 0;
    const found = (a: Account) => !q || a.email?.startsWith(q) || a.id.startsWith(q) || keyOwner.get(q) === a.id || characters.get(a.id)?.some((c) => c.name.toLowerCase().startsWith(name));
    const wanted = (a: Account) => (is === 'roles' ? !!a.roles?.length : is === 'banned' ? isBanned(a) : is === 'muted' ? (a.mutedUntil ?? 0) > t : true);
    const all = [...accounts.values()]
      .filter((a) => (!from || made(a) < Number(from[1]) || (made(a) === Number(from[1]) && a.id < from[2]!)) && wanted(a) && found(a))
      .sort((x, y) => made(y) - made(x) || (x.id < y.id ? 1 : -1));
    const page = all.slice(0, limit), last = page.at(-1);
    return {
      accounts: page.map((a): AdminAccountRow => ({
        id: a.id, email: a.email, created: made(a), guest: a.guest === true, roles: [...(a.roles ?? [])].sort(), characters: (characters.get(a.id) ?? []).map((c) => c.name),
        bannedUntil: isBanned(a) ? a.bannedUntil ?? 0 : null, mutedUntil: (a.mutedUntil ?? 0) > t ? a.mutedUntil! : null,
      })),
      next: all.length > limit ? `${made(last!)}.${last!.id}` : null,
    };
  });

  /** What the hub noticed by itself, newest first. */
  route('GET', '/admin/flags', async (req) => {
    await staff(req, 'flags');
    return { flags: flags.slice(-500).reverse() };
  });
  /** What staff did, newest first. */
  route('GET', '/admin/log', async (req) => {
    await staff(req, 'flags');
    return { log: staffLog.slice(-500).reverse() };
  });
  /**
   * Who is online on this hub: every player present in a room, by room and key, a page at a time
   * (`after` = the `next` of the previous page). The work is done only when staff ask.
   */
  route('GET', '/admin/online', async (req, url) => {
    await staff(req, 'flags');
    const limit = Math.min(1000, Math.max(1, qInt(url, 'limit', 500)));
    const after = url.searchParams.get('after') ?? '';
    if (after.length > 129) fail(400, 'bad_request');
    const t = now();
    const all: [string, string][] = [];
    for (const [room, m] of presence) for (const [peer, exp] of m) if (exp >= t) all.push([room, peer]);
    const key = ([room, peer]: [string, string]) => `${room}/${peer}`; // '/' is in no room name
    const cmp = (x: [string, string], y: [string, string]) => (x[0] !== y[0] ? (x[0] < y[0] ? -1 : 1) : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0);
    const cut = after.lastIndexOf('/');
    const from: [string, string] = cut < 0 ? ['', ''] : [after.slice(0, cut), after.slice(cut + 1)];
    const rest = all.filter((x) => cmp(x, from) > 0).sort(cmp);
    const page = rest.slice(0, limit);
    return {
      total: all.length,
      players: page.map(([room, peer]) => {
        const account = keyOwner.get(peer) ?? null;
        return { room, peer, account, guest: account ? accounts.get(account)?.guest === true : false, info: peerInfo.get(`${room}|${peer}`) ?? '' };
      }),
      next: rest.length > limit ? key(page.at(-1)!) : null,
    };
  });
}
