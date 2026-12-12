// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { AOIGrid, RemoteActions, SectorGrid, TileMap, dirTo, findPath, generateTerrain, greedyStep, stepDir } from '@mesh2play/world';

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

describe('SectorGrid', () => {
  const g = new SectorGrid({ width: 256, height: 256, sectorSize: 64, regionSize: 2 });
  it('locates tiles and detects crossings', () => {
    expect(g.count).toBe(16);
    expect(g.sectorOf(70, 10)).toBe(1);
    expect(g.ownerOf(0, 64, 0, 0)).toBe(1);
    expect(g.ownerOf(0, 11, 11)).toBe(0);
  });
  it('groups regions and neighbours', () => {
    expect(g.sectorsInRegion(0)).toEqual([0, 1, 4, 5]);
    expect(g.neighbors(0)).toEqual([1, 4, 5]);
  });
  it('computes ghost sectors near borders', () => {
    expect(g.ghostSectors(62, 10, 4)).toEqual([1]);
    expect(g.ghostSectors(30, 30, 4)).toEqual([]);
  });
});

describe('SectorGrid ownership', () => {
  it('does not hand an entity back and forth on a border', async () => {
    const { SectorGrid } = await import('@mesh2play/world');
    const g = new SectorGrid({ width: 512, height: 512, sectorSize: 64 });
    let owner = g.ownerOf(undefined, 63, 10);
    let handoffs = 0;
    for (let t = 0; t < 1200; t++) {
      const next = g.ownerOf(owner, 63 + (t % 3), 10, 2);
      if (next !== owner) handoffs++;
      owner = next;
    }
    expect(handoffs).toBe(0);
    expect(g.ownerOf(owner, 70, 10, 2)).toBe(1); // clearly inside: handed over once
    expect(g.ownerOf(99999, 70, 10)).toBe(1); // unknown owner: falls back to position
  });
});

describe('SectorHandoff', () => {
  it('a standby that loads the crashed host\'s handoffs ends with exactly one owner', async () => {
    const { SectorHandoff } = await import('@mesh2play/world');
    type Msg = Parameters<InstanceType<typeof SectorHandoff<number, string>>['receive']>[1];
    for (const neighbourGotIt of [true, false]) {
      const wire: { to: string; from: string; msg: Msg }[] = [];
      const mk = (name: string) => new SectorHandoff<number, string>({ send: (to, msg) => wire.push({ to, from: name, msg: structuredClone(msg) }) });
      const a = mk('A'), b = mk('B');
      a.release(7, 'B', 10, 99);
      const saved = a.save(); // the standby's copy, taken right after the release
      const first = wire.splice(0);
      let bOwns = false;
      if (neighbourGotIt) for (const m of first) for (const e of b.receive(m.from, m.msg)) if (e.type === 'adopt') bOwns = true;
      wire.length = 0; // A crashes: its packets (and B's ack) are lost
      const standby = mk('A');
      standby.load(saved); // re-sends the same handoff
      let standbyOwns = true;
      for (let round = 0; round < 3; round++)
        for (const m of wire.splice(0)) {
          const target = m.to === 'B' ? b : standby;
          for (const e of target.receive(m.from, m.msg)) {
            if (e.type === 'adopt') bOwns = true;
            if (e.type === 'released') standbyOwns = false;
          }
        }
      expect([bOwns, standbyOwns]).toEqual([true, false]);
      expect(standby.isLeaving(7)).toBe(false);
    }
  });

  it('never lets two hosts simulate the same entity, even on a lossy, duplicating network', async () => {
    const { SectorHandoff } = await import('@mesh2play/world');
    type Msg = Parameters<InstanceType<typeof SectorHandoff<number, string>>['receive']>[1];
    for (let seed = 1; seed <= 30; seed++) {
      let r = seed;
      const rand = () => ((r = (r * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
      const wire: { at: number; to: string; from: string; msg: Msg }[] = [];
      const hosts = ['A', 'B', 'C'];
      const owned = new Map<string, Map<number, number>>(hosts.map((h) => [h, new Map()]));
      const h = new Map(hosts.map((name) => [name, new SectorHandoff<number, string>({
        retryTicks: 3,
        send: (to, msg) => {
          if (rand() < 0.3) return; // lost
          const copies = rand() < 0.2 ? 2 : 1; // duplicated
          for (let k = 0; k < copies; k++) wire.push({ at: t + 1 + Math.floor(rand() * 4), to, from: name, msg: structuredClone(msg) });
        },
      })]));
      let t = 0;
      owned.get('A')!.set(1, 100); // entity 1, state = hp 100
      const simulating = () => hosts.filter((x) => owned.get(x)!.has(1) && !h.get(x)!.isLeaving(1));
      for (t = 0; t < 400; t++) {
        // the owner moves it on sometimes
        const [owner] = simulating();
        if (owner && t % 25 === 0) {
          const to = hosts[(hosts.indexOf(owner) + 1 + Math.floor(rand() * 2)) % 3]!;
          owned.get(owner)!.set(1, owned.get(owner)!.get(1)! - 1);
          h.get(owner)!.release(1, to, t, owned.get(owner)!.get(1)!, [`in${t}`]);
        }
        for (const m of wire.filter((w) => w.at === t)) {
          for (const e of h.get(m.to)!.receive(m.from, m.msg)) {
            if (e.type === 'adopt') owned.get(m.to)!.set(e.id, e.state);
            else owned.get(m.to)!.delete(e.id);
          }
        }
        for (const x of hosts) h.get(x)!.tick(t);
        expect(simulating().length).toBeLessThanOrEqual(1);
      }
      for (t = 400; t < 600; t++) {
        for (const m of wire.filter((w) => w.at === t)) for (const e of h.get(m.to)!.receive(m.from, m.msg)) {
          if (e.type === 'adopt') owned.get(m.to)!.set(e.id, e.state);
          else owned.get(m.to)!.delete(e.id);
        }
        for (const x of hosts) h.get(x)!.tick(t);
        expect(simulating().length).toBeLessThanOrEqual(1);
      }
      expect(simulating()).toHaveLength(1); // settled: exactly one owner
      expect(hosts.filter((x) => owned.get(x)!.has(1))).toHaveLength(1); // and no stale copy
      expect(owned.get(simulating()[0]!)!.get(1)).toBe(100 - 16); // state carried through every hop
    }
  });

  it('refuses unwanted entities and gives them back when the neighbour dies', async () => {
    const { SectorHandoff } = await import('@mesh2play/world');
    const sent: unknown[] = [];
    const b = new SectorHandoff<{ x: number }, never>({ send: (_to, m) => sent.push(m), accept: (_id, from) => from === 'A' });
    expect(b.receive('Z', { t: 'handoff', id: 5, seq: 1, tick: 3, state: { x: 1 }, inputs: [] })).toEqual([]);
    expect(b.receive('A', { t: 'handoff', id: 5, seq: 1, tick: 3, state: { x: 1 }, inputs: [] })[0]!.type).toBe('adopt');
    const a = new SectorHandoff<{ x: number }, never>({ send: () => {} });
    a.release(9, 'B', 10, { x: 7 });
    expect(a.isLeaving(9)).toBe(true);
    expect(a.abandon('B')).toEqual([{ id: 9, tick: 10, state: { x: 7 }, inputs: [] }]);
    expect(a.isLeaving(9)).toBe(false);
  });
});

describe('RemoteActions: hits across a border', () => {
  it('every hit lands exactly once while the monster changes hands, on a network that loses and duplicates', async () => {
    const { RemoteActions, SectorHandoff } = await import('../src');
    type Mob = { hp: number; applied: string[] };
    let seed = 3;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const queue: { at: number; to: string; from: string; msg: unknown }[] = [];
    let now = 0;
    const net = (from: string) => (to: string, msg: unknown) => {
      if (rnd() < 0.3) return; // lost
      const copies = rnd() < 0.2 ? 2 : 1; // duplicated
      for (let i = 0; i < copies; i++) queue.push({ at: now + 1 + Math.floor(rnd() * 4), to, from, msg: structuredClone(msg) });
    };
    const hosts = ['A', 'B', 'C'].map((id) => {
      const owned = new Map<number, Mob>();
      const wentTo = new Map<number, string>();
      const handoff = new SectorHandoff<Mob, never>({ send: net(id) });
      const ownerOf = (m: number): string | undefined => (owned.has(m) && !handoff.isLeaving(m) ? 'me' : wentTo.get(m) ?? (owned.has(m) ? undefined : 'A'));
      return { id, owned, wentTo, handoff, actions: new RemoteActions<{ dmg: number }>({ me: id, send: net(id), ownerOf }) };
    });
    const attacker = new RemoteActions<{ dmg: number }>({ me: 'P', send: net('P'), ownerOf: () => undefined, giveUpTicks: 60 }); // must land within 3 s, with 30% of packets lost
    hosts[0]!.owned.set(7, { hp: 10_000, applied: [] });
    const byId = (id: string) => hosts.find((h) => h.id === id);
    let sent = 0, done = 0, landed = 0;
    for (now = 0; now < 400; now++) {
      for (const m of queue.filter((q) => q.at <= now)) {
        const msg = m.msg as { t: string };
        const h = byId(m.to);
        if (m.to === 'P') { for (const e of attacker.receive(m.from, msg as never)) if (e.type === 'done' && e.applied) done++; continue; }
        if (!h) continue;
        if (msg.t.startsWith('handoff')) {
          for (const e of h.handoff.receive(m.from, msg as never)) {
            if (e.type === 'adopt') { h.owned.set(e.id, e.state); h.wentTo.delete(e.id); h.actions.adopt(e.id, e.state.applied); }
            else { h.owned.delete(e.id); h.actions.forget(e.id); }
          }
        } else {
          for (const e of h.actions.receive(m.from, msg as never)) if (e.type === 'apply') { h.owned.get(e.target)!.hp -= e.action.dmg; landed++; }
        }
      }
      queue.splice(0, queue.length, ...queue.filter((q) => q.at > now));
      // The player keeps hitting the monster, asking host A (where it first saw it).
      if (now < 300 && now % 2 === 0) { attacker.send('A', 7, { dmg: 1 }, now); sent++; }
      // The monster walks A → B → C, then back to A.
      for (const [i, h] of hosts.entries()) {
        const mob = h.owned.get(7);
        if (mob && !h.handoff.isLeaving(7) && now % 60 === 59) {
          const next = hosts[(i + 1) % 3]!.id;
          h.wentTo.set(7, next);
          h.handoff.release(7, next, now, { ...mob, applied: h.actions.carry(7) });
        }
        h.handoff.tick(now);
        h.actions.tick(now);
      }
      attacker.tick(now);
    }
    const mob = hosts.map((h) => h.owned.get(7)).find((m) => m && !hosts.some((x) => x.handoff.isLeaving(7) && x.owned.get(7) === m))!;
    expect(landed).toBe(sent);           // every hit applied, none twice
    expect(10_000 - mob.hp).toBe(sent);  // and the monster's hp says so
    expect(done).toBe(sent);             // the attacker heard back about each one
  });
});

describe('RemoteActions: who acts', () => {
  it('nobody can act in another host\'s name, and a retry of an applied action is not applied again', async () => {
    const { RemoteActions } = await import('../src');
    const sent: unknown[] = [];
    const owner = new RemoteActions<string>({ me: 'B', send: (_to, m) => sent.push(m), ownerOf: () => 'me' });
    const forged = { t: 'act' as const, uid: 'A:1', origin: 'A', target: 1, tick: 0, action: 'hit', hops: 0 };
    expect(owner.receive('EVIL', forged)).toEqual([]);           // claims to be A, comes from EVIL
    expect(owner.receive('A', forged).map((e) => e.type)).toEqual(['apply']);
    expect(owner.receive('A', forged)).toEqual([]);              // the same uid again
    expect(owner.receive('A', { ...forged, uid: 'X:9' })).toEqual([]); // a uid that is not A's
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

describe('RemoteActions on a busy entity', () => {
  it('a late retry is still recognised after thousands of other hits on the same boss', () => {
    const owner = new RemoteActions<{ dmg: number }>({ me: 'anchor', send: () => {}, ownerOf: () => 'me' });
    let applied = 0;
    const first = { t: 'act' as const, uid: 'h0:1', origin: 'h0', target: 7, tick: 0, action: { dmg: 1 }, hops: 0 };
    owner.tick(0);
    applied += owner.receive('h0', first).filter((e) => e.type === 'apply').length;
    // 3,000 hits from other players within the retry window…
    for (let i = 0; i < 3000; i++) {
      owner.tick(Math.floor(i / 30));
      const from = `h${1 + (i % 49)}`;
      applied += owner.receive(from, { t: 'act', uid: `${from}:${100 + i}`, origin: from, target: 7, tick: 0, action: { dmg: 1 }, hops: 0 }).filter((e) => e.type === 'apply').length;
    }
    // …then the first one arrives again (its ack was lost): not applied twice.
    applied += owner.receive('h0', first).filter((e) => e.type === 'apply').length;
    expect(applied).toBe(3001);
  });
});

describe('RemoteActions made mid-game', () => {
  it('actions sent before its first tick do not give up at once', () => {
    const sent: unknown[] = [];
    const a = new RemoteActions<{ dmg: number }>({ me: 'late', send: (_to, m) => sent.push(m), ownerOf: () => 'anchor' });
    a.send('anchor', 1, { dmg: 5 }, 900); // the game is at tick 900 already
    const events = a.tick(900);
    expect(events.filter((e) => e.type === 'done')).toEqual([]);
    a.tick(905);
    expect(sent.length).toBe(2); // retried, not given up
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

describe('SectorGrid bounds', () => {
  it('refuses sizes that would give no sectors, and maps NaN like the native core', () => {
    expect(() => new SectorGrid({ width: 0, height: 100 })).toThrow(RangeError);
    expect(() => new SectorGrid({ width: 100, height: 100, sectorSize: Number.NaN })).toThrow(RangeError);
    const g = new SectorGrid({ width: 100, height: 100, sectorSize: 10 });
    expect(g.sectorOf(15, 25)).toBe(21);
    expect(g.sectorOf(Number.NaN, 0)).toBe(0); // was NaN: a sector nobody owns
    expect(g.sectorOf(Infinity, -Infinity)).toBe(9);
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
