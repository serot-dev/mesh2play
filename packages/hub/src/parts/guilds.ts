// Mesh2Play — developed by Serot.Dev — MIT License
/** Guilds: found, join, leave. */
import { z } from 'zod';
import { fail } from '../errors';
import { DisplayName } from '../text';
import type { Hub } from './hub';

export function guildsRoutes({ o, route, member, body, guildOf, guilds, authed, boxes }: Hub): void {
  route('POST', '/guilds', async (req) => {
    const a = await member(req);
    const { name } = await body(req, z.object({ name: DisplayName }));
    if (guildOf.has(a.id)) fail(409, 'conflict');
    if ([...guilds.values()].some((g) => g.name.toLowerCase() === name.toLowerCase())) fail(409, 'conflict');
    const g = { id: crypto.randomUUID(), name, owner: a.id, members: [a.id] };
    guilds.set(g.id, g);
    guildOf.set(a.id, g.id);
    return g;
  });
  route('POST', '/guilds/:id/join', async (req, _u, [id]) => {
    const a = await authed(req);
    const g = guilds.get(id!) ?? fail(404, 'not_found');
    if (guildOf.has(a.id)) fail(409, 'conflict');
    const cap = o.guildMaxMembers ?? 500;
    if (cap > 0 && g!.members.length >= cap) fail(409, 'limit_reached');
    g!.members.push(a.id);
    guildOf.set(a.id, g!.id);
    return g;
  });
  route('POST', '/guilds/:id/leave', async (req, _u, [id]) => {
    const a = await authed(req);
    const g = guilds.get(id!) ?? fail(404, 'not_found');
    if (guildOf.get(a.id) !== g!.id) fail(409, 'conflict');
    g!.members = g!.members.filter((m) => m !== a.id);
    guildOf.delete(a.id);
    if (!g!.members.length) {
      guilds.delete(g!.id);
      boxes.delete(`g:${g!.id}`);
    } else if (g!.owner === a.id) g!.owner = g!.members[0]!;
    return { ok: true };
  });
  route('GET', '/guilds/:id', async (req, _u, [id]) => {
    await authed(req);
    return guilds.get(id!) ?? fail(404, 'not_found');
  });
}
