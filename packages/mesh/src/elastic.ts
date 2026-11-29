// Mesh2Play — developed by Serot.Dev — MIT License
/** Options for `ElasticSectors`. */
export interface ElasticSectorsOptions {
  width: number;
  height: number;
  /** Split a sector above this many players (default 64). */
  maxLoad?: number;
  /** Merge four siblings when together they hold fewer (default maxLoad / 4). */
  minLoad?: number;
  /** Smallest sector edge in tiles (default 16). */
  minSize?: number;
}

/** A leaf sector: `id` is its quadtree path ("" = whole world, "0213" = deep). */
export interface ElasticSector {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  load: number;
}

/** Axis-aligned area in tiles. */
export interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What every node needs to rebuild exactly the same layout. */
export interface ElasticLayout {
  /** Every split node: its id and where it was cut (absolute tiles), sorted by id. */
  cuts: [id: string, cx: number, cy: number][];
  /** Pinned areas (encounters), sorted by key. */
  pins: [key: string, area: Area][];
}

interface QNode extends ElasticSector {
  kids: QNode[] | null;
}

/**
 * Sectors that follow the players. A quadtree splits crowded areas (a city
 * siege) into smaller sectors, each with its own tribunal, and merges empty
 * ones so a quiet forest costs nothing. Thresholds use hysteresis
 * (`minLoad` < `maxLoad` / 4 by default) so borders do not flap.
 *
 * Three rules keep it safe in a real fight:
 *
 * 1. **One layout for everyone.** Nodes never see exactly the same positions
 *    at the same instant, so they must not each compute their own layout.
 *    The region's authority (its tribunal, or the hub) calls `update()` at an
 *    epoch boundary and publishes `toJSON()`; everyone else calls `load()`.
 * 2. **Encounters are never cut.** `pin('boss:dragon', area)` when a boss is
 *    pulled or a siege starts: no border will cross that area until `unpin`.
 *    Cut lines move to go around pinned areas (a sector already cut through
 *    one is re-cut at the next update). If no cut fits, that sector stays
 *    whole and slows down with `TimeDilation` instead of splitting the fight.
 * 3. **Sticky ownership.** `ownerOf(current, x, y, margin)` keeps an entity
 *    with its sector until it is clearly inside another one.
 */
export class ElasticSectors {
  private root: QNode;
  private readonly maxLoad: number;
  private readonly minLoad: number;
  private readonly minSize: number;
  private readonly pinned = new Map<string, Area>();

  constructor(private readonly o: ElasticSectorsOptions) {
    this.maxLoad = o.maxLoad ?? 64;
    this.minLoad = o.minLoad ?? Math.floor(this.maxLoad / 4);
    this.minSize = o.minSize ?? 16;
    this.root = this.node('', 0, 0, o.width, o.height);
  }

  /** Keeps `area` inside a single sector until {@link unpin}. */
  pin(key: string, area: Area): void {
    this.pinned.set(key, { ...area });
  }

  unpin(key: string): void {
    this.pinned.delete(key);
  }

  /**
   * Recomputes loads from player positions and splits/merges once.
   * Call it on the region's authority only, once per epoch; publish `toJSON()`.
   * Returns `{ split, merged }` sector ids so the mesh can migrate tribunals.
   */
  update(positions: Iterable<{ x: number; y: number }>): { split: string[]; merged: string[] } {
    const split: string[] = [];
    const merged: string[] = [];
    const visit = (n: QNode, list: { x: number; y: number }[]) => {
      n.load = list.length;
      if (n.kids && (n.load < this.minLoad || this.cutsPin(n))) {
        n.kids = null;
        merged.push(n.id);
      }
      if (!n.kids && n.load > this.maxLoad) {
        const cut = this.chooseCut(n);
        if (!cut) return;
        this.split(n, cut[0], cut[1]);
        split.push(n.id);
      }
      if (!n.kids) return;
      const parts = this.partition(n, list);
      n.kids.forEach((k, i) => visit(k, parts[i]!));
    };
    visit(this.root, [...positions]);
    return { split, merged };
  }

  /** Leaf sector containing (x, y). */
  sectorAt(x: number, y: number): ElasticSector {
    let n = this.root;
    while (n.kids) n = n.kids[this.quadrant(n, x, y)]!;
    return this.view(n);
  }

  /**
   * Sector that should own an entity at (x,y), given its current owner id.
   * The owner keeps it within `margin` tiles past its border (no ping-pong
   * handoffs on a border); if the owner no longer exists (merged or split),
   * the entity goes to the sector it stands in.
   */
  ownerOf(current: string | undefined, x: number, y: number, margin = 2): string {
    if (current !== undefined) {
      const n = this.find(current);
      if (n && !n.kids && x >= n.x - margin && x < n.x + n.w + margin && y >= n.y - margin && y < n.y + n.h + margin) return current;
    }
    return this.sectorAt(x, y).id;
  }

  /** All leaf sectors, sorted by id. */
  sectors(): ElasticSector[] {
    const out: ElasticSector[] = [];
    const walk = (n: QNode) => (n.kids ? n.kids.forEach(walk) : out.push(this.view(n)));
    walk(this.root);
    return out.sort((a, b) => (a.id < b.id ? -1 : 1));
  }

  /** The layout to publish (loads are not included: they change every tick). */
  toJSON(): ElasticLayout {
    const cuts: ElasticLayout['cuts'] = [];
    const walk = (n: QNode) => {
      if (!n.kids) return;
      cuts.push([n.id, n.kids[1]!.x, n.kids[2]!.y]);
      n.kids.forEach(walk);
    };
    walk(this.root);
    return {
      cuts: cuts.sort((a, b) => (a[0] < b[0] ? -1 : 1)),
      pins: [...this.pinned].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, a]) => [k, { ...a }]),
    };
  }

  /** Adopts a published layout exactly. Throws on a malformed one. */
  load(layout: ElasticLayout): void {
    if (layout.cuts.length > 65_536 || layout.pins.length > 4096) throw new Error('ElasticSectors: layout too large');
    const root = this.node('', 0, 0, this.o.width, this.o.height);
    const byId = new Map<string, QNode>([['', root]]);
    // Sorted by id, so a parent always comes before its children.
    for (const [id, cx, cy] of [...layout.cuts].sort((a, b) => (a[0].length - b[0].length) || (a[0] < b[0] ? -1 : 1))) {
      const n = byId.get(id);
      const fits = (c: number, lo: number, size: number) => Number.isInteger(c) && c - lo >= this.minSize && lo + size - c >= this.minSize;
      if (!n || n.kids || !fits(cx, n.x, n.w) || !fits(cy, n.y, n.h)) throw new Error(`ElasticSectors: bad cut "${id}"`);
      this.split(n, cx, cy);
      for (const k of n.kids!) byId.set(k.id, k);
    }
    this.root = root;
    const area = (a: Area) => [a?.x, a?.y, a?.w, a?.h].every((v) => typeof v === 'number' && Number.isFinite(v)) && a.w > 0 && a.h > 0;
    if (!layout.pins.every((p) => Array.isArray(p) && typeof p[0] === 'string' && area(p[1]))) throw new Error('ElasticSectors: bad pin');
    this.pinned.clear();
    for (const [k, a] of layout.pins) this.pin(k, a);
  }

  /** Numeric id for a path (for `selectTribunal`'s sector argument). */
  static numericId(path: string): number {
    let v = 1;
    for (const c of path) v = v * 4 + Number(c);
    return v;
  }

  private node(id: string, x: number, y: number, w: number, h: number): QNode {
    return { id, x, y, w, h, load: 0, kids: null };
  }

  private split(n: QNode, cx: number, cy: number): void {
    const hw = cx - n.x, hh = cy - n.y;
    n.kids = [
      this.node(n.id + '0', n.x, n.y, hw, hh),
      this.node(n.id + '1', n.x + hw, n.y, n.w - hw, hh),
      this.node(n.id + '2', n.x, n.y + hh, hw, n.h - hh),
      this.node(n.id + '3', n.x + hw, n.y + hh, n.w - hw, n.h - hh),
    ];
  }

  /** Pinned areas overlapping a node. */
  private pinsIn(n: Area): Area[] {
    return [...this.pinned.values()].filter((a) => a.x < n.x + n.w && a.x + a.w > n.x && a.y < n.y + n.h && a.y + a.h > n.y);
  }

  /** Does this node's current cut cross a pinned area? */
  private cutsPin(n: QNode): boolean {
    if (!n.kids) return false;
    const cx = n.kids[1]!.x, cy = n.kids[2]!.y;
    return this.pinsIn(n).some((a) => (a.x < cx && a.x + a.w > cx) || (a.y < cy && a.y + a.h > cy));
  }

  /**
   * Cut lines for a split: the middle, moved to the nearest pinned-area edge
   * when the middle would cross one. `null` when no cut keeps every pinned
   * area whole with both halves ≥ `minSize`.
   */
  private chooseCut(n: QNode): [number, number] | null {
    const pins = this.pinsIn(n);
    const axis = (lo: number, size: number, edges: (a: Area) => [number, number]): number | null => {
      const mid = lo + Math.floor(size / 2);
      const ok = (c: number) => c - lo >= this.minSize && lo + size - c >= this.minSize && pins.every((a) => !(edges(a)[0] < c && edges(a)[1] > c));
      const options = [mid, ...pins.flatMap(edges)].filter(ok).sort((p, q) => Math.abs(p - mid) - Math.abs(q - mid) || p - q);
      return options[0] ?? null;
    };
    const cx = axis(n.x, n.w, (a) => [a.x, a.x + a.w]);
    const cy = axis(n.y, n.h, (a) => [a.y, a.y + a.h]);
    return cx === null || cy === null ? null : [cx, cy];
  }

  private find(id: string): QNode | undefined {
    let n: QNode | undefined = this.root;
    for (const c of id) n = n?.kids?.[Number(c)];
    return n;
  }

  private view(n: QNode): ElasticSector {
    return { id: n.id, x: n.x, y: n.y, w: n.w, h: n.h, load: n.load };
  }

  private quadrant(n: QNode, x: number, y: number): number {
    const k = n.kids![0]!;
    return (x >= n.x + k.w ? 1 : 0) + (y >= n.y + k.h ? 2 : 0);
  }

  private partition(n: QNode, list: { x: number; y: number }[]): { x: number; y: number }[][] {
    const parts: { x: number; y: number }[][] = [[], [], [], []];
    for (const p of list) parts[this.quadrant(n, p.x, p.y)]!.push(p);
    return parts;
  }
}
