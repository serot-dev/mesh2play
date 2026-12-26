// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Anchors (`@mesh2play/anchor`): servers of the game's owner that are always there on the players'
 * mesh. The hub lists them to the players, lets them in by their key, and trusts what they watched.
 */

/** An anchor, as the hub lists it. */
export interface AnchorInfo {
  /** Its address: `https://` or `wss://`. */
  url: string;
  /** Its public key: who it is on the mesh. */
  key: string;
  /** Where it is, for people to read (`eu`, `Madrid`…): the players choose by how near it answers. */
  region?: string;
}

const URL_OK = /^(https?|wss?):\/\/[^\s"<>]{1,250}$/;
const KEY_OK = /^[0-9a-f]{64}$/;

/** The hub's `anchors`, checked once at start-up: a mistake is told at once, not when nobody connects. */
export function checkAnchors(list: readonly AnchorInfo[]): AnchorInfo[] {
  return list.map((a) => {
    if (typeof a.url !== 'string' || !URL_OK.test(a.url)) throw new Error(`anchors: "${String(a.url)}" is not an address (https:// or wss://)`);
    if (typeof a.key !== 'string' || !KEY_OK.test(a.key)) throw new Error(`anchors: ${a.url} needs its key (64 hex characters: \`npx @mesh2play/anchor key\` prints it)`);
    return { url: a.url, key: a.key, ...(a.region ? { region: String(a.region).slice(0, 32) } : {}) };
  });
}

/** What an anchor signs to come into the hub: this hub (its public key), now. */
export const anchorHello = (hub: string, at: number): unknown => ({ t: 'm2p.anchor', hub, at });
/** How far from the hub's clock that may be. */
export const ANCHOR_HELLO_MS = 60_000;
