// Mesh2Play — developed by Serot.Dev — MIT License
/** Friends, blocks, and invitations to a room. */
import { z } from 'zod';
import { fail } from '../errors';
import type { FriendView } from '../types';
import type { Hub } from './hub';
import type { State } from './state';

export function friendsHelpers({ friends }: State) {
  const blocked = (a: string, b: string) => friends.get(a)?.get(b) === 'blocked' || friends.get(b)?.get(a) === 'blocked';

  return { blocked };
}

export function friendsRoutes({ friends, route, authed, accounts, isBanned, body, Room, invites, now, INVITE_TTL }: Hub): void {
  const FRIEND_LIMITS = { friends: 1000, pendingOut: 100, pendingIn: 500, blocked: 1000 };

  const friendList = (id: string) => ({
    friends: [...(friends.get(id) ?? new Map())].sort(([a], [b]) => (a < b ? -1 : 1)).map(([account, status]) => ({ account, status })),
  });
  const setF = (a: string, b: string, s: FriendView['status'] | null) => {
    const m = friends.get(a) ?? new Map();
    if (s) m.set(b, s);
    else m.delete(b);
    friends.set(a, m);
  };

  const count = (id: string, s: FriendView['status']) => [...(friends.get(id)?.values() ?? [])].filter((x) => x === s).length;
  route('GET', '/friends', async (req) => friendList((await authed(req)).id));
  route('POST', '/friends/:id', async (req, _u, [other]) => {
    const a = await authed(req);
    const mine = friends.get(a.id)?.get(other!);
    const theirs = friends.get(other!)?.get(a.id);
    // A block looks exactly like an unknown account: the blocked player learns nothing.
    if (other === a.id || !accounts.has(other!) || isBanned(accounts.get(other!)!) || theirs === 'blocked' || mine === 'blocked') fail(404, 'not_found');
    if (mine === 'friends' || mine === 'pending_out') return friendList(a.id);
    if (theirs === 'pending_out') {
      if (count(a.id, 'friends') >= FRIEND_LIMITS.friends || count(other!, 'friends') >= FRIEND_LIMITS.friends) fail(409, 'limit_reached');
      setF(a.id, other!, 'friends');
      setF(other!, a.id, 'friends');
    } else {
      if (count(a.id, 'pending_out') >= FRIEND_LIMITS.pendingOut || count(other!, 'pending_in') >= FRIEND_LIMITS.pendingIn) fail(409, 'limit_reached');
      setF(a.id, other!, 'pending_out');
      setF(other!, a.id, 'pending_in');
    }
    return friendList(a.id);
  });
  /** Blocks an account: removes any link and hides you from its requests. */
  route('POST', '/friends/:id/block', async (req, _u, [other]) => {
    const a = await authed(req);
    if (other === a.id || !accounts.has(other!)) fail(404, 'not_found');
    if (friends.get(a.id)?.get(other!) !== 'blocked' && count(a.id, 'blocked') >= FRIEND_LIMITS.blocked) fail(409, 'limit_reached');
    setF(a.id, other!, 'blocked');
    if (friends.get(other!)?.get(a.id) !== 'blocked') setF(other!, a.id, null);
    return friendList(a.id);
  });
  /** Unfriends, cancels or declines a request, or unblocks. */
  route('DELETE', '/friends/:id', async (req, _u, [other]) => {
    const a = await authed(req);
    const mine = friends.get(a.id)?.get(other!);
    setF(a.id, other!, null);
    if (mine !== 'blocked' && friends.get(other!)?.get(a.id) !== 'blocked') setF(other!, a.id, null);
    return friendList(a.id);
  });

  route('POST', '/invites', async (req) => {
    const a = await authed(req);
    const { to, room } = await body(req, z.object({ to: z.string().max(36), room: Room }));
    // Not a friend looks like an unknown account, as with friend requests.
    if (friends.get(a.id)?.get(to) !== 'friends') fail(404, 'not_found');
    const m = invites.get(to) ?? new Map();
    m.delete(a.id);
    m.set(a.id, { room, at: now() });
    invites.set(to, m);
    return { ok: true };
  });
  route('GET', '/invites', async (req) => {
    const a = await authed(req);
    const mine = friends.get(a.id);
    const live = [...(invites.get(a.id) ?? new Map())].filter(([from, i]) => i.at > now() - INVITE_TTL && mine?.get(from) === 'friends');
    live.sort(([fa, x], [fb, y]) => y.at - x.at || (fa < fb ? -1 : 1)); // same order as PHP
    return { invites: live.map(([from, i]) => ({ from, room: i.room, at: i.at })) };
  });
  /** Dismisses (or, after joining, clears) the invite from that friend. */
  route('DELETE', '/invites/:id', async (req, _u, [from]) => {
    const a = await authed(req);
    invites.get(a.id)?.delete(from!);
    return { ok: true };
  });
}
