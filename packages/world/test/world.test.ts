// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { AOIGrid, TileMap, dirTo, findPath, generateTerrain, greedyStep, stepDir } from '@mesh2play/world';

describe('dirs', () => {
  it('dirTo and stepDir agree', () => {
    for (let d = 0; d < 8; d++) {
      const [x, y] = stepDir(5, 5, d);
      expect(dirTo(5, 5, x, y)).toBe(d);
    }
    expect(dirTo(1, 1, 1, 1)).toBe(-1);
  });
});

describe('TileMap', () => {
  const map = TileMap.fromRows(['#####', '#..=#', '#.T.#', '#####']);
  it('reads the legend', () => {
    expect(map.isBlocked(0, 0)).toBe(true);
    expect(map.isBlocked(1, 1)).toBe(false);
    expect(map.isBlocked(2, 2)).toBe(true);
    expect(map.isSafe(3, 1)).toBe(true);
    expect(map.isBlocked(-1, 0)).toBe(true);
  });
  it('validates dimensions', () => {
    expect(() => new TileMap(2, 2, '...')).toThrow();
  });
});

describe('generateTerrain', () => {
  it('is deterministic and keeps towns clear', () => {
    const o = { width: 64, height: 64, seed: 3, towns: [{ x: 20, y: 20, w: 8, h: 8 }] };
    expect(generateTerrain(o).toString()).toBe(generateTerrain(o).toString());
    const m = generateTerrain(o);
    expect(m.isSafe(22, 22)).toBe(true);
    expect(m.isBlocked(0, 10)).toBe(true);
  });
});

describe('findPath', () => {
  const map = TileMap.fromRows([
    '##########',
    '#........#',
    '#.######.#',
    '#........#',
    '##########',
  ]);
  const blocked = (x: number, y: number) => map.isBlocked(x, y);

  it('finds a path around walls', () => {
    const p = findPath(1, 1, 1, 3, blocked);
    expect(p.at(-1)).toEqual([1, 3]);
    for (const [x, y] of p) expect(blocked(x, y)).toBe(false);
  });
  it('returns empty when the target is blocked', () => {
    expect(findPath(1, 1, 3, 2, blocked)).toEqual([]);
  });
  it('greedyStep dodges direct obstacles', () => {
    // SE (2,2) is blocked: must pick S (1,2).
    expect(greedyStep(1, 1, 2, 3, blocked)).toBe(4);
    // Fully walled towards the south:
    expect(greedyStep(3, 1, 3, 3, blocked)).toBe(-1);
  });
});

describe('AOIGrid', () => {
  it('finds neighbours and computes diffs', () => {
    const aoi = new AOIGrid({ cellSize: 10 });
    aoi.set(1, 5, 5, 'player');
    aoi.set(2, 12, 5);
    aoi.set(3, 100, 100);
    expect([...aoi.near(5, 5)].sort()).toEqual([1, 2]);
    expect(aoi.anyNear(15, 5, 'player')).toBe(true);
    expect(aoi.anyNear(100, 100, 'player')).toBe(false);

    const known = new Set<number>();
    expect(aoi.diff(known, 5, 5).enter.sort()).toEqual([1, 2]);
    aoi.set(2, 90, 90);
    const d = aoi.diff(known, 5, 5);
    expect(d.leave).toEqual([2]);
    expect(d.stay).toEqual([1]);
  });
  it('within filters by exact distance and tag', () => {
    const aoi = new AOIGrid({ cellSize: 4 });
    aoi.set(1, 0, 0, 'm');
    aoi.set(2, 3, 3, 'm');
    aoi.set(3, 9, 0, 'm');
    expect([...aoi.within(0, 0, 3, 'm')].sort()).toEqual([1, 2]);
  });
});

describe('VoxelWorld', () => {
  it('stores blocks in chunks, tracks changes, and round-trips a chunk through a small encoding', async () => {
    const { VoxelWorld, chunkKey, chunksAround } = await import('../src');
    const w = new VoxelWorld();
    expect(chunkKey(-1, 0, 17)).toBe('-1:0:1');
    w.set(-1, 0, 17, 3);
    w.set(5, 5, 5, 0); // air in an empty chunk: nothing stored
    expect(w.get(-1, 0, 17)).toBe(3);
    expect(w.get(-2, 0, 17)).toBe(0);
    expect(w.takeDirty()).toEqual(['-1:0:1']);
    expect(w.takeDirty()).toEqual([]);
    // A floor of stone: a few numbers, not 4096.
    for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) w.set(x, 0, z, 1);
    const runs = w.encode('0:0:0');
    expect(runs).toEqual([1, 256, 0, 3840]);
    const copy = new VoxelWorld();
    copy.decode('0:0:0', JSON.parse(JSON.stringify(runs)));
    expect(copy.get(7, 0, 9)).toBe(1);
    expect(copy.get(7, 1, 9)).toBe(0);
    expect(() => copy.decode('0:0:0', [1, 4000])).toThrow(); // not 4096 blocks
    expect(() => copy.decode('0:0:0', [70000, 4096])).toThrow();
    expect(() => w.set(0, 0, 0, 1.5)).toThrow();
    expect(chunksAround(0, 0, 0, 1)[0]).toBe('0:0:0');
    expect(chunksAround(0, 0, 0, 1)).toHaveLength(27);
  });
});

describe('examples/voxels: a block world kept by the hub', () => {
  it('a later player loads exactly what was built; nobody writes another player\'s plot or the town without standing', async () => {
    const { build } = await import('../../../examples/voxels/build');
    const r = await build();
    expect(r.same).toBe(true);
    expect(r.refused).toHaveLength(2);
  });
});

describe('AOIGrid in 3D (layers)', () => {
  it('a plane high above is not near a player on the ground; without layers, height is ignored', async () => {
    const { AOIGrid } = await import('../src');
    const sky = new AOIGrid({ cellSize: 50, layerHeight: 50 });
    sky.set(1, 0, 0, 'player', 0);        // on the ground
    sky.set(2, 10, 10, 'plane', 400);     // right above, 400 m up
    sky.set(3, 30, 20, 'plane', 40);      // low, close
    expect([...sky.near(0, 0)].sort()).toEqual([1, 3]);
    expect([...sky.within(0, 0, 100, 'plane', 0)]).toEqual([3]);
    expect([...sky.within(10, 10, 100, 'plane', 380)]).toEqual([2]);
    expect(sky.anyNear(0, 0, 'plane', 1, 400)).toBe(true);
    expect(sky.anyNear(0, 0, 'plane', 1, 900)).toBe(false);
    expect(sky.position(2)).toEqual({ x: 10, y: 10, h: 400 });
    const flat = new AOIGrid({ cellSize: 50 });
    flat.set(1, 0, 0, '', 0);
    flat.set(2, 10, 10, '', 400);
    expect([...flat.near(0, 0)].sort()).toEqual([1, 2]);
    expect([...flat.within(0, 0, 20)].sort()).toEqual([1, 2]);
    const known = new Set<number>();
    expect(sky.diff(known, 0, 0, 0).enter.sort()).toEqual([1, 3]);
    expect(sky.diff(known, 10, 10, 400)).toEqual({ enter: [2], leave: [1, 3], stay: [] });
  });
});

describe('examples/sky: height matters in 3D', () => {
  it('with layers, players on the ground do not receive planes far above them', async () => {
    const { sky } = await import('../../../examples/sky/sky');
    const r = sky();
    expect(r.flat.ana).toEqual(['ben', 'heli', 'jet-1', 'jet-2']);
    expect(r.layered.ana).toEqual(['ben', 'heli']);
    expect(r.layered['jet-1']).toEqual(['jet-2']);
  });
});

describe('AOIGrid with a huge range', () => {
  it('answers at once, finds far entities and repeats none', () => {
    const g = new AOIGrid({ cellSize: 1 });
    g.set(1, 0, 0); g.set(2, 3, 4); g.set(3, 5e6, -5e6); g.set(4, 65_536, 0); // 65,536 cells away: where cell keys repeat
    const t0 = performance.now();
    const all = [...g.within(0, 0, 1e7)];
    expect(performance.now() - t0).toBeLessThan(100);
    expect(all.sort()).toEqual([1, 2, 3, 4]);
    expect([...g.near(0, 0, 1)].sort()).toEqual([1]); // the entity 65,536 cells away is not "near"
    for (let i = 0; i < 20; i++) g.set(100 + i, 1000 + i, 1000); // enough items to take the per-cell path
    expect([...g.near(0, 0, 1)].sort()).toEqual([1]);
    expect(g.anyNear(0, 0, '', 1e8)).toBe(true);
    expect([...g.within(0, 0, NaN)]).toEqual([]);
  });
});

describe('review: long paths', () => {
  it('finds a 300-tile path in the open with the default node limit, and it is shortest', () => {
    const p = findPath(0, 0, 300, 40, () => false);
    expect(p.length).toBe(300);
    expect(p.at(-1)).toEqual([300, 40]);
    const wall = (x: number, y: number) => x === 50 && y > -20 && y < 20;
    const q = findPath(0, 0, 100, 0, wall);
    expect(q.at(-1)).toEqual([100, 0]);
    expect(findPath(0, 0, 40_000, 0, () => false)).toEqual([]);
  });
});

describe('TileMap positions inside a tile', () => {
  it('reads the tile a fractional position is in (it used to count as a wall)', () => {
    const m = TileMap.fromRows(['..', '.#']);
    expect(m.isBlocked(0.5, 0.5)).toBe(false);
    expect(m.isBlocked(1.9, 1.2)).toBe(true);
    expect(m.isBlocked(-0.1, 0)).toBe(true); // outside
    m.set(0.7, 0.2, '#');
    expect(m.get(0, 0)).toBe('#');
  });
});
