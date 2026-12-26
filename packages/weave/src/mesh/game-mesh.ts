// Mesh2Play — developed by Serot.Dev — MIT License
import type { PeerLinks } from './links';
import { estimate, parseCoord, type Coord, type Netmap } from './netmap';
import { canCarry } from './connection-info';
import type { Weave } from './weave';

/** The game's mesh room as `GameMesh` uses it: a `HubSignaler` in the room `m:<game>`. */
export interface MeshLobby {
  /** Refreshes presence and returns the room's players (the most recently active, 50 at most). */
  start(): Promise<string[]>;
  /** How many are in the room, from the last `start()` (undefined when the hub does not say). */
  readonly size?: number | undefined;
  /** Their public notes (`publicNote`): device, network, place on the Netmap. */
  readonly notes: ReadonlyMap<string, string>;
}

/** Options for `GameMesh`. */
export interface GameMeshOptions {
  /** The game's mesh room on the hub. */
  lobby: MeshLobby;
  /** The direct links, shared with the room's `Weave`. */
  links: PeerLinks;
  /** The room's `Weave` (it tells which links the room uses, and the carriers use these neighbours). */
  weave: Weave;
  /** This player's place on the Netmap (the same one `Weave` feeds). */
  netmap: Netmap;
  me: string;
  /** Neighbours to keep (default 4 on a computer, 2 on a phone or tablet). */
  neighbours?: number;
  /** Whether this device is a computer (default `canCarry()`). */
  computer?: boolean;
  /** Most links to players outside the room (neighbours, those it carries for), default 3 × `neighbours`. */
  maxLinks?: number;
  /**
   * How often the neighbours are reviewed, in ms (default 30,000). In a big mesh (more than 50
   * players in its room) the room's presence is read every fourth review only, while every
   * neighbour is linked: each read is a request to the hub.
   */
  everyMs?: number;
  /**
   * Links that are nobody's neighbours and are kept by others: anchors (`true`: kept even while
   * nothing uses them; `false`: as any other link). Undefined for a player.
   */
  anchor?: (peer: string) => boolean | undefined;
  /** Called with each presence list (to tell a `SignalerSet` that these players are in the mesh room). */
  onPresence?: (peers: string[]) => void;
  now?: () => number;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (h: unknown) => void;
}

/** A mesh this big (players in its room) reads its presence less often. */
const BIG_MESH = 50;

/** What a player's public note says. */
interface Seen {
  computer: boolean;
  proven: boolean;
  place: Coord | null;
}

function readNote(note: string | undefined): Seen {
  const kv = new Map((note ?? '').split(';').map((p) => p.split('=') as [string, string]));
  return { computer: kv.get('d') === 'p', proven: kv.get('v') === '1', place: parseCoord(kv.get('g')) };
}

/**
 * **The game's mesh**: every player of a game, whatever its room, keeps a few links to the players
 * of other rooms nearest to it on the Netmap (its neighbours), computers first, and one chosen at random so the
 * mesh never splits into islands. They are the carriers `Weave` introduces when two players of a
 * room cannot link well (`meetAfterMs`) and the detours faster than a direct route. Rooms are a
 * layer on top: a room's messages go only to its players (`Weave`'s `member`).
 *
 * Every `everyMs` it reads the mesh room's presence (each player's public note: device, network
 * and place, so neighbours are chosen before linking), links to the best ones it lacks, and swaps
 * its farthest neighbour for one at least 30 % nearer (one swap at a time, so the mesh stays
 * calm). A player whose link was closed by the other side is left alone for 10 minutes. Links to
 * players outside the room that nobody uses (not neighbours, not carrying, not carried) are closed
 * after a minute; past `maxLinks`, the least useful go first.
 *
 * @example
 * ```ts
 * const mesh = new GameMesh({ lobby: meshSignaler, links, weave, netmap, me });
 * await mesh.start();
 * mesh.neighbours; // ids
 * ```
 */
export class GameMesh {
  private readonly chosen = new Set<string>();
  /** The neighbour chosen at random: never swapped for a nearer one (it keeps the mesh in one piece). */
  private wild: string | null = null;
  private readonly wasOpen = new Set<string>();
  private readonly leftAlone = new Map<string, number>();
  private readonly extraSince = new Map<string, number>();
  private readonly now: () => number;
  private timer: unknown = null;
  private closed = false;
  private reviewing = false;
  /** Reviews in a row that did not read the presence (a big mesh). */
  private skipped = 0;
  private readonly off: () => void;

  constructor(private readonly o: GameMeshOptions) {
    this.now = o.now ?? (() => Date.now());
    // A neighbour's link that opened and then closed was closed by the other side, not a failure.
    this.off = o.links.onStatus((peer, s) => {
      if (s === 'open' && this.chosen.has(peer)) this.wasOpen.add(peer);
    });
  }

  /** How many neighbours it keeps. */
  get size(): number {
    return this.o.neighbours ?? ((this.o.computer ?? canCarry()) ? 4 : 2);
  }

  /** The neighbours linked now. */
  get neighbours(): string[] {
    const open = new Set(this.o.links.open);
    return [...this.chosen].filter((p) => open.has(p)).sort();
  }

  /** Reviews the neighbours now and then every `everyMs`. */
  async start(): Promise<void> {
    await this.review();
    if (this.closed || this.timer !== null) return;
    const every = this.o.setInterval ?? ((fn, ms) => setInterval(fn, ms));
    this.timer = every(() => void this.review(), this.o.everyMs ?? 30_000);
    (this.timer as { unref?: () => void })?.unref?.();
  }

  /** One review: presence, missing neighbours, at most one swap, and unused links closed. */
  async review(): Promise<void> {
    if (this.closed || this.reviewing) return;
    // A big mesh with every neighbour linked: the presence every fourth review (two minutes).
    if ((this.o.lobby.size ?? 0) > BIG_MESH && this.neighbours.length >= this.size && ++this.skipped < 4) {
      this.tidyChosen();
      this.tidyExtras();
      return;
    }
    this.skipped = 0;
    this.reviewing = true;
    try {
      // Players of this player's own room are linked anyway: neighbours reach outside it.
      const peers = (await this.o.lobby.start()).filter((p) => p !== this.o.me && !this.o.weave.isMember(p));
      if (this.closed) return;
      this.o.onPresence?.(peers);
      this.tidyChosen();
      const t = this.now();
      const mine = this.o.netmap.error < 1 ? this.o.netmap.coord : null;
      const score = (p: string) => {
        const s = readNote(this.o.lobby.notes.get(p));
        // Unknown places weigh as a far neighbour; phones and unproven carriers a little more.
        const ms = mine && s.place ? estimate(mine, s.place) : 200;
        return ms + (s.computer ? 0 : 150) + (s.proven ? 0 : 20);
      };
      const free = peers.filter((p) => !this.chosen.has(p) && this.o.anchor?.(p) === undefined && (this.leftAlone.get(p) ?? 0) <= t && (this.o.links.retryAt(p) ?? 0) <= t);
      free.sort((a, b) => score(a) - score(b) || (a < b ? -1 : 1));
      // The nearest, and one at random (changing every 10 minutes): the mesh never splits in islands.
      const want = this.size;
      while (this.chosen.size < want && free.length) {
        const random = this.chosen.size === want - 1 && want >= 3;
        let i = 0;
        if (random) {
          // Among the computers if there are any: the random neighbour should carry too.
          const pcs = free.map((p, k) => [p, k] as const).filter(([p]) => readNote(this.o.lobby.notes.get(p)).computer);
          const pool = pcs.length ? pcs.map(([, k]) => k) : free.map((_, k) => k);
          i = pool[hash(`${this.o.me}|${Math.floor(t / 600_000)}`) % pool.length]!;
        }
        const p = free.splice(i, 1)[0]!;
        if (random) this.wild = p;
        this.link(p);
      }
      // One swap: the farthest neighbour for a candidate at least 30 % nearer.
      if (this.chosen.size >= want && free.length) {
        const worst = [...this.chosen].filter((p) => p !== this.wild && !this.o.weave.inUse(p)).sort((a, b) => score(b) - score(a))[0];
        if (worst !== undefined && score(free[0]!) < 0.7 * score(worst)) {
          this.chosen.delete(worst);
          this.o.links.drop(worst);
          this.link(free[0]!);
        }
      }
      this.tidyExtras();
      for (const p of this.o.links.open) if (this.chosen.has(p)) this.wasOpen.add(p);
    } finally {
      this.reviewing = false;
    }
  }

  close(): void {
    this.closed = true;
    this.off();
    if (this.timer !== null) (this.o.clearInterval ?? ((h) => clearInterval(h as ReturnType<typeof setInterval>)))(this.timer);
    this.timer = null;
  }

  private link(peer: string): void {
    this.chosen.add(peer);
    if (!this.o.links.has(peer)) this.o.links.connect(peer);
  }

  /** Neighbours whose link failed, or was closed by the other side (then left alone 10 minutes). */
  private tidyChosen(): void {
    const open = new Set(this.o.links.open);
    for (const p of [...this.chosen]) {
      if (this.o.weave.isMember(p)) {
        this.chosen.delete(p); // came into the room: linked as a player of it now
        if (this.wild === p) this.wild = null;
        continue;
      }
      if (open.has(p)) {
        this.wasOpen.add(p);
        continue;
      }
      if (this.o.links.has(p)) continue; // still opening
      this.chosen.delete(p);
      if (this.wild === p) this.wild = null;
      if (this.wasOpen.delete(p)) this.leftAlone.set(p, this.now() + 600_000);
    }
    for (const [p, until] of this.leftAlone) if (until <= this.now()) this.leftAlone.delete(p);
  }

  /** Links to players outside the room nobody uses: closed after a minute, the least useful first past `maxLinks`. */
  private tidyExtras(): void {
    const t = this.now();
    const others = this.o.links.open.filter((p) => !this.o.weave.isMember(p));
    for (const p of [...this.extraSince.keys()]) if (!others.includes(p)) this.extraSince.delete(p);
    const idle = others.filter((p) => !this.chosen.has(p) && !this.o.weave.inUse(p) && !this.o.anchor?.(p));
    for (const p of idle) {
      const since = this.extraSince.get(p) ?? t;
      this.extraSince.set(p, since);
      if (t - since >= 60_000) this.o.links.drop(p);
    }
    const max = this.o.maxLinks ?? 3 * this.size;
    const kept = this.o.links.open.filter((p) => !this.o.weave.isMember(p) && !this.o.anchor?.(p));
    if (kept.length <= max) return;
    // Over the limit: idle ones first, then neighbours that are not in use, never what carries.
    const order = kept.filter((p) => !this.o.weave.inUse(p)).sort((a, b) => Number(this.chosen.has(a)) - Number(this.chosen.has(b)));
    for (const p of order.slice(0, kept.length - max)) {
      this.chosen.delete(p);
      if (this.wild === p) this.wild = null;
      this.o.links.drop(p);
    }
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}
