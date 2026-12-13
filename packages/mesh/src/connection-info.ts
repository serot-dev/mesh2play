// Mesh2Play — developed by Serot.Dev — MIT License
import type { PeerLinks } from './links';
import type { Weave } from './weave/weave';
import { coordText, type Netmap } from './netmap';

/** What kind of device this is: `'m'` phone, `'t'` tablet, `'p'` computer (also Node, a server). */
export function deviceKind(): 'm' | 't' | 'p' {
  const nav = (globalThis as { navigator?: { userAgent?: string; maxTouchPoints?: number } }).navigator;
  const ua = nav?.userAgent ?? '';
  // iPadOS reports itself as a Mac: a Mac with a touch screen is an iPad.
  if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) || (/Macintosh/i.test(ua) && (nav?.maxTouchPoints ?? 0) > 1)) return 't';
  if (/Mobi|iPhone|iPod|Android/i.test(ua)) return 'm';
  return 'p';
}

/**
 * Whether this device should carry for other players and keep more neighbours on the game's mesh:
 * a computer (or a server), never a phone or a tablet, which sleep, move between networks and pay
 * for their data.
 */
export function canCarry(): boolean {
  const nav = (globalThis as { navigator?: { userAgentData?: { mobile?: boolean } } }).navigator;
  if (!nav) return true; // Node, a server: yes
  if (nav.userAgentData?.mobile !== undefined) return !nav.userAgentData.mobile;
  return deviceKind() === 'p';
}

/** Options for `describeConnections`. */
export interface DescribeConnectionsOptions {
  /** The room's links. */
  weave: Weave;
  /** The direct links under it, to tell a local, internet or TURN connection apart. */
  links?: PeerLinks;
  /** This player's part in the game (`'host'`, `'client'`…): letters and digits, up to 12. */
  role?: string;
  /** This player's place on the Netmap, shared with the other players of the hub's room (`g`). */
  netmap?: Netmap;
  /** How many neighbours it has on the game's mesh (`GameMesh.neighbours`). */
  neighbours?: number;
}

/** The keys of a note other players see too (`publicNote`): device, network, proven carrier, Netmap place. */
export const PUBLIC_NOTE_KEYS: readonly string[] = ['d', 'm', 'v', 'g'];

/**
 * The part of a presence note that other players see (the hub returns it with the room's presence,
 * `announce`): its device, its network, whether it is a proven carrier and its place on the Netmap,
 * so a player can choose its neighbours before linking. The rest is for staff only.
 */
export function publicNote(note: string): string {
  return note
    .split(';')
    .filter((kv) => PUBLIC_NOTE_KEYS.includes(kv.split('=')[0]!))
    .join(';');
}

/**
 * A short note on this player's device and connections for the hub's staff view
 * (`GET /v1/admin/online`): pass it to `HubSignaler.setInfo`. About 60 bytes, sent with the
 * presence the player sends anyway; the hub only keeps it next to that presence, and gives the
 * other players of the room its public part (`publicNote`).
 *
 * `d` device (m/t/p) · `r` role · how many other players of the room it reaches by each way: `l`
 * directly on the same network, `s` directly over the internet, `t` directly through TURN, `b`
 * through another player, `h` through the hub, `k` still connecting (its first 20 s), `x` with no
 * way at all · `c` pairs it carries for others · `e` neighbours on the game's mesh · its network
 * (`probeNat`, once known): `m` mapping (`e` easy, `h` hard, `u` unknown), `u=0` when UDP is
 * blocked, `6=1` with IPv6, `v=1` when it reaches a player on a hard network without TURN · `g` its
 * place on the Netmap (`x,y,h` in ms).
 *
 * @example
 * ```ts
 * setInterval(async () => signaler.setInfo(await describeConnections({ weave, links, role: amHost ? 'host' : 'client' })), 15_000);
 * ```
 */
export async function describeConnections(o: DescribeConnectionsOptions): Promise<string> {
  const n = { l: 0, s: 0, t: 0, b: 0, h: 0, k: 0, x: 0 };
  for (const peer of o.weave.peers) {
    const route = o.weave.route(peer);
    if (route === 'direct') {
      const path = await o.links?.path(peer);
      n[path === 'turn' ? 't' : path === 'public' ? 's' : 'l']++;
    } else if (route === 'bridge') n.b++;
    else if (route === 'hub') n.h++;
    else if (route === 'connecting') n.k++;
    else n.x++;
  }
  const role = o.role && /^[a-z0-9]{1,12}$/i.test(o.role) ? `;r=${o.role}` : '';
  const nat = o.weave.nat;
  const net = nat ? `;m=${nat.mapping[0]}${nat.udp ? '' : ';u=0'}${nat.ipv6 ? ';6=1' : ''}${o.weave.reachesHard ? ';v=1' : ''}` : '';
  const place = o.netmap && o.netmap.error < 1 ? `;g=${coordText(o.netmap.coord)}` : '';
  return `d=${deviceKind()}${role};l=${n.l};s=${n.s};t=${n.t};b=${n.b};h=${n.h};k=${n.k};x=${n.x};c=${o.weave.carrying};e=${o.neighbours ?? 0}${net}${place}`;
}
