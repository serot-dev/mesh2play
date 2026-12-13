// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { generateKeyPair } from '@mesh2play/trust';
import { HubClient, createHub } from '@mesh2play/hub';
import {
  ElasticSectors, HubSignaler, type MeshNode, ModeController, ReceiptBatcher, TimeDilation, TribunalSession, buildSimMesh, chooseMode,
} from '@mesh2play/mesh';
import { linkStatsOf, pathOf } from '../src/links';

describe('MeshNode overlay', () => {
  it('gossip reaches every node of a 2000-node mesh in few hops', () => {
    const mesh = buildSimMesh({ nodes: 2000, seed: 'g' });
    mesh.run(500);
    const got = new Map<string, number>();
    for (const n of mesh.nodes) n.subscribe('news', (_d, m) => got.set(n.id, m.hops));
    mesh.nodes[1234]!.publish('news', { hello: 1 });
    mesh.run(2000);
    expect(got.size).toBe(1999);
    expect(Math.max(...got.values())).toBeLessThanOrEqual(12);
  });

  it('measures RTT and relays to 2-hop nodes', () => {
    const mesh = buildSimMesh({ nodes: 50, seed: 'r', pingEvery: 200 });
    mesh.run(1500);
    const a = mesh.nodes[10]!;
    const nb = a.neighbours()[0]!;
    expect(a.rtt(nb)).toBeGreaterThan(10);
    expect(a.rtt(nb)).toBeLessThan(400);
    const target = a.twoHop()[0]!;
    let got: unknown = null;
    mesh.byId.get(target)!.onDirect((from, d) => (got = { from, d }));
    expect(a.sendTo(target, 'offer-sdp')).toBe(true);
    mesh.run(500);
    expect(got).toEqual({ from: a.id, d: 'offer-sdp' });
  });

  it('gossip repair reaches every node with 30% packet loss', () => {
    const mesh = buildSimMesh({ nodes: 1000, seed: 'loss', lossBp: 3000, pingEvery: 200 });
    mesh.run(1500);
    const got = new Set<string>();
    for (const n of mesh.nodes) n.subscribe('x', () => got.add(n.id));
    mesh.nodes[7]!.publish('x', 1);
    mesh.run(3000);
    expect(got.size).toBe(999);
    expect(mesh.nodes.reduce((n, x) => n + x.stats.repaired, 0)).toBeGreaterThan(0);
  });

  it('drops malformed wire messages and strikes the sender', () => {
    const mesh = buildSimMesh({ nodes: 3, seed: 'bad' });
    mesh.run(100);
    const [a, b] = mesh.nodes as [MeshNode, MeshNode];
    for (const bad of [{ t: 'peers', list: 'x' }, { t: 'gossip', id: 1 }, { t: 'nope' }]) mesh.net.transport(b.id).send(a.id, bad as never);
    mesh.run(500);
    expect(a.stats.dropped).toBe(3);
    expect(a.neighbours()).not.toContain(b.id);
  });

  it('survives 30% of nodes crashing and heals through introductions', () => {
    const mesh = buildSimMesh({ nodes: 600, seed: 'c', pingEvery: 200 });
    mesh.run(1000);
    for (let i = 0; i < 600; i += 3) mesh.net.setDown(`n${i}`);
    mesh.run(1500); // dead neighbours detected and dropped
    mesh.heal();
    mesh.run(500);
    const alive = mesh.nodes.filter((n) => !mesh.net.isDown(n.id));
    const got = new Set<string>();
    for (const n of alive) n.subscribe('x', () => got.add(n.id));
    alive[0]!.publish('x', 1);
    mesh.run(2000);
    expect(got.size / (alive.length - 1)).toBeGreaterThan(0.99);
  });
});

describe('mode ladder', () => {
  it('degrades step by step', () => {
    expect(chooseMode({ players: 20, eligibleHosts: 9, hubReachable: true }).mode).toBe('tribunal');
    expect(chooseMode({ players: 3, eligibleHosts: 2, hubReachable: true }).mode).toBe('mixed');
    expect(chooseMode({ players: 2, eligibleHosts: 0, hubReachable: true }).mode).toBe('hub');
    expect(chooseMode({ players: 1, eligibleHosts: 0, hubReachable: true }).mode).toBe('solo');
    expect(chooseMode({ players: 1, eligibleHosts: 0, hubReachable: false }).mode).toBe('offline');
    expect(chooseMode({ players: 9, eligibleHosts: 5, hubReachable: false }).mode).toBe('tribunal');
  });

  it('uses hysteresis for upgrades, immediate for losing every host', () => {
    const c = new ModeController({ players: 3, eligibleHosts: 1, hubReachable: true }, 5000);
    expect(c.update({ players: 9, eligibleHosts: 4, hubReachable: true }, 0)).toBeNull();
    expect(c.update({ players: 9, eligibleHosts: 4, hubReachable: true }, 6000)?.mode).toBe('tribunal');
    expect(c.update({ players: 9, eligibleHosts: 0, hubReachable: true }, 6001)?.mode).toBe('hub');
  });
});

describe('TribunalSession failover', () => {
  it('replaces silent members with verifiable standbys', () => {
    const candidates = Array.from({ length: 12 }, (_, i) => ({ id: `node${i}`, weight: 100 }));
    const s = new TribunalSession({ sector: 7, beacon: 'b'.repeat(64), candidates }, 0);
    const [m0, m1, m2] = s.members;
    const firstStandby = s.standby[0]!;
    s.commit(100, 'root-100');
    for (let t = 0; t <= 4000; t += 500) for (const n of [m1!, m2!, ...s.standby]) s.heartbeat(n, t);
    const ev = s.check(4000);
    expect(ev).toEqual([{ failed: m0, replacement: firstStandby, resumeFrom: { tick: 100, root: 'root-100' } }]);
    expect(s.members).toContain(firstStandby);
    expect(s.standby).toHaveLength(2);
    expect(s.isLegitimate(firstStandby)).toBe(true);
    expect(s.isLegitimate(m0!)).toBe(false); // failed member can no longer sign
    const outsider = candidates.map((c) => c.id).find((id) => !s.members.includes(id) && !s.standby.includes(id))!;
    expect(s.isLegitimate(outsider)).toBe(false); // a later pick cannot jump the queue
  });
});

describe('ElasticSectors', () => {
  it('splits crowds and merges empty areas', () => {
    const e = new ElasticSectors({ width: 1024, height: 1024, maxLoad: 50 });
    const crowd = Array.from({ length: 400 }, (_, i) => ({ x: 100 + (i % 20), y: 100 + Math.floor(i / 20) }));
    for (let i = 0; i < 6; i++) e.update(crowd);
    const s = e.sectorAt(110, 110);
    expect(s.w).toBeLessThan(1024);
    expect(e.sectors().length).toBeGreaterThan(4);
    for (let i = 0; i < 6; i++) e.update([{ x: 5, y: 5 }]);
    expect(e.sectors()).toHaveLength(1);
    expect(ElasticSectors.numericId('0213')).not.toBe(ElasticSectors.numericId('213'));
  });

  it('never cuts a pinned encounter, even on the world centre line', () => {
    const e = new ElasticSectors({ width: 1024, height: 1024, maxLoad: 50 });
    const fight = Array.from({ length: 300 }, (_, i) => ({ x: 492 + (i % 40), y: 492 + Math.floor(i / 40) * 5 }));
    e.update(fight); // without a pin the fight is cut in four
    expect(new Set(fight.map((p) => e.sectorAt(p.x, p.y).id)).size).toBeGreaterThan(1);
    e.pin('boss', { x: 480, y: 480, w: 64, h: 64 });
    e.update(fight);
    expect(new Set(fight.map((p) => e.sectorAt(p.x, p.y).id)).size).toBe(1);
    expect(e.sectors().length).toBeGreaterThan(1); // the rest of the world still splits
    e.unpin('boss');
    e.update(fight);
    expect(new Set(fight.map((p) => e.sectorAt(p.x, p.y).id)).size).toBeGreaterThan(1);
  });

  it('everyone adopts one published layout', () => {
    const a = new ElasticSectors({ width: 512, height: 512, maxLoad: 20 });
    a.pin('siege', { x: 250, y: 0, w: 20, h: 40 });
    a.update(Array.from({ length: 200 }, (_, i) => ({ x: (i * 37) % 512, y: (i * 91) % 512 })));
    const b = new ElasticSectors({ width: 512, height: 512, maxLoad: 20 });
    b.load(JSON.parse(JSON.stringify(a.toJSON())));
    expect(b.toJSON()).toEqual(a.toJSON());
    expect(b.sectors().map((s) => [s.id, s.x, s.y, s.w, s.h])).toEqual(a.sectors().map((s) => [s.id, s.x, s.y, s.w, s.h]));
    expect(() => b.load({ cuts: [['', 0, 5]], pins: [] })).toThrow();
    expect(() => b.load({ cuts: [['7', 1, 1]], pins: [] })).toThrow();
    expect(() => b.load({ cuts: [], pins: [['x', { x: 0, y: 0, w: -1, h: 5 }]] })).toThrow(/pin/);
  });

  it('ownership is sticky on borders and follows merges', () => {
    const e = new ElasticSectors({ width: 256, height: 256, maxLoad: 4 });
    e.update(Array.from({ length: 20 }, (_, i) => ({ x: i * 12, y: i * 12 })));
    let owner = e.ownerOf(undefined, 127, 10);
    let handoffs = 0;
    for (let t = 0; t < 200; t++) {
      const next = e.ownerOf(owner, 128 + ((t % 3) - 1), 10, 2);
      if (next !== owner) handoffs++;
      owner = next;
    }
    expect(handoffs).toBeLessThanOrEqual(1);
    for (let i = 0; i < 4; i++) e.update([]);
    expect(e.ownerOf(owner, 128, 10)).toBe(''); // its sector merged away: goes to the one it stands in
  });
});

describe('TimeDilation', () => {
  it('slows down under load and recovers', () => {
    const d = new TimeDilation({ budgetMs: 50 });
    for (let i = 0; i < 20; i++) d.record(100);
    expect(d.speedBp).toBeLessThan(5000);
    expect(d.intervalMs).toBeGreaterThan(100);
    for (let i = 0; i < 60; i++) d.record(10);
    expect(d.speedBp).toBe(10_000);
  });

  it('ignores a single spike (GC pause) but reacts to sustained load', () => {
    const d = new TimeDilation({ budgetMs: 50 });
    for (let i = 0; i < 10; i++) d.record(10);
    d.record(400);
    expect(d.speedBp).toBe(10_000);
    for (let i = 0; i < 3; i++) d.record(120);
    expect(d.speedBp).toBeLessThan(5000);
  });

  it('follows the slowest neighbour sharing the fight', () => {
    const busy = new TimeDilation({ budgetMs: 50 });
    const calm = new TimeDilation({ budgetMs: 50 });
    for (let i = 0; i < 10; i++) {
      busy.record(100);
      calm.record(5, busy.speedBp);
    }
    expect(calm.speedBp).toBe(busy.speedBp);
    for (let i = 0; i < 40; i++) {
      busy.record(5);
      calm.record(5, busy.speedBp);
    }
    expect(calm.speedBp).toBe(10_000);
  });
});

describe('HubSignaler', () => {
  it('a fourth device is refused, and a poll that hits the limit stops and says so', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000, maxDevices: 3 });
    const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    await c.register('seats@x.dev', 'a-good-password');
    const keys = Array.from({ length: 4 }, () => generateKeyPair());
    for (const k of keys) await c.registerKey(k.secretKey, k.publicKey);
    const sig = (k: (typeof keys)[number], limits: string[] = []) => new HubSignaler({ hub: c, room: 'r', peer: k.publicKey, setTimeout: () => 0, clearTimeout: () => {}, onLimit: (code) => limits.push(code) });
    for (const k of keys.slice(0, 3)) await sig(k).start();
    await expect(sig(keys[3]!).start()).rejects.toMatchObject({ code: 'device_limit' });
  });

  it('a full room refuses a newcomer; a player whose presence lapsed and lost its place stops polling and says so', async () => {
    let t = 1_000_000;
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000, now: () => t, roomLimits: { 'duo-': 2 } });
    const player = async (n: number) => {
      const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      await c.register(`room${n}@x.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      return { c, k };
    };
    const [a, b, late] = [await player(1), await player(2), await player(3)];
    let next: (() => void) | null = null;
    const limits: string[] = [];
    const sa = new HubSignaler({ hub: a.c, room: 'duo-1', peer: a.k.publicKey, setTimeout: (fn) => (next = fn), clearTimeout: () => {}, onLimit: (code) => limits.push(code) });
    await sa.start();
    await new HubSignaler({ hub: b.c, room: 'duo-1', peer: b.k.publicKey, setTimeout: () => 0, clearTimeout: () => {} }).start();
    await expect(new HubSignaler({ hub: late.c, room: 'duo-1', peer: late.k.publicKey, setTimeout: () => 0, clearTimeout: () => {} }).start()).rejects.toMatchObject({ code: 'room_full' });
    // `a` sleeps for 61 s; meanwhile `b` stays and `late` takes the free place. `a` wakes up: refused.
    t += 61_000;
    await b.c.poll('duo-1', b.k.publicKey, 0);
    await late.c.announce('duo-1', late.k.publicKey);
    const f = next!;
    next = null;
    f();
    for (let i = 0; i < 50 && !limits.length; i++) await new Promise((r) => setTimeout(r, 5));
    expect(limits).toEqual(['room_full']);
    expect(next).toBeNull(); // no more polls
  });

  it('stop() takes the player out of the room at once: its place is free for the next one', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000, roomLimits: { 'duo-': 2 } });
    const player = async (n: number) => {
      const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      await c.register(`leave${n}@x.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      return new HubSignaler({ hub: c, room: 'duo-9', peer: k.publicKey, setTimeout: () => 0, clearTimeout: () => {} });
    };
    const [a, b, c] = [await player(1), await player(2), await player(3)];
    a.stop(); // never in the room: nothing to leave
    await a.start();
    await b.start();
    await expect(c.start()).rejects.toMatchObject({ code: 'room_full' });
    a.stop();
    for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 2));
    expect(await c.start()).toHaveLength(1); // in, next to `b`
  });

  it('backs off with jitter while the hub is down, and goes back to its pace when it answers', async () => {
    let up = false;
    const hub = {
      announce: async () => ({ peers: [] }),
      poll: async () => {
        if (!up) throw new Error('down');
        return { messages: [], cursor: 0 };
      },
    } as unknown as HubClient;
    const waits: number[] = [];
    let next: (() => void) | null = null;
    const s = new HubSignaler({ hub, room: 'r', peer: 'p', setTimeout: (fn, ms) => ((next = fn), waits.push(ms)), clearTimeout: () => {} });
    await s.start();
    const step = async () => { const f = next!; next = null; f(); for (let i = 0; i < 5; i++) await Promise.resolve(); };
    for (let i = 0; i < 8; i++) await step();
    const failing = waits.slice(1); // after the first immediate poll
    expect(failing[0]).toBeGreaterThanOrEqual(500); // not 300 ms in a loop
    expect(failing.at(-1)!).toBeGreaterThan(failing[0]!); // growing
    expect(Math.max(...failing)).toBeLessThanOrEqual(25_000);
    up = true;
    await step();
    expect(waits.at(-1)).toBe(25_000); // healthy again: the idle pace
  });

  it('reports the status once at start, on every change, and maintenance once; play resumes after it', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000, adminToken: 't'.repeat(20) });
    const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    await c.register('status@x.dev', 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    const seen: string[] = [];
    const waits: number[] = [];
    let next: (() => void) | null = null;
    const s = new HubSignaler({ hub: c, room: 'r', peer: k.publicKey, longPoll: 0, setTimeout: (fn, ms) => ((next = fn), waits.push(ms)), clearTimeout: () => {},
      onStatus: (st) => seen.push(`${st.maintenance ? 'M' : '-'}${st.notice}`) });
    await s.start();
    const step = async () => { const f = next!; next = null; f(); for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
    await step(); await step();
    expect(seen).toEqual(['-']);
    await c.adminStatus('t'.repeat(20), { notice: 'Hi all' });
    await step(); await step();
    expect(seen).toEqual(['-', '-Hi all']);
    await c.adminStatus('t'.repeat(20), { maintenance: true, message: 'brb' });
    await step(); await step(); await step();
    expect(seen).toEqual(['-', '-Hi all', 'MHi all']);
    expect(waits.at(-1)).toBe(25_000); // slow, not hammering
    await c.adminStatus('t'.repeat(20), { maintenance: false });
    await step(); await step();
    expect(seen).toEqual(['-', '-Hi all', 'MHi all', '-Hi all']);
  });

  it('start() again refreshes presence without a second poll loop, and no message is delivered twice', async () => {
    // A game calls start() every 15 s to repair links. Each call used to add a poll loop: after a
    // minute, five loops read the same messages, every offer and answer arrived several times, and
    // WebRTC handshakes broke (on a hub without long-poll, the polls also multiplied).
    let announces = 0;
    const msg = { id: 7, from: 'bob', data: JSON.stringify({ t: 'rtc', to: 'p', description: { type: 'offer', sdp: 'x' } }) };
    const hub = {
      announce: async () => (announces++, { peers: ['bob'] }),
      poll: async () => ({ messages: [msg], cursor: 7 }), // overlapping polls read the same message
    } as unknown as HubClient;
    const scheduled: (() => void)[] = [];
    const s = new HubSignaler({ hub, room: 'r', peer: 'p', setTimeout: (fn) => scheduled.push(fn), clearTimeout: () => {} });
    const got: unknown[] = [];
    s.onMessage((m) => got.push(m));
    await s.start();
    await s.start();
    await s.start();
    expect(announces).toBe(3);
    expect(scheduled).toHaveLength(1); // one loop
    await s.pollNow();
    await s.pollNow();
    expect(got).toHaveLength(1); // delivered once
    s.stop();
    await s.start(); // after stop, start polls again
    expect(scheduled).toHaveLength(2);
  });

  it('sending a signal brings a slow poll forward, so the answer is not left waiting 25 s', async () => {
    // On a hub without long-poll an idle player polls every 25 s. A newcomer's offer went out, and
    // the poll that would read the answer still slept for up to 25 s: the link gave up at 20 s and
    // the players never met.
    const hub = {
      announce: async () => ({ peers: [] }),
      poll: async () => ({ messages: [], cursor: 0 }),
      signal: async () => ({}),
    } as unknown as HubClient;
    const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
    const s = new HubSignaler({
      hub, room: 'r', peer: 'p', longPoll: 0,
      setTimeout: (fn, ms) => (timers.push({ fn, ms, cleared: false }), timers.length - 1),
      clearTimeout: (h) => { timers[h as number]!.cleared = true; },
    });
    await s.start();
    timers[0]!.cleared = true; // (used)
    timers[0]!.fn(); // the first poll runs; nothing happened yet, so the next one is the idle one
    await new Promise((r) => setTimeout(r, 0));
    expect(timers.at(-1)!.ms).toBe(25_000);
    s.send({ t: 'rtc', to: 'bob', description: { type: 'offer', sdp: 'x' } });
    const live = timers.filter((t) => !t.cleared);
    expect(live).toHaveLength(1); // still one loop
    expect(live[0]!.ms).toBe(300); // and it polls soon
    s.stop();
  });

  it('carries WebRTC signals through the HTTP hub', async () => {
    const hub = createHub({ secret: 's'.repeat(40), bcryptCost: 4, ratePerMinute: 100_000 });
    const mk = async (name: string) => {
      const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
      await c.register(`${name}@x.dev`, 'a-good-password');
      const k = generateKeyPair();
      await c.registerKey(k.secretKey, k.publicKey);
      const timers: (() => void)[] = [];
      const s = new HubSignaler({ hub: c, room: 'r1', peer: k.publicKey, setTimeout: (fn) => timers.push(fn), clearTimeout: () => {} });
      return { s, k };
    };
    const a = await mk('a'), b = await mk('b');
    await a.s.start();
    expect(await b.s.start()).toContain(a.k.publicKey);
    const got: unknown[] = [];
    a.s.onMessage((m) => got.push(m));
    b.s.send({ t: 'rtc', to: a.k.publicKey, description: { type: 'offer', sdp: 'v=0' } });
    await new Promise((r) => setTimeout(r, 20));
    expect(await a.s.pollNow()).toBe(1);
    expect(got[0]).toMatchObject({ t: 'rtc', from: b.k.publicKey, description: { type: 'offer' } });

    // Long-poll: the hub holds the request and answers as soon as a signal arrives.
    const t0 = Date.now();
    const held = a.s.pollNow(5);
    await new Promise((r) => setTimeout(r, 50));
    b.s.send({ t: 'rtc', to: a.k.publicKey, candidate: { candidate: 'c1' } });
    expect(await held).toBe(1);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(got[1]).toMatchObject({ candidate: { candidate: 'c1' } });
  });
});

describe('ReceiptBatcher', () => {
  it('aggregates receipts and reaches quorum', async () => {
    const { signBatch } = await import('@mesh2play/trust');
    const keys = [generateKeyPair(), generateKeyPair(), generateKeyPair()];
    const mk = () => new ReceiptBatcher({ members: keys.map((k) => k.publicKey), maxSize: 3, maxWaitMs: 1000 });
    const batchers = [mk(), mk(), mk()];
    const r = (i: number) => ({ kind: 'xp', player: 'p', data: { xp: i }, sector: 1, tick: i, checkpoint: 'c', value: 1 });
    for (const b of batchers) for (let i = 0; i < 2; i++) b.add(r(i), 0);
    expect(batchers[0]!.seal(500)).toBeNull();
    const sealed = batchers.map((b) => b.seal(1000)!);
    expect(new Set(sealed.map((s) => s.header.root)).size).toBe(1); // same receipts → same root
    const root = sealed[0]!.header.root;
    const sig0 = signBatch(keys[0]!.secretKey, keys[0]!.publicKey, sealed[0]!.receipts);
    const sig1 = signBatch(keys[1]!.secretKey, keys[1]!.publicKey, sealed[0]!.receipts);
    expect(batchers[0]!.addSignature(root, sig0)).toBeNull();
    expect(batchers[0]!.addSignature(root, { ...sig1, sig: sig0.sig })).toBeNull(); // forged
    const ready = batchers[0]!.addSignature(root, sig1)!;
    expect(ready.signatures).toHaveLength(2);
    expect(ready.receipts).toHaveLength(2);
  });
});

describe('PeerLinks', () => {
  it('lets the lower id start, knocks from the higher one and accepts newcomers', async () => {
    const { PeerLinks } = await import('@mesh2play/mesh');
    // In-memory signalling bus.
    const inbox = new Map<string, ((m: unknown) => void)[]>();
    const sig = (me: string) => ({
      send: (m: { to: string }) => (inbox.get(m.to) ?? []).forEach((fn) => fn({ ...m, from: me })),
      onMessage: (fn: (m: unknown) => void) => (inbox.set(me, [...(inbox.get(me) ?? []), fn]), () => {}),
    });
    const made: string[] = [];
    const fake = (me: string) => (remote: string, initiator: boolean) => {
      made.push(`${me}->${remote}:${initiator ? 'init' : 'wait'}`);
      return { kind: 'memory' as const, status: 'connecting' as const, send() {}, onMessage: () => () => {}, onStatus: () => () => {}, close() {} };
    };
    const a = new PeerLinks({ signaler: sig('a'), me: 'a', create: fake('a') });
    const b = new PeerLinks({ signaler: sig('b'), me: 'b', create: fake('b') });
    b.connectAll(['a']);            // b (higher) found a: waits and knocks
    expect(made).toEqual(['b->a:wait', 'a->b:init']); // the knock made a start the handshake
    a.connectAll(['b']);            // idempotent
    expect(made).toHaveLength(2);
    a.close();
    b.close();
  });

  it('keeps slots for links it opens, so knocking strangers cannot eclipse it', async () => {
    const { PeerLinks } = await import('@mesh2play/mesh');
    let deliver: (m: unknown) => void = () => {};
    const ch = () => ({ kind: 'memory' as const, status: 'connecting' as const, send() {}, onMessage: () => () => {}, onStatus: () => () => {}, close() {} });
    const me = new PeerLinks({ me: 'm', maxPeers: 6, reserveOutbound: 2, create: ch, signaler: { send() {}, onMessage: (fn) => ((deliver = fn), () => {}) } });
    for (let i = 0; i < 20; i++) deliver({ t: 'rtc', from: `sybil${i}` });
    me.connectAll(['honest1', 'honest2']);
    expect(me['links'].size).toBe(6); // 4 strangers + the 2 we chose
    expect(me['links'].has('honest2')).toBe(true);
  });

  it('a side that started over (network change, phone asleep) gets a new link, not the dead open one', async () => {
    // Found on the published demo: a phone that switched from mobile data to wifi gave up its link
    // and started over, but the PC still had it as open and ignored the new knock and offer.
    const { PeerLinks } = await import('@mesh2play/mesh');
    const made: string[] = [];
    const firsts: unknown[] = [];
    const chans: { status: string; closed: boolean }[] = [];
    let deliver: (m: unknown) => void = () => {};
    const create = (remote: string, initiator: boolean, first?: unknown) => {
      made.push(`${remote}:${initiator ? 'init' : 'wait'}`);
      if (first) firsts.push(first);
      const c = { kind: 'memory' as const, status: 'open' as 'open' | 'closed', closed: false, remoteSid: `old-${remote}`, send() {}, onMessage: () => () => {}, onStatus: () => () => {}, close() { c.closed = true; c.status = 'closed'; } };
      chans.push(c);
      return c;
    };
    const me = new PeerLinks({ me: 'm', create, signaler: { send() {}, onMessage: (fn) => ((deliver = fn), () => {}) } });
    me.connectAll(['z', 'a']); // m < z: m starts with z; a < m: m waits for a
    expect(me.open).toEqual(['a', 'z']);
    // A late signal of the connection the link already talks to (a knock that arrived after it
    // opened) changes nothing.
    deliver({ t: 'rtc', from: 'z', sid: 'old-z' });
    expect(made).toHaveLength(2);
    deliver({ t: 'rtc', from: 'z', sid: 'new-z' }); // z knocks from a new connection: it started over
    deliver({ t: 'rtc', from: 'a', sid: 'new-a', description: { type: 'offer', sdp: 'new' } }); // a offers again
    expect(made).toEqual(['z:init', 'a:wait', 'z:init', 'a:wait']);
    expect(chans[0]!.closed && chans[1]!.closed).toBe(true);
    expect(firsts).toEqual([{ t: 'rtc', from: 'a', sid: 'new-a', description: { type: 'offer', sdp: 'new' } }]); // the new link answers that offer
    // A candidate, or an offer to the side that starts, changes nothing.
    deliver({ t: 'rtc', from: 'a', sid: 'other', candidate: { candidate: 'x' } });
    deliver({ t: 'rtc', from: 'z', sid: 'other', description: { type: 'offer', sdp: 'odd' } });
    expect(made).toHaveLength(4);
  });

  it('frees the slot of a knock that never opens, so strangers cannot hold them for good', async () => {
    const { PeerLinks } = await import('@mesh2play/mesh');
    let deliver: (m: unknown) => void = () => {};
    const timers: (() => void)[] = [];
    const ch = () => ({ kind: 'memory' as const, status: 'connecting' as const, send() {}, onMessage: () => () => {}, onStatus: () => () => {}, close() {} });
    const me = new PeerLinks({ me: 'm', maxPeers: 6, reserveOutbound: 2, create: ch, setTimeout: (fn) => timers.push(fn), signaler: { send() {}, onMessage: (fn) => ((deliver = fn), () => {}) } });
    for (let i = 0; i < 4; i++) deliver({ t: 'rtc', from: `sybil${i}` });
    deliver({ t: 'rtc', from: 'friend' });
    expect(me['links'].has('friend')).toBe(false); // inbound slots full
    for (const t of timers.splice(0)) t(); // 20 s later: none of them opened
    deliver({ t: 'rtc', from: 'friend' });
    expect(me['links'].has('friend')).toBe(true);
  });

  it('a pair that fails to link tries again less and less often; a knock, retryNow or a new network tries at once', async () => {
    const { PeerLinks } = await import('@mesh2play/mesh');
    const clock = { t: 0 };
    const timers: (() => void)[] = [];
    let made = 0;
    let deliver: (m: unknown) => void = () => {};
    const create = () => (made++, { kind: 'memory' as const, status: 'connecting' as const, send() {}, onMessage: () => () => {}, onStatus: () => () => {}, close() {} });
    const me = new PeerLinks({ me: 'a', create, now: () => clock.t, setTimeout: (fn) => timers.push(fn), signaler: { send() {}, onMessage: (fn) => ((deliver = fn), () => {}) } });
    const fail = () => {
      for (const t of timers.splice(0)) t(); // the open timeout: it never opened
    };
    me.connectAll(['b']);
    expect(made).toBe(1);
    fail();
    me.connectAll(['b']); // at once: waits
    expect(made).toBe(1);
    const first = me.retryAt('b')!;
    expect(first).toBeGreaterThanOrEqual(15_000);
    expect(first).toBeLessThanOrEqual(18_000);
    clock.t = first;
    me.connectAll(['b']);
    expect(made).toBe(2);
    fail();
    expect(me.retryAt('b')! - clock.t).toBeGreaterThanOrEqual(30_000); // twice as long
    for (let i = 0; i < 10; i++) {
      clock.t = me.retryAt('b')!;
      me.connectAll(['b']);
      fail();
    }
    expect(me.retryAt('b')! - clock.t).toBeLessThanOrEqual(360_000); // never more than 5 min (+20 %)
    // b knocks: answered at once, waits or not.
    deliver({ t: 'rtc', from: 'b' });
    expect(made).toBe(13);
    fail();
    me.retryNow();
    me.connectAll(['b']);
    expect(made).toBe(14);
    fail();
    // A link closed on purpose (a neighbour no longer needed) is not a failure: no wait after it.
    me.retryNow();
    me.connectAll(['b']);
    expect(me.has('b')).toBe(true);
    me.drop('b');
    expect(me.has('b')).toBe(false);
    expect(me.retryAt('b')).toBeUndefined();
    made--; // (one more link made just above, for this check)
    // A new network: everyone is tried again at once.
    globalThis.dispatchEvent?.(new Event('online'));
    if (typeof globalThis.dispatchEvent === 'function') {
      me.connectAll(['b']);
      expect(made).toBe(15);
    }
    me.close();
  });
});

describe('the network a player is on (probeNat)', () => {
  const srflx = (addr: string, port: number, raddr = '0.0.0.0 rport 0') => `candidate:1 1 udp 1677729535 ${addr} ${port} typ srflx raddr ${raddr} generation 0`;
  const host = 'candidate:2 1 udp 2122260223 4a1d0b1e-1c2f.local 54321 typ host generation 0';

  it('one public port for two STUN servers is easy; two ports are hard; none means UDP is blocked', async () => {
    const { classifyNat } = await import('@mesh2play/mesh');
    expect(classifyNat([host, srflx('203.0.113.5', 41928)], 2)).toEqual({ mapping: 'easy', udp: true, ipv6: false });
    expect(classifyNat([host, srflx('203.0.113.5', 41928), srflx('203.0.113.5', 41930)], 2)).toEqual({ mapping: 'hard', udp: true, ipv6: false });
    expect(classifyNat([host], 2)).toEqual({ mapping: 'unknown', udp: false, ipv6: false });
    expect(classifyNat([srflx('203.0.113.5', 41928)], 1)).toEqual({ mapping: 'unknown', udp: true, ipv6: false }); // nothing to compare
    // IPv6 has no NAT: its address is public.
    expect(classifyNat([srflx('203.0.113.5', 41928), srflx('2001:db8::5', 50000)], 2)).toEqual({ mapping: 'easy', udp: true, ipv6: true });
    // Two network interfaces with their local address shown: two sockets, each with one port, is easy.
    expect(classifyNat([srflx('203.0.113.5', 41928, '192.168.1.5 rport 5000'), srflx('203.0.113.5', 41940, '192.168.1.6 rport 5001')], 2).mapping).toBe('easy');
    // TCP and relays are not what this measures.
    expect(classifyNat(['candidate:3 1 tcp 1518280447 203.0.113.5 9 typ srflx raddr 0.0.0.0 rport 0', 'candidate:4 1 udp 41885439 198.51.100.7 3478 typ relay raddr 0.0.0.0 rport 0'], 2).udp).toBe(false);
  });

  it('asks only the STUN servers, through a throwaway connection, once per network', async () => {
    const { probeNat } = await import('@mesh2play/mesh');
    const asked: unknown[] = [];
    let made = 0;
    class FakePc {
      onicecandidate: ((e: { candidate: { candidate: string } | null }) => void) | null = null;
      constructor(cfg: unknown) {
        made++;
        asked.push(cfg);
      }
      createDataChannel() {}
      async createOffer() {
        return { type: 'offer', sdp: '' };
      }
      async setLocalDescription() {
        setTimeout(() => {
          this.onicecandidate?.({ candidate: { candidate: srflx('203.0.113.5', 1000) } });
          this.onicecandidate?.({ candidate: { candidate: srflx('203.0.113.5', 1002) } });
          this.onicecandidate?.({ candidate: null });
        });
      }
      close() {}
    }
    const iceServers = [{ urls: ['stun:stun.a.test:3478'] }, { urls: 'stun:stun.b.test:3478' }, { urls: ['turn:turn.test:3478'], username: 'u', credential: 'c' }];
    const Impl = FakePc as unknown as typeof RTCPeerConnection;
    expect(await probeNat({ iceServers, RTCPeerConnectionImpl: Impl })).toEqual({ mapping: 'hard', udp: true, ipv6: false });
    expect(asked).toEqual([{ iceServers: [{ urls: 'stun:stun.a.test:3478' }, { urls: 'stun:stun.b.test:3478' }] }]); // never TURN
    await probeNat({ iceServers, RTCPeerConnectionImpl: Impl });
    expect(made).toBe(1); // kept
    expect(await probeNat({ iceServers: [], RTCPeerConnectionImpl: Impl })).toEqual({ mapping: 'unknown', udp: false, ipv6: false });
    expect(await probeNat({ iceServers: [{ urls: 'stun:x.test' }] })).toBeNull(); // no WebRTC here
  });
});

describe('Netplay', () => {
  it('keeps two players in sync over a lossy, laggy network', async () => {
    const { Netplay } = await import('@mesh2play/mesh');
    type In = { dx: number };
    // Deterministic toy game: positions move by the inputs.
    const game = () => {
      let st = { a: 0, b: 0, t: 0 };
      return {
        get state() { return st; },
        snapshot: () => ({ ...st }),
        restore: (s: unknown) => { st = { ...(s as typeof st) }; },
        step: (inp: Readonly<Record<string, In>>) => { st = { a: st.a + inp.a!.dx, b: st.b + inp.b!.dx * 2, t: st.t + 1 }; },
      };
    };
    // In-memory links: 3–6 frames of latency, 20% loss on the fast lane.
    let frame = 0;
    const queue: { at: number; to: string; from: string; msg: unknown }[] = [];
    const handlers = new Map<string, (from: string, msg: unknown) => void>();
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const links = (me: string, other: string) => ({
      broadcast: (msg: unknown, opts?: { reliable?: boolean }) => {
        if (opts?.reliable === false && rnd() < 0.2) return 1;
        queue.push({ at: frame + 3 + Math.floor(rnd() * 4), to: other, from: me, msg: structuredClone(msg) });
        return 1;
      },
      onMessage: (fn: (from: string, msg: unknown) => void) => (handlers.set(me, fn), () => handlers.delete(me)),
    });
    const ga = game(), gb = game();
    const pa = new Netplay<In>({ links: links('a', 'b'), me: 'a', players: ['a', 'b'], sim: ga, emptyInput: { dx: 0 } });
    const pb = new Netplay<In>({ links: links('b', 'a'), me: 'b', players: ['a', 'b'], sim: gb, emptyInput: { dx: 0 } });
    for (frame = 0; frame < 300; frame++) {
      for (const m of queue.filter((q) => q.at <= frame)) handlers.get(m.to)?.(m.from, m.msg);
      queue.splice(0, queue.length, ...queue.filter((q) => q.at > frame));
      if (frame < 240) {
        pa.tick({ dx: (frame % 7) - 3 });
        pb.tick({ dx: frame % 3 });
      } else {
        pa.tick({ dx: 0 });
        pb.tick({ dx: 0 });
      }
    }
    const done = Math.min(pa.currentTick, pb.currentTick) - 12;
    expect(done).toBeGreaterThan(200);
    // Same confirmed history on both screens.
    expect(ga.state.a).toBe(gb.state.a);
    expect(ga.state.b).toBe(gb.state.b);
    expect(pa.stats.rollbacks + pb.stats.rollbacks).toBeGreaterThan(0);
  });
});

describe('abuse resistance', () => {
  it('a flooding neighbour is throttled and then disconnected', async () => {
    const { MeshNode } = await import('@mesh2play/mesh');
    let deliver: (from: string, m: unknown) => void = () => {};
    const node = new MeshNode({ id: 'me', now: () => 0, maxPerSecond: 50, transport: { send: () => true, onMessage: (fn) => ((deliver = fn as typeof deliver), () => {}) } });
    node.addPeer('bad');
    for (let i = 0; i < 300; i++) deliver('bad', { t: 'gossip', id: `x${i}`, origin: 'bad', topic: 't', ttl: 3, hops: 0, data: i });
    expect(node.stats.received).toBe(50);
    expect(node.stats.dropped).toBe(250);
    expect(node.neighbours()).not.toContain('bad');
  });

  it('PeerLinks does not open a data link for another connection\'s signals (voice)', async () => {
    const { PeerLinks } = await import('@mesh2play/mesh');
    let push: (m: unknown) => void = () => {};
    const made: string[] = [];
    new PeerLinks({
      me: 'zzz',
      signaler: { send: () => {}, onMessage: (fn) => ((push = fn), () => {}) },
      create: (remote) => (made.push(remote), { kind: 'memory' as const, status: 'connecting' as const, send() {}, onMessage: () => () => {}, onStatus: () => () => {}, close() {} }),
    });
    push({ t: 'rtc', from: 'voice-only', ch: 'voice', hello: true });
    push({ t: 'rtc', from: 'friend' });
    expect(made).toEqual(['friend']);
  });

  it('PeerLinks refuses strangers beyond the cap and filtered peers', async () => {
    const { PeerLinks } = await import('@mesh2play/mesh');
    let push: (m: unknown) => void = () => {};
    const made: string[] = [];
    const links = new PeerLinks({
      me: 'zzz', maxPeers: 3, accept: (r) => !r.startsWith('evil'),
      signaler: { send: () => {}, onMessage: (fn) => ((push = fn), () => {}) },
      create: (remote) => (made.push(remote), { kind: 'memory' as const, status: 'connecting' as const, send() {}, onMessage: () => () => {}, onStatus: () => () => {}, close() {} }),
    });
    push({ t: 'rtc', from: 'evil-1' });
    for (let i = 0; i < 10; i++) push({ t: 'rtc', from: `p${i}` });
    expect(made).toEqual(['p0', 'p1', 'p2']);
    links.close();
  });
});

describe('peer penalties', () => {
  it('bans a neighbour that keeps sending invalid gossip, and stops the spread', async () => {
    const { MeshNode } = await import('@mesh2play/mesh');
    let now = 0;
    let deliver: (from: string, msg: unknown) => void = () => {};
    const forwarded: string[] = [];
    const node = new MeshNode({ id: 'me', now: () => now, transport: { send: (to, m) => (m.t === 'gossip' && forwarded.push(to), true), onMessage: (fn) => ((deliver = fn as typeof deliver), () => {}) } });
    node.addPeer('bad');
    node.addPeer('good');
    node.subscribe('checkpoint', (d) => typeof (d as { root?: unknown }).root === 'string'); // validator
    forwarded.length = 0;
    for (let i = 0; i < 3; i++) deliver('bad', { t: 'gossip', id: `x:${i}`, origin: 'x', topic: 'checkpoint', ttl: 5, hops: 0, data: { root: 1 } });
    expect(forwarded).toEqual([]); // invalid messages are not passed on
    expect(node.neighbours()).toEqual(['good']);
    expect(node.stats.banned).toBe(1);
    expect(node.addPeer('bad')).toBe(false); // back-off
    now = 11 * 60_000;
    expect(node.addPeer('bad')).toBe(true);
  });
});

describe('RTT cannot be faked', () => {
  it('ignores early, unsolicited or replayed pongs', async () => {
    const { MeshNode } = await import('@mesh2play/mesh');
    let now = 0;
    let deliver: (from: string, msg: unknown) => void = () => {};
    const sent: { to: string; msg: { t: string; n?: number } }[] = [];
    const node = new MeshNode({ id: 'me', now: () => now, pingEvery: 1000, transport: { send: (to, msg) => (sent.push({ to, msg }), true), onMessage: (fn) => ((deliver = fn as typeof deliver), () => {}) } });
    node.addPeer('liar');
    deliver('liar', { t: 'pong', n: 1 }); // before any ping
    expect(node.rtt('liar')).toBe(Infinity);
    node.tick();
    const ping = sent.find((m) => m.msg.t === 'ping')!.msg;
    deliver('liar', { t: 'pong', n: ping.n! + 1 }); // guessing the next number
    expect(node.rtt('liar')).toBe(Infinity);
    now = 80;
    deliver('liar', { t: 'pong', n: ping.n, at: 79 }); // forged timestamp is ignored
    expect(node.rtt('liar')).toBe(80);
    now = 81;
    deliver('liar', { t: 'pong', n: ping.n }); // replay
    expect(node.rtt('liar')).toBe(80);
  });
});

describe('signed gossip', () => {
  it('forged or squatted gossip is dropped, signed gossip flows', async () => {
    const { MeshNode, SimNetwork } = await import('@mesh2play/mesh');
    const net = new SimNetwork({ seed: 'sig' });
    const keys = [generateKeyPair(), generateKeyPair(), generateKeyPair()];
    const nodes = keys.map((k) => new MeshNode({ id: k.publicKey, identity: k, requireSigned: true, transport: net.transport(k.publicKey), now: () => net.now }));
    nodes[0]!.addPeer(keys[1]!.publicKey); nodes[1]!.addPeer(keys[0]!.publicKey);
    nodes[1]!.addPeer(keys[2]!.publicKey); nodes[2]!.addPeer(keys[1]!.publicKey);
    const got: unknown[] = [];
    nodes[2]!.subscribe('cp', (d) => got.push(d));
    // An attacker neighbour pre-sends a fake copy of node 0's next message id.
    const evil = net.transport('evil');
    evil.send(keys[1]!.publicKey, { t: 'gossip', id: `${keys[0]!.publicKey}:1`, origin: keys[0]!.publicKey, topic: 'cp', ttl: 5, hops: 0, data: 'fake' });
    net.runUntil(100);
    nodes[0]!.publish('cp', 'real');
    net.runUntil(500);
    expect(got).toEqual(['real']);
    expect(nodes[1]!.stats.dropped).toBe(1);
  });
});

describe('TimeDilation with bad measurements', () => {
  it('a NaN, negative or infinite cost is ignored, and window 0 works', () => {
    const d = new TimeDilation({ budgetMs: 50, window: 0 });
    for (const c of [NaN, -5, Infinity, 40, 200]) d.record(c);
    expect(Number.isFinite(d.speedBp) && Number.isFinite(d.intervalMs)).toBe(true);
    expect(() => new TimeDilation({ budgetMs: 0 })).toThrow();
  });
});

describe('review: penalties fade', () => {
  it('an honest neighbour relaying a bad message now and then is never banned', async () => {
    const { MeshNode } = await import('@mesh2play/mesh');
    let now = 0;
    let deliver: (from: string, msg: unknown) => void = () => {};
    const node = new MeshNode({ id: 'me', now: () => now, transport: { send: () => true, onMessage: (fn) => ((deliver = fn as typeof deliver), () => {}) } });
    node.addPeer('relay');
    node.subscribe('checkpoint', (d) => typeof (d as { root?: unknown }).root === 'string');
    for (let i = 0; i < 12; i++) {
      deliver('relay', { t: 'gossip', id: `x:${i}`, origin: 'x', topic: 'checkpoint', ttl: 5, hops: 0, data: { root: 1 } });
      now += 15 * 60_000; // one bad relay every quarter of an hour, for three hours
    }
    expect(node.stats.banned).toBe(0);
    expect(node.neighbours()).toEqual(['relay']);
  });
});

describe('Netplay input checks', () => {
  it('an input that fails isInput is ignored, as if it had not arrived', async () => {
    const { Netplay } = await import('@mesh2play/mesh');
    type In = { dx: number };
    const seen: unknown[] = [];
    let st = 0;
    const sim = {
      snapshot: () => st,
      restore: (s: unknown) => { st = s as number; },
      step: (inp: Readonly<Record<string, In>>) => { seen.push(inp.b); st += inp.b!.dx; },
    };
    let deliver: (from: string, msg: unknown) => void = () => {};
    const links = { broadcast: () => 1, onMessage: (fn: (from: string, msg: unknown) => void) => ((deliver = fn), () => {}) };
    const isIn = (v: unknown): v is In => !!v && typeof (v as In).dx === 'number' && Number.isFinite((v as In).dx);
    const p = new Netplay<In>({ links, me: 'a', players: ['a', 'b'], sim, emptyInput: { dx: 0 }, isInput: isIn, dropAfter: 0 });
    deliver('b', { t: 'm2p.np', m: 'match', i: [[2, { dx: 'boom' }], [3, null], [4, { dx: 1 }]] });
    for (let i = 0; i < 6; i++) p.tick({ dx: 0 });
    expect(seen.every((x) => isIn(x))).toBe(true); // the garbage never reached step()
    expect(st).toBeGreaterThanOrEqual(1); // the good input counted (later ticks may predict it again)
  });
});

describe('how a direct link goes (PeerLinks.path)', () => {
  const report = (entries: Record<string, unknown>[]) => new Map(entries.map((e) => [e.id as string, e])) as unknown as RTCStatsReport;
  const cand = (id: string, candidateType: string) => ({ id, type: 'local-candidate', candidateType });
  it('reads the selected pair: TURN if either side is a relay, internet if found through STUN, else the local network', () => {
    const pair = (l: string, r: string) => [{ id: 'T', type: 'transport', selectedCandidatePairId: 'P' }, { id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R' }, cand('L', l), cand('R', r)];
    expect(pathOf(report(pair('host', 'relay')))).toBe('turn');
    expect(pathOf(report(pair('srflx', 'host')))).toBe('public');
    expect(pathOf(report(pair('host', 'prflx')))).toBe('public');
    expect(pathOf(report(pair('host', 'host')))).toBe('local');
  });
  it('without a transport entry (Firefox), the nominated pair that succeeded; nothing chosen yet: unknown', () => {
    const r = [{ id: 'X', type: 'candidate-pair', nominated: false, state: 'failed', localCandidateId: 'A', remoteCandidateId: 'B' }, { id: 'P', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'L', remoteCandidateId: 'R' }, cand('A', 'relay'), cand('B', 'relay'), cand('L', 'host'), cand('R', 'srflx')];
    expect(pathOf(report(r))).toBe('public');
    expect(pathOf(report([cand('L', 'host')]))).toBeUndefined();
  });
  it('stats: the round trip in ms, and how a relayed player reaches its TURN server', () => {
    const r = [{ id: 'T', type: 'transport', selectedCandidatePairId: 'P' }, { id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R', currentRoundTripTime: 0.0234 }, { ...cand('L', 'relay'), relayProtocol: 'tcp' }, cand('R', 'host')];
    expect(linkStatsOf(report(r))).toEqual({ path: 'turn', rtt: 23, relay: 'tcp' });
    expect(linkStatsOf(report(r.slice(0, 2).concat([cand('L', 'host'), cand('R', 'host')])))).toEqual({ path: 'local', rtt: 23 });
  });
});

describe('HubSignaler.setInfo', () => {
  it('sends the note with the presence, for the staff only; a note out of format is ignored', async () => {
    let t = 1_000_000;
    const hub = createHub({ secret: 's'.repeat(40), adminToken: 'adm', bcryptCost: 4, ratePerMinute: 100_000, now: () => t });
    const c = new HubClient({ url: 'http://hub', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    await c.register('info@test.dev', 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    const sig = new HubSignaler({ hub: c, room: 'r', peer: k.publicKey, setTimeout: () => 0, clearTimeout: () => {} });
    const note = async () => (await c.adminOnline('adm')).players[0]?.info;
    sig.setInfo('d=m;r=host;l=1');
    await sig.start();
    expect(await note()).toBe('d=m;r=host;l=1');
    sig.setInfo('<img src=x>');
    t += 31_000;
    await sig.pollNow();
    expect(await note()).toBe('d=m;r=host;l=1'); // the bad one never left the player
    sig.setInfo('d=m;r=client;l=1');
    t += 31_000;
    await sig.pollNow(); // polls carry it too, with the presence they refresh
    expect(await note()).toBe('d=m;r=client;l=1');
    sig.stop();
  });
});

describe('HubSignaler after a limit', () => {
  it('start() after a limit polls again (it announced, but the loop stayed marked as running and never polled)', async () => {
    let polls = 0, fail = true;
    const timers: (() => void)[] = [];
    const hub = {
      announce: async () => ({ peers: [] }),
      leave: async () => ({}),
      poll: async () => {
        polls++;
        if (fail) throw Object.assign(new Error('full'), { code: 'room_full' });
        return { messages: [], cursor: 0 };
      },
    };
    const limits: string[] = [];
    const sig = new HubSignaler({ hub: hub as never, room: 'r', peer: 'p', setTimeout: (fn) => (timers.push(fn), 0), clearTimeout: () => {}, onLimit: (c) => limits.push(c) });
    await sig.start();
    await timers.shift()!();
    expect(limits).toEqual(['room_full']);
    fail = false;
    await sig.start(); // the player retries
    expect(timers.length).toBe(1); // a new poll is scheduled
    await timers.shift()!();
    expect(polls).toBe(2);
    sig.stop();
  });
});
