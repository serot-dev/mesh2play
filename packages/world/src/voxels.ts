// Mesh2Play — developed by Serot.Dev — MIT License
/** Edge of a chunk, in blocks (16 × 16 × 16 = 4096 blocks). */
export const CHUNK = 16;

/** Chunk key for block coordinates: `"cx:cy:cz"` (usable as a shared-data key and a map key). */
export function chunkKey(x: number, y: number, z: number): string {
  return `${Math.floor(x / CHUNK)}:${Math.floor(y / CHUNK)}:${Math.floor(z / CHUNK)}`;
}

/** Keys of the chunks within `radius` chunks of a block position, nearest first (what a player should load). */
export function chunksAround(x: number, y: number, z: number, radius: number): string[] {
  const [cx, cy, cz] = [Math.floor(x / CHUNK), Math.floor(y / CHUNK), Math.floor(z / CHUNK)];
  const out: [number, string][] = [];
  for (let dx = -radius; dx <= radius; dx++)
    for (let dy = -radius; dy <= radius; dy++)
      for (let dz = -radius; dz <= radius; dz++) out.push([dx * dx + dy * dy + dz * dz, `${cx + dx}:${cy + dy}:${cz + dz}`]);
  return out.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map(([, k]) => k);
}

/**
 * A block world (Minecraft-like) in chunks of 16³. Blocks are numbers 0–65535 (0 = air); your
 * game says what each one is. Chunks you change are marked dirty, so you save or send only those,
 * and `encode()` packs a chunk small enough for shared data (`hub.sharedPut`).
 *
 * @example
 * ```ts
 * const world = new VoxelWorld();
 * world.set(10, 64, -3, STONE);
 * for (const key of world.takeDirty()) await saveChunk(key, world.encode(key));  // e.g. hub.sharedPut('world:overworld', key, …)
 * world.decode(key, fromServer);                                                // load
 * ```
 */
export class VoxelWorld {
  private readonly chunks = new Map<string, Uint16Array>();
  private readonly dirty = new Set<string>();

  get(x: number, y: number, z: number): number {
    return this.chunks.get(chunkKey(x, y, z))?.[index(x, y, z)] ?? 0;
  }

  set(x: number, y: number, z: number, block: number): void {
    if (!Number.isInteger(block) || block < 0 || block > 65535) throw new Error('VoxelWorld: a block is an integer 0–65535');
    const key = chunkKey(x, y, z);
    let c = this.chunks.get(key);
    if (!c) {
      if (block === 0) return; // air in an empty chunk: nothing to store
      this.chunks.set(key, (c = new Uint16Array(CHUNK ** 3)));
    }
    const i = index(x, y, z);
    if (c[i] === block) return;
    c[i] = block;
    this.dirty.add(key);
  }

  /** Keys of the chunks changed since the last call. */
  takeDirty(): string[] {
    const out = [...this.dirty].sort();
    this.dirty.clear();
    return out;
  }

  /** Whether a chunk is loaded. */
  has(key: string): boolean {
    return this.chunks.has(key);
  }

  /** Forgets a chunk (far from every player: save it first if it is dirty). */
  unload(key: string): void {
    this.chunks.delete(key);
    this.dirty.delete(key);
  }

  /** A chunk as runs of `[block, count]` (an empty chunk is `[0, 4096]`): plain JSON, a few hundred bytes for most terrain. */
  encode(key: string): number[] {
    const c = this.chunks.get(key) ?? new Uint16Array(CHUNK ** 3);
    const out: number[] = [];
    for (let i = 0; i < c.length; ) {
      let n = 1;
      while (i + n < c.length && c[i + n] === c[i]) n++;
      out.push(c[i]!, n);
      i += n;
    }
    return out;
  }

  /** Loads a chunk from {@link encode}. Refuses anything that does not fill exactly 4096 valid blocks. */
  decode(key: string, runs: unknown): void {
    if (!/^-?\d+:-?\d+:-?\d+$/.test(key) || !Array.isArray(runs) || runs.length % 2) throw new Error('VoxelWorld: bad chunk');
    const c = new Uint16Array(CHUNK ** 3);
    let i = 0;
    for (let r = 0; r < runs.length; r += 2) {
      const [block, n] = [runs[r], runs[r + 1]];
      if (!Number.isInteger(block) || block < 0 || block > 65535 || !Number.isInteger(n) || n < 1 || i + n > c.length) throw new Error('VoxelWorld: bad chunk');
      c.fill(block, i, i + n);
      i += n;
    }
    if (i !== c.length) throw new Error('VoxelWorld: bad chunk');
    this.chunks.set(key, c);
    this.dirty.delete(key);
  }
}

const mod = (v: number) => ((v % CHUNK) + CHUNK) % CHUNK;
const index = (x: number, y: number, z: number) => (mod(y) * CHUNK + mod(z)) * CHUNK + mod(x);
