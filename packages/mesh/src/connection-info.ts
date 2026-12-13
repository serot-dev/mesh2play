// Mesh2Play — developed by Serot.Dev — MIT License
import type { PeerLinks } from './links';
import type { Weave } from './weave/weave';

/** What kind of device this is: `'m'` phone, `'t'` tablet, `'p'` computer (also Node, a server). */
export function deviceKind(): 'm' | 't' | 'p' {
  const nav = (globalThis as { navigator?: { userAgent?: string; maxTouchPoints?: number } }).navigator;
  const ua = nav?.userAgent ?? '';
  // iPadOS reports itself as a Mac: a Mac with a touch screen is an iPad.
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/i.test(ua) && (nav?.maxTouchPoints ?? 0) > 1)) return 't';
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return 'm';
  return 'p';
}

/** Options for `describeConnections`. */
export interface DescribeConnectionsOptions {
  /** The room's links. */
  weave: Weave;
  /** The direct links under it, to tell a local, internet or TURN connection apart. */
  links?: PeerLinks;
  /** This player's part in the game (`'host'`, `'client'`…): letters and digits, up to 12. */
  role?: string;
  /** This player's network bridge, if it offers one (`WeaveBridge`): how many pairs it carries. */
  bridge?: { readonly pairs: number } | null;
}

/**
 * A short note on this player's device and connections for the hub's staff view
 * (`GET /v1/admin/online`): pass it to `HubSignaler.setInfo`. About 40 bytes, sent with the
 * presence the player sends anyway; the hub only keeps it next to that presence.
 *
 * `d` device (m/t/p) · `r` role · how many other players it reaches by each way: `l` directly on
 * the same network, `s` directly over the internet, `t` directly through TURN, `b` through a room
 * bridge, `n` through a network bridge, `h` through the hub, `k` still connecting (its first 20 s),
 * `x` with no way at all · and as a
 * bridge for others: `c` pairs in the room, `w` pairs on its network bridge · its network
 * (`probeNat`, once known): `m` mapping (`e` easy, `h` hard, `u` unknown), `u=0` when UDP is blocked,
 * `6=1` with IPv6, `v=1` when it reaches a player on a hard network without TURN.
 *
 * @example
 * ```ts
 * setInterval(async () => signaler.setInfo(await describeConnections({ weave, links, role: amHost ? 'host' : 'client' })), 15_000);
 * ```
 */
export async function describeConnections(o: DescribeConnectionsOptions): Promise<string> {
  const n = { l: 0, s: 0, t: 0, b: 0, n: 0, h: 0, k: 0, x: 0 };
  for (const peer of o.weave.peers) {
    const route = o.weave.route(peer);
    if (route === 'direct') {
      const path = await o.links?.path(peer);
      n[path === 'turn' ? 't' : path === 'public' ? 's' : 'l']++;
    } else if (route === 'bridge') n.b++;
    else if (route === 'network') n.n++;
    else if (route === 'hub') n.h++;
    else if (route === 'connecting') n.k++;
    else n.x++;
  }
  const role = o.role && /^[a-z0-9]{1,12}$/i.test(o.role) ? `;r=${o.role}` : '';
  const nat = o.weave.nat;
  const net = nat ? `;m=${nat.mapping[0]}${nat.udp ? '' : ';u=0'}${nat.ipv6 ? ';6=1' : ''}${o.weave.reachesHard ? ';v=1' : ''}` : '';
  return `d=${deviceKind()}${role};l=${n.l};s=${n.s};t=${n.t};b=${n.b};n=${n.n};h=${n.h};k=${n.k};x=${n.x};c=${o.weave.carrying};w=${o.bridge?.pairs ?? 0}${net}`;
}
