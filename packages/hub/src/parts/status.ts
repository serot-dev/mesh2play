// Mesh2Play — developed by Serot.Dev — MIT License
/** The hub's status: maintenance, the newest client version, and who gets in meanwhile. */
import { z } from 'zod';
import { fail } from '../errors';
import { DEFAULT_STAFF_ROLES } from '../options';
import { cleanText } from '../text';
import type { Hub } from './hub';
import { ROLE } from './staff';
import type { State } from './state';

export type StatusHelpers = ReturnType<typeof statusHelpers>;
export function statusHelpers({ o, status, edgeKeys }: State) {
  /** Full admins (`*`) always get in: nobody can lock the admins out with maintenance. */
  const fullAdmin = (roles: readonly string[] = []) => roles.some((r) => Object.hasOwn(o.staffRoles ?? DEFAULT_STAFF_ROLES, r) && (o.staffRoles ?? DEFAULT_STAFF_ROLES)[r]!.includes('*'));
  /** During maintenance only allowed accounts and roles get in (503 `maintenance` for the rest). */
  const mayEnter = (id: string, roles: readonly string[] = []) =>
    !status.maintenance || status.allowAccounts.includes(id) || roles.some((r) => status.allowRoles.includes(r)) || fullAdmin(roles);
  // (Edge hubs go on: their players' games do, and wait there for it to end.)
  const gate = (a: { id: string; roles?: string[]; keys: string[] }) => {
    if (!mayEnter(a.id, a.roles) && !a.keys.some((k) => edgeKeys.has(k))) fail(503, 'maintenance');
  };

  return { mayEnter, gate };
}

export function statusRoutes({ o, status, route, now, body, staff, log, wakeSome }: Hub): void {
  const publicStatus = () => ({ rev: status.rev, maintenance: status.maintenance, message: status.maintenance ? status.message : '', clientVersion: status.clientVersion, published: status.published, bans: status.bans });

  route('GET', '/health', async () => ({ ok: true, version: 'v1', time: now(), st: status.rev }));
  /** Public: maintenance and its message, the newest client version, when something was last published, and the ways in. */
  route('GET', '/status', async () => ({ ...publicStatus(), signIn: { guests: !!o.guests, ...(o.googleClientId ? { google: o.googleClientId } : {}) } }));

  /**
   * Maintenance and the client version; every field is optional. Maintenance takes everyone else
   * out at once: every request of theirs (polls included) gets 503 `maintenance`, and their
   * sessions still work when it ends.
   */
  route('POST', '/admin/status', async (req) => {
    const b = await body(req, z.object({
      maintenance: z.boolean().optional(), message: z.string().max(2000).optional(),
      allowRoles: z.array(z.string().regex(ROLE)).max(16).optional(), allowAccounts: z.array(z.string().max(36)).max(100).optional(),
      clientVersion: z.string().max(32).optional(),
    }));
    const fields = ['maintenance', 'message', 'allowRoles', 'allowAccounts', 'clientVersion'] as const;
    if (fields.every((k) => b[k] === undefined)) fail(400, 'bad_request');
    const who = await staff(req, 'maintenance');
    // Text players will read: cleaned as chat is, 500 characters at most; '' clears it.
    if (b.message) b.message = cleanText(b.message, 500) ?? fail(400, 'bad_request');
    if (b.clientVersion !== undefined && b.clientVersion !== '' && !/^[0-9A-Za-z._+-]{1,32}$/.test(b.clientVersion)) fail(400, 'bad_request');
    for (const k of fields) if (b[k] !== undefined) (status as unknown as Record<string, unknown>)[k] = b[k];
    status.rev++;
    log(who, 'status', '', b);
    wakeSome();
    return publicStatus();
  });
}
