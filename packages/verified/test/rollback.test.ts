// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng, hashState } from '@mesh2play/core';
import { InputRelay, Reconciler, ReplicaStore, Replicator, RollbackSession, type RollbackSim } from '@mesh2play/verified';

/** Tiny deterministic game: each player moves -1/0/+1 per tick; touching scores. */
class DuelSim implements RollbackSim<{ pos: Record<string, number>; score: number }, number> {
  state = { pos: { a: 0, b: 10 } as Record<string, number>, score: 0 };
  snapshot() {
    return structuredClone(this.state);
  }
  restore(s: { pos: Record<string, number>; score: number }) {
    this.state = structuredClone(s);
  }
  step(inputs: Readonly<Record<string, number>>) {
    for (const p of Object.keys(inputs).sort()) this.state.pos[p]! += inputs[p]!;
    if (this.state.pos.a === this.state.pos.b) this.state.score++;
  }
}

/** Network queue with a fixed delay in ticks. */
class Wire<T> {
  private q: { at: number; msg: T }[] = [];
  constructor(private delay: number) {}
  send(now: number, msg: T) {
    this.q.push({ at: now + this.delay, msg });
  }
  receive(now: number): T[] {
    const out = this.q.filter((m) => m.at <= now).map((m) => m.msg);
    this.q = this.q.filter((m) => m.at > now);
    return out;
  }
}

describe('RollbackSession + InputRelay', () => {
  it('both clients converge to the authoritative replay despite latency', () => {
    const players = ['a', 'b'];
    const relay = new InputRelay<number>({ emptyInput: 0, lateTicks: 6 });
    players.forEach((p) => relay.join(p));
    const clients = players.map((p) => ({
      id: p,
      sim: new DuelSim(),
      rng: new Rng(p === 'a' ? 1 : 2),
      up: new Wire<{ p: string; tick: number; input: number }>(p === 'a' ? 2 : 4),
      down: new Wire<{ tick: number; inputs: Record<string, number> }>(p === 'a' ? 2 : 4),
    }));
    const sessions = clients.map((c) => new RollbackSession(c.sim, { players, local: c.id, emptyInput: 0, maxPrediction: 20 }));
    const confirmed: { tick: number; inputs: Record<string, number> }[] = [];

    for (let now = 0; now < 400; now++) {
      clients.forEach((c, i) => {
        if (now < 300) {
          const input = c.rng.pick([-1, 0, 0, 1]);
          const sent = sessions[i]!.addLocalInput(input);
          c.up.send(now, { p: c.id, ...sent });
        }
        for (const f of c.down.receive(now)) sessions[i]!.addConfirmedFrame(f.tick, f.inputs);
        if (now < 380) sessions[i]!.advance(); // afterwards just listen, so every frame arrives
      });
      for (const c of clients) for (const m of c.up.receive(now)) relay.submit(m.p, m.tick, m.input);
      for (const frame of relay.confirmDue()) {
        confirmed.push(frame);
        for (const c of clients) c.down.send(now, frame);
      }
    }
    sessions.forEach((s) => s.advance()); // apply the last corrections

    // Reference: replay the relay's confirmed frames on a fresh simulation.
    for (const [i, s] of sessions.entries()) {
      expect(s.stats.rollbacks).toBeGreaterThan(0); // latency really caused mispredictions
      expect(s.confirmedTick).toBeGreaterThanOrEqual(s.tick - 1); // everything simulated is confirmed
      const ref = new DuelSim();
      for (const f of confirmed.filter((f) => f.tick < s.tick)) ref.step(f.inputs);
      expect(hashState(clients[i]!.sim.state)).toBe(hashState(ref.state));
    }
  });

  it('local input is applied instantly (no waiting for the network)', () => {
    const sim = new DuelSim();
    const s = new RollbackSession(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });
    s.addLocalInput(1);
    s.advance();
    expect(sim.state.pos.a).toBe(1);
  });

  it('stalls when too far ahead of confirmed inputs', () => {
    const s = new RollbackSession(new DuelSim(), { players: ['a', 'b'], local: 'a', emptyInput: 0, maxPrediction: 3 });
    let ok = 0;
    for (let i = 0; i < 10; i++) {
      s.addLocalInput(0);
      if (s.advance()) ok++;
    }
    expect(ok).toBe(3); // may run at most `maxPrediction` ticks past the last confirmed one
    expect(s.stats.stalls).toBe(7);
  });

  it('ignores remote inputs a real peer cannot send (memory stays bounded)', () => {
    const s = new RollbackSession(new DuelSim(), { players: ['a', 'b'], local: 'a', emptyInput: 0 });
    for (const t of [1e9, -1, 0.5, NaN, 2 ** 60]) expect(s.addRemoteInput('b', t, 1)).toBe(false);
    for (let t = 100; t < 100_100; t++) s.addRemoteInput('b', t, 1);
    expect(s.addRemoteInput('b', 3, 1)).toBe(true);
    expect(s.addConfirmedFrame(1e9, { a: 0, b: 0 })).toBe(false);
    expect((s as unknown as { frames: Map<number, unknown> }).frames.size).toBeLessThan(10);
  });
});

describe('InputRelay', () => {
  it('does not let a late player block others and never rewrites history', () => {
    const r = new InputRelay<number>({ emptyInput: 0, lateTicks: 1 });
    r.join('a');
    r.join('b');
    expect(r.submit('a', 0, 5)).toBe(true);
    expect(r.submit('a', 0, 9)).toBe(false); // first one wins
    expect(r.submit('x', 0, 1)).toBe(false); // unknown player
    expect(r.confirmDue()).toEqual([]); // waiting for b
    expect(r.confirmDue()).toEqual([{ tick: 0, inputs: { a: 5, b: 0 } }]); // b replaced
    expect(r.submit('b', 0, 3)).toBe(false); // already confirmed
    expect(r.submit('b', 500, 3)).toBe(false); // too far ahead
  });
});

describe('Reconciler', () => {
  it('replays unacknowledged inputs over the authoritative state', () => {
    const r = new Reconciler<{ x: number }, number>({ x: 0 }, (s, d) => ({ x: s.x + d }));
    r.predict(1);
    r.predict(1);
    r.predict(1);
    expect(r.state.x).toBe(3);
    // Server processed only the first input and a wall stopped it at 0.
    r.reconcile({ x: 0 }, 0);
    expect(r.state.x).toBe(2);
    expect(r.corrections).toBe(1);
    expect(r.unacknowledged).toBe(2);
  });
});

describe('Replicator', () => {
  it('sends full spawns, field-level deltas and despawns', () => {
    const rep = new Replicator();
    const mirror = new ReplicaStore();
    const p1 = rep.build('c', 1, [[1, { x: 1, y: 1, hp: 10 }], [2, { x: 5, y: 5, hp: 3 }]])!;
    mirror.apply(p1);
    expect(p1.spawn).toHaveLength(2);
    expect(rep.build('c', 2, [[1, { x: 1, y: 1, hp: 10 }], [2, { x: 5, y: 5, hp: 3 }]])).toBeNull();
    const p3 = rep.build('c', 3, [[1, { x: 2, y: 1, hp: 10 }]])!;
    expect(p3.update).toEqual([[1, { x: 2 }]]);
    expect(p3.despawn).toEqual([2]);
    mirror.apply(p3);
    expect([...mirror.entities]).toEqual([[1, { x: 2, y: 1, hp: 10 }]]);
  });

  it('respects the bandwidth budget, closest first, and catches up later', () => {
    const rep = new Replicator({ maxUpdates: 1 });
    // Spawns share the budget too: the closest first, the other one next packet.
    expect(rep.build('c', 0, [[1, { x: 0 }, 1], [2, { x: 0 }, 50]])!.spawn!.map(([id]) => id)).toEqual([1]);
    expect(rep.build('c', 1, [[1, { x: 0 }, 1], [2, { x: 0 }, 50]])!.spawn!.map(([id]) => id)).toEqual([2]);
    const a = rep.build('c', 2, [[1, { x: 1 }, 1], [2, { x: 1 }, 50]])!;
    expect(a.update!.map(([id]) => id)).toEqual([1]);
    const b = rep.build('c', 3, [[1, { x: 1 }, 1], [2, { x: 1 }, 50]])!;
    expect(b.update!.map(([id]) => id)).toEqual([2]); // waited, now sent
  });
});

describe('Replicator in a crowd', () => {
  it('sends exactly the closest changes first and never starves far ones', () => {
    const rep = new Replicator({ maxUpdates: 10 });
    const dist = Array.from({ length: 300 }, (_, i) => ((i * 7919) % 300) / 3); // shuffled, with ties
    // A crowd walking into view is spawned 10 per packet, closest first.
    const first = rep.build('c', 0, dist.map((d, i) => [i, { v: 0 }, d] as const))!;
    expect(first.spawn).toHaveLength(10);
    for (let t = 1; t < 30; t++) rep.build('c', t, dist.map((d, i) => [i, { v: 0 }, d] as const));
    const p = rep.build('c', 30, dist.map((d, i) => [i, { v: 1 }, d] as const))!;
    const expected = dist.map((d, i) => [d, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 10).map(([, i]) => i);
    expect(p.update!.map(([id]) => id).sort((a, b) => a - b)).toEqual(expected.sort((a, b) => a - b));
    const sent = new Set(p.update!.map(([id]) => id));
    for (let t = 31; t < 70; t++) for (const [id] of rep.build('c', t, dist.map((d, i) => [i, { v: 1 }, d] as const))?.update ?? []) sent.add(id);
    expect(sent.size).toBe(300);
  });

  it('shares change detection between clients and reports removed fields', () => {
    const rep = new Replicator();
    const mirror = new ReplicaStore();
    mirror.apply(rep.build('a', 0, [[1, { hp: 5, buff: 'haste' }]])!);
    rep.build('b', 0, [[1, { hp: 5, buff: 'haste' }]]);
    const pa = rep.build('a', 1, [[1, { hp: 4 }]])!;
    const pb = rep.build('b', 1, [[1, { hp: 4 }]])!;
    expect(pa.update).toEqual([[1, { hp: 4, buff: null }]]);
    expect(pb.update).toEqual(pa.update);
    mirror.apply(pa);
    expect(mirror.entities.get(1)).toEqual({ hp: 4, buff: null });
  });
});

describe('sessions (reconnect, host change)', () => {
  it('nothing is sent between welcome and ready; a late ready of an older session is ignored', async () => {
    const { Replicator, ReplicaStore } = await import('@mesh2play/verified');
    const rep = new Replicator({ acks: true });
    const mirror = new ReplicaStore();
    const world = (hp: number): [number, { hp: number }][] => [[1, { hp }], [2, { hp: 5 }]];
    mirror.apply(rep.build('c', 1, world(10))!);
    rep.ack('c', 1);
    // Entity 2 disappears while the client is away; the client still has it.
    const first = rep.welcome('c', 5);
    expect(rep.build('c', 5, [[1, { hp: 9 }]])).toBeNull();
    const second = rep.welcome('c', 6); // it said hello twice
    rep.ready('c', first); // late answer to the first welcome: ignored
    expect(rep.build('c', 6, [[1, { hp: 9 }]])).toBeNull();
    mirror.reset(second);
    rep.ready('c', second);
    expect(mirror.apply({ tick: 4, spawn: [[7, { hp: 1 }]] }).spawned).toEqual([]); // still in flight from before: ignored
    mirror.apply(rep.build('c', 6, [[1, { hp: 9 }]])!);
    expect([...mirror.entities]).toEqual([[1, { hp: 9 }]]); // no ghost of entity 2
  });

  it('a packet older than the session is never built, so the reset mirror cannot "ack" it', async () => {
    const { Replicator, ReplicaStore } = await import('@mesh2play/verified');
    const rep = new Replicator({ acks: true });
    const mirror = new ReplicaStore();
    const from = rep.welcome('c', 5);
    mirror.reset(from); // the mirror stands at tick 4
    rep.ready('c', from);
    expect(rep.build('c', 4, [[1, { hp: 3 }]])).toBeNull(); // the host's clock was still at 4
    rep.ack('c', mirror.tick); // the client acks 4: confirms nothing
    const p = rep.build('c', 5, [[1, { hp: 3 }]])!;
    expect(p.spawn).toEqual([[1, { hp: 3 }]]); // the spawn is (re)sent
    mirror.apply(p);
    expect(mirror.entities.get(1)).toEqual({ hp: 3 });
  });
});

describe('ReplicaStore', () => {
  it('refuses malformed packets without changing anything', async () => {
    const { ReplicaStore } = await import('@mesh2play/verified');
    const m = new ReplicaStore();
    m.apply({ tick: 1, spawn: [[1, { hp: 3 }]] });
    for (const bad of [{ tick: NaN }, { tick: '2' }, { tick: 2, spawn: {} }, { tick: 2, update: [[1, JSON.parse('{"__proto__":{"hp":9}}')]] }, { tick: 2, update: [[1, { hp: NaN }]] }, { tick: 2, update: [[1, { hp: {} }]] }, { tick: 2, despawn: ['1'] }, null])
      expect(() => m.apply(bad as never)).toThrow(TypeError);
    expect(m.tick).toBe(1);
    expect(m.entities.get(1)).toEqual({ hp: 3 });
    expect(Object.getPrototypeOf(m.entities.get(1))).toBe(Object.prototype);
  });
});

describe('DeltaCodec', () => {
  const schema = { x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int', alive: 'bool', name: 'str', speed: 'f32' } as const;
  it('a crowd of moving entities takes about a third of the bytes JSON does', async () => {
    const { DeltaCodec } = await import('@mesh2play/verified');
    const codec = new DeltaCodec({ x: { step: 0.25 }, y: { step: 0.25 }, hp: 'int', dir: 'int' });
    const rng = new Rng(7);
    let json = 0, bin = 0;
    // 200 ticks of 48 entities moving, a few losing health or turning.
    for (let t = 0; t < 200; t++) {
      const update = Array.from({ length: 48 }, (_, i) => [i + 1, { x: rng.int(0, 2000) / 4, y: rng.int(0, 2000) / 4, ...(rng.chance(4000) ? { hp: rng.int(0, 100) } : {}), ...(rng.chance(3000) ? { dir: rng.int(0, 7) } : {}) }] as [number, Record<string, number>]);
      const p = { tick: 1000 + t, update };
      json += JSON.stringify(p).length;
      bin += codec.encode(p).length;
    }
    expect(json / bin).toBeGreaterThan(3.2);
  });

  it('round-trips packets, removed fields and fields outside the schema', async () => {
    const { DeltaCodec } = await import('@mesh2play/verified');
    const c = new DeltaCodec(schema);
    const p = {
      tick: 123456,
      spawn: [[7, { x: -12.25, y: 3.5, hp: 100, alive: true, name: 'Ana ñ', speed: 1.5, guild: 'Rojos', score: -42, ratio: 0.333 }]],
      update: [[3, { hp: null, x: 2000.75 }], [9_007_199_254_740_991, { alive: false }]],
      despawn: [500, 4, 99],
    } as never;
    const back = c.decode(c.encode(p));
    expect(back.tick).toBe(123456);
    expect(back.spawn).toEqual([[7, { x: -12.25, y: 3.5, hp: 100, alive: true, name: 'Ana ñ', speed: 1.5, guild: 'Rojos', score: -42, ratio: 0.333 }]]);
    expect(back.update).toEqual([[3, { hp: null, x: 2000.75 }], [9_007_199_254_740_991, { alive: false }]]);
    expect(back.despawn).toEqual([4, 99, 500]);
    expect(c.decode(c.encode({ tick: 0 }))).toEqual({ tick: 0 });
  });

  it('refuses hostile packets: NaN, Infinity, __proto__, unsafe ids, bad UTF-8', async () => {
    const { DeltaCodec } = await import('@mesh2play/verified');
    const c = new DeltaCodec({ hp: 'int', f: 'f32' });
    const hex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
    for (const h of [
      '00010001010000', // key 1: no field index 0
      '0001000104000000c07f0000', // f32 NaN
      '00010001000171040000000000f07f0000', // tagged f64 +Infinity
      '0001000100095f5f70726f746f5f5f03020000', // field named __proto__
      '0001feffffffffffff7f000000', // entity id beyond 2^53
      'ffffffffffffff7f000000', // tick beyond 2^53
      '0001000100ffffffffffffff7f0000', // string longer than the packet
      '000100010001ff050100000000', // field name that is not UTF-8
    ]) expect(() => c.decode(hex(h)), h).toThrow(RangeError);
    expect(() => c.encode({ tick: 0, spawn: [[1, { ['__proto__']: 1 }]] } as never)).toThrow();
    expect(() => c.encode({ tick: 0, spawn: [[1, { f: 1e300 }]] })).toThrow(RangeError);
    expect(() => c.encode({ tick: 0, spawn: [[1, { q: NaN }]] })).toThrow(TypeError);
    expect(() => c.encode({ tick: -1 })).toThrow(RangeError);
  });

  it('refuses values that do not fit their field', async () => {
    const { DeltaCodec } = await import('@mesh2play/verified');
    const c = new DeltaCodec(schema);
    expect(() => c.encode({ tick: 1, update: [[1, { hp: 1.5 }]] })).toThrow(TypeError);
    expect(() => c.encode({ tick: 1, update: [[1.5, { hp: 1 }]] })).toThrow(RangeError);
    expect(() => new DeltaCodec({ x: { step: 0 } })).toThrow();
  });

  it('never hangs or returns garbage on hostile bytes', async () => {
    const { DeltaCodec } = await import('@mesh2play/verified');
    const c = new DeltaCodec(schema, { maxEntities: 100 });
    const rng = new Rng(9);
    let rejected = 0;
    for (let i = 0; i < 5000; i++) {
      const b = new Uint8Array(rng.int(0, 64)).map(() => rng.int(0, 255));
      try {
        c.decode(b);
      } catch (e) {
        expect(e instanceof RangeError || e instanceof TypeError).toBe(true);
        rejected++;
      }
    }
    expect(rejected).toBeGreaterThan(4000);
    const huge = new Uint8Array([1, 0xff, 0xff, 0x03]); // tick 1, then 65535 spawns
    expect(() => c.decode(huge)).toThrow(/too many/);
  });
});

describe('Replicator on an unreliable channel (acks)', () => {
  it('converges exactly despite loss, duplication, reordering and lost acks', async () => {
    const { DeltaCodec } = await import('@mesh2play/verified');
    const codec = new DeltaCodec({ x: 'int', hp: 'int', alive: 'bool' });
    for (let seed = 1; seed <= 20; seed++) {
      const rng = new Rng(seed);
      const rep = new Replicator({ acks: true, maxUpdates: 6 });
      const mirror = new ReplicaStore();
      const world = new Map<number, { x: number; hp: number; alive: boolean; extra?: number }>();
      for (let id = 1; id <= 30; id++) world.set(id, { x: id, hp: 100, alive: true });
      const toClient: { at: number; bytes: Uint8Array }[] = [];
      const toServer: { at: number; tick: number }[] = [];
      const visibleNow = () => [...world].filter(([id]) => (id + Math.floor(Math.min(tick, 320) / 40)) % 5 !== 0); // entities come and go
      let tick = 0;
      let last: [number, { x: number; hp: number; alive: boolean; extra?: number }][] = [];
      for (; tick < 400; tick++) {
        const lossy = tick < 300;
        // The world keeps changing during the lossy part and settles afterwards (the last changes must arrive too).
        if (tick < 320) for (const e of world.values()) {
          if (rng.chance(1500)) e.x += rng.int(-2, 2);
          if (rng.chance(500)) e.hp = rng.int(0, 100);
          if (rng.chance(100)) e.alive = !e.alive; // changes once and then stays: must not be lost
          if (rng.chance(100)) e.extra = e.extra === undefined ? 1 : undefined; // fields appear and disappear
        }
        last = visibleNow().map(([id, e]) => [id, { ...e }]);
        const pkt = rep.build('c', tick, last.map(([id, e]) => [id, e] as const));
        if (pkt) {
          const copies = lossy ? (rng.chance(4000) ? 0 : rng.chance(2000) ? 2 : 1) : 1;
          for (let k = 0; k < copies; k++) toClient.push({ at: tick + (lossy ? rng.int(1, 4) : 1), bytes: codec.encode(pkt) });
        }
        for (const m of toClient.filter((m) => m.at === tick)) {
          mirror.apply(codec.decode(m.bytes));
          if (!lossy || !rng.chance(4000)) toServer.push({ at: tick + (lossy ? rng.int(1, 4) : 1), tick: mirror.tick }); // acks get lost too
        }
        for (const a of toServer.filter((a) => a.at === tick)) rep.ack('c', a.tick);
      }
      const expected = new Map(last.map(([id, e]) => [id, Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined))]));
      const got = new Map([...mirror.entities].map(([id, e]) => [id, Object.fromEntries(Object.entries(e).filter(([, v]) => v !== null))]));
      expect(got).toEqual(expected);
    }
  });
});

describe('RollbackSession with an input delay', () => {
  it('does not freeze after maxPrediction frames, alone or with another player', () => {
    for (const players of [['a'], ['a', 'b']]) {
      let v = 0;
      const s = new RollbackSession<number, number>({ snapshot: () => v, restore: (x) => void (v = x), step: (i) => void (v += i.a!) }, { players, local: 'a', emptyInput: 0, inputDelay: 10, maxPrediction: 12 });
      for (let t = 0; t < 100; t++) {
        s.addLocalInput(1);
        if (players.length > 1) s.addRemoteInput('b', t + 10, 1);
        s.advance();
      }
      expect(s.tick).toBe(100);
      expect(v).toBe(90); // ticks 0–9 empty (0), then the 90 inputs pressed
    }
  });
});

describe('review: player ids that look like object built-ins', () => {
  it('InputRelay takes "constructor" and "__proto__" as ordinary players', async () => {
    const { InputRelay } = await import('../src');
    const r = new InputRelay<number>({ emptyInput: 0 });
    for (const p of ['constructor', '__proto__', 'toString']) r.join(p);
    expect(r.submit('constructor', 0, 5)).toBe(true);
    expect(r.submit('__proto__', 0, 6)).toBe(true);
    expect(r.submit('toString', 0, 7)).toBe(true);
    const [f] = r.confirmDue();
    expect(Object.entries(f!.inputs).sort()).toEqual([['__proto__', 6], ['constructor', 5], ['toString', 7]]);
  });
});

describe('InputRelay catches up after a late tick', () => {
  // Two players send every tick on time, except that nobody sends tick 0 (as with an input delay,
  // where the first ticks are filled locally). The relay waits `lateTicks` for it once.
  const run = async () => {
    const { InputRelay } = await import('../src');
    const r = new InputRelay<number>({ emptyInput: 0, lateTicks: 5 });
    r.join('a');
    r.join('b');
    const behind: number[] = [];
    for (let clock = 1; clock <= 30; clock++) {
      if (clock > 1) for (const p of ['a', 'b']) r.submit(p, clock - 1, 1);
      r.confirmDue();
      behind.push(clock - r.nextTick); // ticks sent but not yet confirmed
    }
    return behind;
  };

  it('confirmDue confirms the backlog at once, then keeps up', async () => {
    const behind = await run();
    expect(Math.max(...behind.slice(0, 6))).toBeLessThanOrEqual(6); // waiting for tick 0
    expect(behind.slice(7)).toEqual(behind.slice(7).map(() => 0)); // then nothing waits
  });
});

describe('review: rollback, relay and replication', () => {
  it('a relay with nobody in it confirms a tick at a time (it never ended)', () => {
    const r = new InputRelay<number>({ emptyInput: 0, lateTicks: 1 });
    expect([1, 2, 3].map(() => r.confirmDue().length)).toEqual([0, 1, 1]);
  });

  it('a player that left is taken out from a tick before the last ones got from it here', () => {
    const run = (last: number) => {
      const sim = { n: 0, snapshot: () => sim.n, restore: (s: number) => void (sim.n = s), step: (i: Readonly<Record<string, number>>) => void (sim.n = (sim.n * 3 + i.a! + i.b! * 5) % 1_000_003) };
      const s = new RollbackSession<number, number>(sim, { players: ['a', 'b'], local: 'a', emptyInput: 0 });
      for (let t = 0; t < 40; t++) {
        s.addLocalInput(1);
        if (t <= last) s.addRemoteInput('b', t, 1);
        s.advance();
      }
      s.retire('b', 24);
      while (s.tick < 45) {
        s.addLocalInput(1);
        s.advance();
      }
      return sim.n;
    };
    expect(run(30)).toBe(run(23)); // this screen had six more of its inputs than the others
  });

  it('a client back after a long silence gets everything right, what changed and changed back too', () => {
    const rep = new Replicator({ acks: true }), mirror = new ReplicaStore();
    const at = (t: number, v: number, w = 0) => rep.build('c', t, [[1, { v, w }]]);
    mirror.apply(at(1, 0)!);
    rep.ack('c', 1);
    mirror.apply(at(2, 1)!); // it got this one, and then nothing for a while: not even its answer arrived
    for (let t = 3; t < 200; t++) at(t, 0, t);
    mirror.apply(at(200, 0, 200)!);
    expect(mirror.entities.get(1)).toEqual({ v: 0, w: 200 });
  });
});
