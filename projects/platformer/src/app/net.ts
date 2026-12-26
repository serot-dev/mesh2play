// Mesh2Play — developed by Serot.Dev — MIT License
// Finding the hub and this player's world: rooms with seats, and links with the game's players.
// The hub only introduces the players and keeps the rooms; the race itself goes player to player.
import { connectWeb, joinWorld, type Connect, type GameLinks, type Mesh2Play, type World } from 'mesh2play';
import { runnerKind } from '../rules/online';
import { BOARDS, resultKind } from '../rules/result';
import { bridgeAllowed } from './bridge';
import type { HubAccess } from './account';
import type { RaceHolder } from './online-race';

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
export async function pageHub(): Promise<HubAccess> {
  // Loaded only here: a player never downloads the hub.
  const { createHub } = await import('@mesh2play/hub/server');
  const hub = createHub({
    secret: crypto.randomUUID() + crypto.randomUUID(),
    bcryptCost: 4,
    ratePerMinute: 1e6,
    iceServers: [], // everyone is on this page: no STUN needed
    ...BOARDS,
    roomTypes: { [ROOM_TYPE]: { max: 8, visibility: ['public', 'private'], holdSeconds: 30 } },
  });
  return {
    url: 'https://hub.in-this-page',
    fetch: (input, init) => hub.fetch(input instanceof Request ? input : new Request(input, init)),
  };
}

/** The hub's kind of room for races (its `roomTypes` must have it: up to 8 runners, public or private). */
export const ROOM_TYPE = 'race';
/** The rules version: a race only meets players of the same version. */
export const GAME = { id: 'platform-race', version: '2' };

/**
 * This player's world: rooms with seats signed by the hub, and its runner in each race, run here at
 * once while the others are predicted from what they send (nobody waits for anybody). The world's
 * runners are the races' (`holder`), so nothing spawns until a race starts.
 *
 * The links go player to player over WebRTC with the hub's STUN; two players who cannot connect
 * directly reach each other through a third player of the room or a bridge elsewhere in the game,
 * and room messages also go through the hub. On a computer whose player allows it (`bridgeAllowed`),
 * the game also offers itself as a bridge while in a room. `bridge: false` (the test page, where
 * every player of the page would be one) never does. `lag` delays what arrives (the test page).
 */
export function openWorld(game: Mesh2Play, holder: RaceHolder, o: { bridge?: boolean; lag?: { ms: number } } = {}): Promise<World> {
  return joinWorld({
    hub: game,
    game: GAME,
    things: { runner: runnerKind(() => holder.setup), result: resultKind((p) => holder.raced?.(p) ?? false) },
    spawn: false,
    bridge: o.bridge !== false && bridgeAllowed(),
    // A runner silent for this long moves as an Echo; one silent for 2 minutes has left for good.
    silence: 600,
    dropAfter: 120_000,
    connect: o.lag ? lagged(connectWeb, o.lag) : undefined,
  });
}

/** Room codes: six letters and digits that cannot be mistaken for each other (no 0/O, 1/I). */
export const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const isCode = (s: string): boolean => new RegExp(`^[${CODE_CHARS}]{6}$`).test(s);

/**
 * The links with an extra delay on everything that arrives, like a slow connection. Only for trying
 * the race on the test page: a real game uses the links as they are.
 */
function lagged(connect: Connect, lag: { ms: number }): Connect {
  return async (o) => {
    const links: GameLinks = await connect(o);
    return {
      send: (peer, msg, x) => links.send(peer, msg, x),
      broadcast: (msg, x) => links.broadcast(msg, x),
      onMessage: (fn) => links.onMessage((from, msg) => (lag.ms > 0 ? setTimeout(() => fn(from, msg), lag.ms) : fn(from, msg))),
      onStatus: (fn) => links.onStatus(fn),
      route: (peer) => links.route(peer),
      enter: (scene) => links.enter(scene),
      connect: (peer) => links.connect(peer),
      release: (peer) => links.release(peer),
      close: () => links.close(),
      get peers() {
        return links.peers;
      },
      get contacts() {
        return links.contacts;
      },
      get nat() {
        return links.nat;
      },
      get neighbours() {
        return links.neighbours;
      },
    };
  };
}
