// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Edge hubs (`@mesh2play/edge`): servers of the game's owner that are always there on the players'
 * mesh. The hub lists them to the players, lets them in by their key, answers them for all of their
 * players at once, and trusts what they watched.
 */

/** An edge hub, as the hub lists it. */
export interface EdgeInfo {
  /** Its address: `https://` or `wss://`. */
  url: string;
  /** Its public key: who it is on the mesh. */
  key: string;
  /** Where it is, for people to read (`eu`, `Madrid`…): the players choose by how near it answers. */
  region?: string;
}

const URL_OK = /^(https?|wss?):\/\/[^\s"<>]{1,250}$/;
const KEY_OK = /^[0-9a-f]{64}$/;

/** The hub's `edges`, checked once at start-up: a mistake is told at once, not when nobody connects. */
export function checkEdges(list: readonly EdgeInfo[]): EdgeInfo[] {
  return list.map((a) => {
    if (typeof a.url !== 'string' || !URL_OK.test(a.url)) throw new Error(`edges: "${String(a.url)}" is not an address (https:// or wss://)`);
    if (typeof a.key !== 'string' || !KEY_OK.test(a.key)) throw new Error(`edges: ${a.url} needs its key (64 hex characters: \`npx @mesh2play/edge key\` prints it)`);
    return { url: a.url, key: a.key, ...(a.region ? { region: String(a.region).slice(0, 32) } : {}) };
  });
}

/** What an edge hub signs to come into the hub: this hub (its public key), now. */
export const edgeHello = (hub: string, at: number): unknown => ({ t: 'm2p.edge', hub, at });
/** How far from the hub's clock that may be. */
export const EDGE_HELLO_MS = 60_000;
/** What an edge hub may ask for in one request (`POST /v1/edge/relay`), the same in the PHP hub. */
export const EDGE_RULES = {
  /** Players that come in, stay or leave; signals they send; rooms read; signals taken. */
  enter: 200, send: 100, rooms: 100, messages: 500,
  /** How long a player's pass is good (`GET /v1/ice` gives another). */
  passMs: 900_000,
} as const;
