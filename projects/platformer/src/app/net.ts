// Mesh2Play — developed by Serot.Dev — MIT License
// Finding the hub and getting into a room: direct WebRTC links to everyone else in it. The hub only
// introduces the players; the race itself goes player to player.
import type { Mesh2Play } from '@mesh2play/sdk';
import { DEFAULT_ICE_SERVERS, createHub } from '@mesh2play/hub';
import { HubSignaler, PeerLinks, describeConnections, Weave, WeaveBridge, WeaveNetwork, type NetplayLinks } from '@mesh2play/mesh';
import { bridgeAllowed } from './bridge';
import type { HubAccess } from './account';

/**
 * Which hub the game uses: `?hub=<url>` if the link names one, else the one the page was built for
 * (`<meta name="m2p-hub">`, set when building from `PLATFORMER_HUB`), else the hub on
 * this same address (`npm run hub` behind `npm run dev`, or a hub serving the game), else none: the
 * game still offers the time trial, which needs no hub.
 */
export async function findHub(): Promise<HubAccess | null> {
  const named = new URLSearchParams(location.search).get('hub');
  if (named) return { url: named };
  const built = document.querySelector<HTMLMetaElement>('meta[name="m2p-hub"]')?.content;
  if (built && /^https:\/\/[^\s"<>]+$/.test(built)) return { url: built };
  try {
    const r = await fetch('/v1/health', { signal: AbortSignal.timeout(3000) });
    const body = r.ok ? ((await r.json()) as { ok?: boolean }) : null;
    return body?.ok ? { url: location.origin } : null;
  } catch {
    return null;
  }
}

/**
 * A hub that runs inside this page (the same code and API as a real one). Only for the test page,
 * where several players share one page: each is still a complete client on real WebRTC.
 */
export function pageHub(): HubAccess {
  const hub = createHub({
    secret: crypto.randomUUID() + crypto.randomUUID(),
    bcryptCost: 4,
    ratePerMinute: 1e6,
    iceServers: [], // everyone is on this page: no STUN needed
  });
  return {
    url: 'https://hub.in-this-page',
    fetch: (input, init) => hub.fetch(input instanceof Request ? input : new Request(input, init)),
  };
}

/** A player in a room, connected. */
export interface Connection {
  /** The room's name: the invite link carries it. */
  room: string;
  /** This player's id in the room: its device public key. */
  me: string;
  /** Every other player of the room, by whichever way reaches it (`Weave`). */
  links: Weave;
  /** The direct links among them, to read how each goes (the network readout). */
  direct?: PeerLinks;
  /** What this player does in the room (`'host'` or `'client'`), for the hub's staff view: the room sets it. */
  role?: string;
  /** Leaves the room and closes every link. */
  close: () => void;
}

/**
 * Joins a room with a signed-in account and connects to everyone in it. Players who arrive later
 * connect to us themselves (their signals reach us through the signaler's polling); asking the hub
 * for the room's players again every 15 s only repairs a link that failed on both sides.
 *
 * Everyone in a room greets (`greeter`, a poll every 2 s while idle): a newcomer's offer must be read
 * within seconds, and a link that is not open in 20 s gives up. With the default idle pace (25 s, on
 * a hub without long-poll) the offer often waited longer than that and the players never met. A
 * waiting player costs the hub 30 polls a minute, within the default rate limit (120).
 *
 * The links are **Weave Relays** (`Weave`): two players who cannot connect directly reach each
 * other through a third player of the room, or through a bridge elsewhere in the game that the hub
 * introduces (`WeaveNetwork`), and room messages also go through the hub when nothing else does. On
 * a computer whose player allows it (`bridgeAllowed`), the game also offers itself as a bridge
 * (`WeaveBridge`) while it is in a room. The STUN/TURN servers come from the hub (`GET /v1/ice`):
 * STUN lets players on different networks find each other, TURN (if the hub has one) is the last
 * resort. A hub too old to answer gets the free public STUN servers.
 *
 * `bridge: false` (the test page, where every player of the page would be one) never offers a bridge.
 */
export async function joinRoom(game: Mesh2Play, room: string, opts: { bridge?: boolean } = {}): Promise<Connection> {
  const me = (await game.deviceKey()).publicKey;
  const iceServers = await game.hub!.iceServers().then(
    (r) => r.iceServers,
    () => DEFAULT_ICE_SERVERS.map((s) => ({ urls: [...s.urls] })),
  );
  const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, fastPoll: 300, greeter: true, greeterPoll: 2000 });
  const rtc = { iceServers };
  const direct = new PeerLinks({ signaler, me, rtc });
  const links = new Weave({
    links: direct,
    signaler,
    me,
    network: new WeaveNetwork({ hub: game.hub!, me, rtc }),
  });
  links.connectAll(await signaler.start());
  const bridge = opts.bridge !== false && bridgeAllowed() ? new WeaveBridge({ hub: game.hub!, me, rtc }) : null;
  // Each announce also tells the hub's staff view how this player is connected (a few bytes).
  const timer = setInterval(
    () =>
      void describeConnections({ weave: links, links: direct, role: conn.role, bridge })
        .then(
          (info) => signaler.setInfo(info),
          () => {},
        )
        .then(() => signaler.start())
        .then(
          (peers) => links.connectAll(peers),
          () => {},
        ),
    15_000,
  );
  void bridge?.start().catch(() => {}); // the hub may have bridges turned off: the game goes on
  // Closing the tab leaves the room too, so its place is free and the room lists are right at once.
  const hide = () => {
    signaler.stop();
    bridge?.stop();
  };
  addEventListener('pagehide', hide);
  const conn: Connection = {
    room,
    me,
    links,
    direct,
    close: () => {
      clearInterval(timer);
      removeEventListener('pagehide', hide);
      links.close();
      bridge?.stop();
      signaler.stop();
    },
  };
  return conn;
}

/** Room codes: six letters and digits that cannot be mistaken for each other (no 0/O, 1/I). */
export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const isCode = (s: string): boolean => new RegExp(`^[${CODE_CHARS}]{6}$`).test(s);

/**
 * A new private room. Its code (six characters, a billion possibilities) is what friends type or
 * what the invite link carries; the hub limits how fast anyone can try codes.
 */
export function newRoom(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return roomOf([...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join(''));
}
/** The game's name for the hub's public rooms: they are named `pub:platformer:<id>`. */
export const QUEUE = 'platformer';
/** A new public room (the hub lists it once someone is in it). */
export function newPublicRoom(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return `pub:${QUEUE}:${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
/** The room of a code. */
export const roomOf = (code: string): string => `race-${code}`;
/** The code of a private room, or '' (a public room has none). */
export const roomCode = (room: string): string => /^race-([A-Z0-9]{6})$/.exec(room)?.[1] ?? '';
/** Room names as the hub accepts them (letters, digits, `_ . : -`, up to 64). */
export const isRoom = (s: string | null): s is string => !!s && /^[\w.:-]{1,64}$/.test(s);

/** The link that brings a friend into the room. */
export function inviteLink(room: string): string {
  const url = new URL(location.href);
  url.search = '';
  for (const k of ['hub', 'lang']) {
    const v = new URLSearchParams(location.search).get(k);
    if (v) url.searchParams.set(k, v);
  }
  url.searchParams.set('room', room);
  return url.href;
}

/**
 * The links with an extra delay on everything that arrives, like a slow connection. Only for trying
 * rollback on the test page: a real game uses the links as they are.
 */
export function withLag(links: NetplayLinks, lag: { ms: number }): NetplayLinks {
  return {
    broadcast: (msg, opts) => links.broadcast(msg, opts),
    onMessage: (fn) =>
      links.onMessage((from, msg) => (lag.ms > 0 ? setTimeout(() => fn(from, msg), lag.ms) : fn(from, msg))),
  };
}
