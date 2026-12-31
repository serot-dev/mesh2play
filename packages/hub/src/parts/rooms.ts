// Mesh2Play — developed by Serot.Dev — MIT License
/** Rooms with seats (rooms.ts): a type set by the game owner, an owner, settings, and seats the hub signs. */
import { z } from 'zod';
import { fail } from '../errors';
import { ROOM_RULES, type RoomCaller } from '../rooms';
import { randomHex } from '../text';
import type { Hub } from './hub';

export function roomsRoutes({ authed, permsOf, route, hubPublic, roomBook, body, Peer, Tab, ownsKey, ticketView, staff, log }: Hub): void {
  // Rooms (rooms.ts): a type set by the game owner, a visibility, an owner, settings, and seats the
  // hub signs one at a time.
  const RoomId = z.string().regex(/^[0-9a-f]{16}$/);
  const RoomAccount = z.string().regex(ROOM_RULES.account);
  const Visibility = z.enum(['public', 'private', 'friends', 'guild', 'invite']);
  const RoomTypeName = z.string().max(32);
  const As = z.enum(['player', 'spectator']);
  const caller = async (req: Request): Promise<RoomCaller & { keys: string[] }> => {
    const a = await authed(req);
    const p = permsOf(a.roles);
    return { id: a.id, guest: a.guest === true, staff: p.has('*') || p.has('rooms'), keys: a.keys };
  };

  route('GET', '/key', async () => ({ key: await hubPublic }));

  route('GET', '/rooms', async (req, url) => {
    await caller(req);
    const filter: Record<string, string> = {};
    // Settings to match: `s.mode=ranked&s.map=dunes` (the first of a repeated name, as in the PHP hub).
    for (const [k, v] of url.searchParams) if (k.startsWith('s.') && k.length > 2 && k.length <= 66 && v.length <= 200 && !Object.hasOwn(filter, k.slice(2))) filter[k.slice(2)] = v;
    return roomBook.list(url.searchParams.get('type') ?? '', filter);
  });

  route('POST', '/rooms', async (req) => {
    const a = await caller(req);
    const b = await body(req, z.object({
      type: RoomTypeName, visibility: Visibility.optional(), max: z.number().int().min(1).max(ROOM_RULES.maxPlayers).optional(),
      spectators: z.number().int().min(0).max(ROOM_RULES.maxPlayers).optional(), settings: z.record(z.string(), z.unknown()).optional(),
      invite: z.array(RoomAccount).max(ROOM_RULES.maxInvited).optional(), peer: Peer, tab: Tab.optional(),
    }));
    ownsKey(a, b.peer);
    return roomBook.create(a, b);
  });

  route('POST', '/rooms/quick', async (req) => {
    const b = await body(req, z.object({ type: RoomTypeName, mode: z.string().max(64).optional(), peer: Peer, tab: Tab.optional() }));
    const a = await caller(req);
    ownsKey(a, b.peer);
    return roomBook.quick(a, b);
  });

  /** The room of the match this account is in (`POST /match`). */
  route('POST', '/rooms/match', async (req) => {
    const b = await body(req, z.object({ type: RoomTypeName, peer: Peer, tab: Tab.optional() }));
    const a = await caller(req);
    ownsKey(a, b.peer);
    const m = ticketView(a.id);
    if (m.status !== 'matched') return fail(404, 'not_found');
    return roomBook.matched(a, { match: m.room, players: m.players, ...b });
  });

  route('POST', '/rooms/join', async (req) => {
    const a = await caller(req);
    const b = await body(req, z.union([
      z.object({ code: z.string().regex(/^[A-Za-z0-9]{6}$/), as: As.optional(), peer: Peer, tab: Tab.optional() }),
      z.object({ link: z.string().regex(/^[0-9a-f]{24}$/), as: As.optional(), peer: Peer, tab: Tab.optional() }),
    ]));
    ownsKey(a, b.peer);
    return roomBook.join(a, b);
  });

  route('GET', '/rooms/:id', async (req, _url, [id]) => roomBook.get(await caller(req), RoomId.parse(id)));

  route('POST', '/rooms/:id/seat', async (req, _url, [id]) => {
    const a = await caller(req);
    const b = await body(req, z.object({ peer: Peer, tab: Tab.optional() }));
    ownsKey(a, b.peer);
    return roomBook.seat(a, RoomId.parse(id), b);
  });

  route('POST', '/rooms/:id/leave', async (req, _url, [id]) => {
    const a = await caller(req);
    return roomBook.leave(a, RoomId.parse(id), await body(req, z.object({ tab: Tab.optional() })));
  });

  route('POST', '/rooms/:id/kick', async (req, _url, [id]) => {
    const a = await caller(req);
    const b = await body(req, z.object({ player: z.string().max(64), ban: z.boolean().optional() }));
    return roomBook.kick(a, RoomId.parse(id), b);
  });

  route('POST', '/rooms/:id/lock', async (req, _url, [id]) => {
    const a = await caller(req);
    const { locked } = await body(req, z.object({ locked: z.boolean() }));
    return roomBook.lock(a, RoomId.parse(id), locked);
  });

  route('POST', '/rooms/:id/transfer', async (req, _url, [id]) => {
    const a = await caller(req);
    const { player } = await body(req, z.object({ player: z.string().max(64) }));
    return roomBook.transfer(a, RoomId.parse(id), player);
  });

  route('POST', '/rooms/:id/settings', async (req, _url, [id]) => {
    const a = await caller(req);
    const { settings } = await body(req, z.object({ settings: z.record(z.string(), z.unknown()) }));
    return roomBook.settings(a, RoomId.parse(id), settings);
  });

  route('POST', '/rooms/:id/invite', async (req, _url, [id]) => {
    const a = await caller(req);
    const { accounts } = await body(req, z.object({ accounts: z.array(RoomAccount).min(1).max(100) }));
    return roomBook.invite(a, RoomId.parse(id), accounts);
  });

  route('POST', '/rooms/:id/link', async (req, _url, [id]) => {
    const a = await caller(req);
    const b = await body(req, z.object({
      uses: z.number().int().min(1).max(ROOM_RULES.linkMaxUses).optional(),
      expiresIn: z.number().int().min(60).max(ROOM_RULES.linkMaxSeconds).optional(),
    }));
    return roomBook.link(a, RoomId.parse(id), b, randomHex(12));
  });

  /** Every room on this hub (oldest first, at most 200), for staff. */
  route('GET', '/admin/rooms', async (req, url) => {
    await staff(req, 'rooms');
    const type = url.searchParams.get('type');
    return roomBook.adminList(type === null ? undefined : type);
  });

  /** Closes a room at once: its members' next renewal answers 404 and their game leaves it. */
  route('POST', '/admin/rooms/close', async (req) => {
    const who = await staff(req, 'rooms');
    const { room } = await body(req, z.object({ room: RoomId }));
    roomBook.close(room);
    log(who, 'close_room', room);
    return {};
  });
}
