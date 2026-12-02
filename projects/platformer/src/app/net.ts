// Mesh2Play — developed by Serot.Dev — MIT License
// Getting a player into a room: an account on the hub, a device key, and direct WebRTC links to
// everyone else in the room. The hub only introduces the players; the race itself goes player to
// player.
import { Mesh2Play, MemoryStore } from '@mesh2play/sdk';
import { createHub } from '@mesh2play/hub';
import { HubSignaler, PeerLinks, type NetplayLinks } from '@mesh2play/mesh';

/** How the page reaches a hub: its URL, and a `fetch` when the hub runs inside the page. */
export interface HubAccess {
  url: string;
  fetch?: typeof fetch;
}

/**
 * A hub that runs inside this page (the same code and API as a real one), so the demo needs nothing
 * installed or online. Every player of the page talks to it; they still connect to each other over
 * real WebRTC.
 */
export function pageHub(): HubAccess {
  const hub = createHub({
    secret: crypto.randomUUID() + crypto.randomUUID(),
    bcryptCost: 4,
    ratePerMinute: 1e6,
  });
  return {
    url: 'https://hub.in-this-page',
    fetch: (input, init) => hub.fetch(input instanceof Request ? input : new Request(input, init)),
  };
}

/** A player in a room, connected. */
export interface Connection {
  game: Mesh2Play;
  /** This player's id in the room: its device public key. */
  me: string;
  links: PeerLinks;
  /** Leaves the room and closes every link. */
  close: () => void;
}

/**
 * Creates an account (a new one per visit for now; signing in comes in a later phase), joins the room
 * and connects to everyone in it, and keeps looking for players who arrive later.
 */
export async function connect(
  hub: HubAccess,
  room: string,
  name: string,
  keep: boolean,
): Promise<Connection> {
  const game = await Mesh2Play.create({
    hubUrl: hub.url,
    ...(hub.fetch ? { fetch: hub.fetch } : {}),
    store: keep ? localStorage : new MemoryStore(),
  });
  if (!game.account)
    await game.register(
      `${name.toLowerCase()}-${crypto.randomUUID()}@demo.mesh2play.dev`,
      crypto.randomUUID(),
    );
  const me = (await game.deviceKey()).publicKey;
  const signaler = new HubSignaler({ hub: game.hub!, room, peer: me, fastPoll: 300 });
  const links = new PeerLinks({ signaler, me });
  links.connectAll(await signaler.start());
  const timer = setInterval(
    () =>
      void signaler.start().then(
        (peers) => links.connectAll(peers),
        () => {},
      ),
    2000,
  );
  return {
    game,
    me,
    links,
    close: () => {
      clearInterval(timer);
      links.close();
      signaler.stop();
    },
  };
}

/**
 * The links with an extra delay on everything that arrives, like a slow connection. Only for trying
 * rollback in the demo: a real game uses the links as they are.
 */
export function withLag(links: NetplayLinks, lag: { ms: number }): NetplayLinks {
  return {
    broadcast: (msg, opts) => links.broadcast(msg, opts),
    onMessage: (fn) =>
      links.onMessage((from, msg) => (lag.ms > 0 ? setTimeout(() => fn(from, msg), lag.ms) : fn(from, msg))),
  };
}
