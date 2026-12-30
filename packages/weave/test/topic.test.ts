// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { publicKeyOf, signValue, verifyValue, type KeyPair } from '@mesh2play/proof';
import { DualTopic, TOPIC_TAG, Topic, type DualTopicOptions, type TopicOptions, type TopicRoots, type TopicValue } from '../src';

const SEEDS = (process.env.TOPIC_SEEDS ?? '1,2,3,4,5').split(',').map(Number);

/** Device keys from a seed: the same players, the same tree, every run. */
function keysOf(seed: number, n: number): Map<string, KeyPair> {
  const rng = new Rng(seed);
  return new Map(
    [...Array(n).keys()].map((i) => {
      const secretKey = [...Array(32)].map(() => rng.int(0, 255).toString(16).padStart(2, '0')).join('');
      return [i === 0 ? 'root' : `p${i}`, { secretKey, publicKey: publicKeyOf(secretKey) }] as const;
    }),
  );
}

/**
 * Players on a test network: a link opens 60 ms after either side asks for it, a message takes
 * 20 ms, and a player reaches only those it has a link with. Each one's neighbours are its nearest
 * few on a map (they are asked first for a place).
 */
class Net {
  t = 0;
  readonly rng = new Rng(3);
  q: { at: number; from: string; to: string; msg: unknown }[] = [];
  readonly asks = new Map<string, Map<string, number>>();
  readonly trees = new Map<string, Topic<unknown, TopicValue> | DualTopic<unknown, TopicValue>>();
  /** What each player sends goes through this first (a liar changes it). */
  readonly tamper = new Map<string, (to: string, msg: Record<string, unknown>) => void>();
  readonly places = new Map<string, [number, number]>();
  /** How long a message takes from one player to another (ms). */
  lat: (from: string, to: string) => number = () => 20;
  sent = 0;
  /** Signatures being checked away from the page's thread: answered on the next step (`later`). */
  readonly checking: (() => void)[] = [];
  later = (p: string, v: unknown, s: string) => ({ then: (ok: (x: boolean) => void) => void this.checking.push(() => ok(verifyValue(p, v, s))) }) as unknown as Promise<boolean>;
  linked(a: string, b: string): boolean {
    const since = Math.min(this.asks.get(a)?.get(b) ?? Infinity, this.asks.get(b)?.get(a) ?? Infinity);
    return this.trees.has(a) && this.trees.has(b) && this.t - since >= 60;
  }
  near(id: string, n = 8): string[] {
    const [x, y] = this.places.get(id)!;
    return [...this.places].filter(([o]) => o !== id && this.trees.has(o)).sort((a, b) => Math.hypot(a[1][0] - x, a[1][1] - y) - Math.hypot(b[1][0] - x, b[1][1] - y)).slice(0, n).map(([o]) => o);
  }
  add<D, V extends TopicValue = number>(id: string, o: Omit<TopicOptions, 'me' | 'links' | 'now' | 'near'> & { alone?: boolean }): Topic<D, V> {
    return this.make(id, o, false) as Topic<D, V>;
  }
  /** Through two trees (`DualTopic`). */
  dual<D, V extends TopicValue = number>(id: string, o: Omit<DualTopicOptions, 'me' | 'links' | 'now' | 'near'>): DualTopic<D, V> {
    return this.make(id, o, true) as DualTopic<D, V>;
  }
  private make<D, V extends TopicValue>(id: string, o: Omit<TopicOptions, 'me' | 'links' | 'now' | 'near'> & { alone?: boolean }, dual: boolean): Topic<D, V> | DualTopic<D, V> {
    const asks = new Map<string, number>();
    this.asks.set(id, asks);
    if (!this.places.has(id)) this.places.set(id, [this.rng.float() * 1000, this.rng.float() * 1000]);
    // Its neighbours on the map are linked from the start.
    const nearby = o.alone ? [] : this.near(id);
    for (const p of nearby) asks.set(p, -1000);
    const tree = new (dual ? DualTopic : Topic)<D, V>({
      ...o, me: id, now: () => this.t, ...(o.alone ? {} : { near: () => nearby.filter((p) => this.trees.has(p)) }),
      links: {
        send: (to, msg) => {
          if (!this.linked(id, to)) return false;
          this.sent++;
          const m = structuredClone(msg) as Record<string, unknown>;
          this.tamper.get(id)?.(to, m);
          this.q.push({ at: this.t + this.lat(id, to), from: id, to, msg: m });
          return true;
        },
        connect: (p) => void (asks.has(p) || asks.set(p, this.t)),
        release: () => {}, // links stay (the areas may use them)
      },
    });
    this.trees.set(id, tree as unknown as Topic<unknown, TopicValue>);
    return tree;
  }
  remove(id: string): void {
    this.trees.get(id)?.leave();
    this.trees.delete(id);
    // Their links close: each player that had one hears of it.
    for (const t of this.trees.values()) t.gone(id);
  }
  /** Its network goes without a word: nobody hears its links close (they find out by its silence). */
  vanish(id: string): void {
    this.trees.delete(id);
  }
  run(ms: number): void {
    const end = this.t + ms;
    while (this.t < end) {
      this.t += 10;
      for (const answer of this.checking.splice(0)) answer();
      const due = this.q.filter((m) => m.at <= this.t);
      this.q = this.q.filter((m) => m.at > this.t);
      for (const m of due) this.trees.get(m.to)?.receive(m.from, m.msg);
      if (this.t % 100 === 0) for (const tr of this.trees.values()) tr.tick();
    }
  }
}

describe('Topic: a tree for what many follow', () => {
  it('2000 players: each gets what the root publishes, the tree stays shallow, and nobody but a few links with the root', () => {
    const net = new Net();
    net.add<number, number>('root', { name: 'boss', root: 'root' });
    const got = new Map<string, number>();
    for (let i = 0; i < 2000; i++) {
      const id = `p${i}`;
      // A third are phones: they only receive.
      const t = net.add<number, number>(id, { name: 'boss', root: 'root', fanout: i % 3 === 0 ? 0 : 8 });
      t.onData((d) => got.set(id, d));
    }
    net.run(15_000);
    const trees = [...net.trees.entries()].filter(([id]) => id !== 'root');
    expect(trees.every(([, t]) => t.parent !== null)).toBe(true);
    expect(Math.max(...trees.map(([, t]) => t.depth))).toBeLessThanOrEqual(6);
    expect(net.trees.get('root')!.children.length).toBeLessThanOrEqual(8);
    expect(net.trees.get('root')!.size).toBe(2001);
    expect(trees.filter(([id]) => Number(id.slice(1)) % 3 === 0).every(([, t]) => t.children.length === 0)).toBe(true);
    (net.trees.get('root') as Topic<number, number>).publish(42);
    net.run(500);
    expect(got.size).toBe(2000);
    expect([...got.values()].every((v) => v === 42)).toBe(true);
  }, 60_000);

  /**
   * Players on two continents (10 ms one way within one, 60 ms across; the root on the first), each
   * placed at random in the game, so its neighbours are on either; the Netmap's round trips a fifth
   * off either way. With `options`, what to add.
   */
  const continents = (seed: number) => {
    const net = new Net();
    const rng = new Rng(seed);
    const where = new Map<string, number>([['root', 0]]);
    net.lat = (a, b) => (where.get(a) === where.get(b) ? 10 : 60);
    const off = new Map<string, number>();
    const distance = (a: string, b: string) => {
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (!off.has(k)) off.set(k, 0.8 + 0.4 * rng.float());
      return 2 * net.lat(a, b) * off.get(k)!;
    };
    const place = (id: string) => where.set(id, rng.float() < 0.5 ? 0 : 1);
    const parents = () => new Map([...net.trees].map(([id, t]) => [id, t.parent]));
    const changed = (a: Map<string, string | null>, b: Map<string, string | null>) => [...b].filter(([id, p]) => a.has(id) && a.get(id) !== p).length;
    return { net, where, distance, place, parents, changed };
  };

  it('trees by latency (`distance`): on two continents, players move under parents with room that bring what the root publishes sooner; once settled, the tree stays', () => {
    const run = (byLatency: boolean) => {
      const { net, distance, place, parents, changed } = continents(11);
      const options = { name: 'boss', root: 'root', ...(byLatency ? { distance } : {}) };
      const root = net.add<number>('root', options);
      const at = new Map<string, Map<number, number>>();
      for (let i = 0; i < 400; i++) {
        const id = `p${i}`;
        place(id);
        at.set(id, new Map());
        net.add<number>(id, options).onData((k) => at.get(id)!.set(k, net.t));
        net.run(50);
      }
      net.run(5000);
      const placed = parents();
      net.run(115_000);
      const settled = parents();
      const sentAt: number[] = [];
      for (let k = 0; k < 50; k++) {
        sentAt.push(net.t);
        root.publish(k);
        net.run(200);
      }
      net.run(50_000);
      const all: number[] = [];
      for (const got of at.values()) for (let k = 0; k < 50; k++) if (got.has(k)) all.push(got.get(k)! - sentAt[k]!);
      all.sort((x, y) => x - y);
      const q = (f: number) => all[Math.min(all.length - 1, Math.floor(all.length * f))]!;
      return { got: all.length / (400 * 50), mean: all.reduce((a, b) => a + b, 0) / all.length, p95: q(0.95), max: q(1), moves: changed(placed, settled), after: changed(settled, parents()) };
    };
    const plain = run(false), near = run(true);
    expect(plain.got).toBe(1);
    expect(near.got).toBe(1);
    // Those that crossed the ocean twice (or more) cross it once now.
    expect(plain.p95).toBeGreaterThanOrEqual(120);
    expect(near.p95).toBeLessThanOrEqual(90);
    expect(near.max).toBeLessThanOrEqual(100);
    expect(near.mean).toBeLessThan(plain.mean * 0.9);
    // A few moved (one in seven), then almost nobody in the next minute.
    expect(plain.moves).toBe(0);
    expect(near.moves).toBeGreaterThan(10);
    expect(near.moves).toBeLessThan(80);
    expect(near.after).toBeLessThanOrEqual(2);
  }, 120_000);

  it('trees by latency: while players move, every message still reaches everyone once and in order, and every total counts once; two trees too', () => {
    for (const dual of [false, true]) {
      const { net, distance, place, parents, changed } = continents(5);
      const options = { name: 'boss', root: 'root', ordered: true, distance };
      const make = (id: string) => (dual ? net.dual<number>(id, options) : net.add<number>(id, options));
      const root = make('root');
      let total = 0;
      root.onTotal((t) => (total = t));
      const got = new Map<string, number[]>();
      const players: (Topic<number> | DualTopic<number>)[] = [];
      for (let i = 0; i < 200; i++) {
        const id = `p${i}`;
        place(id);
        got.set(id, []);
        const t = make(id);
        t.onData((k) => got.get(id)!.push(k));
        players.push(t);
        net.run(50);
      }
      net.run(5000);
      const placed = parents();
      // Through the minute and a half the moves take: a message every 200 ms, a hit from each player every second.
      let k = 0, added = 0;
      for (let s = 0; s < 90; s++) {
        for (let i = 0; i < 5; i++) {
          root.publish(k++);
          net.run(200);
        }
        for (const p of players) p.add(1);
        added += players.length;
      }
      net.run(10_000);
      expect(changed(placed, parents()), `dual ${dual}`).toBeGreaterThan(5);
      expect(total, `dual ${dual}`).toBe(added);
      // Each player: every message from the first it got on, once and in order.
      for (const [id, list] of got) expect(list, `${id} dual ${dual}`).toEqual([...Array(k - list[0]!).keys()].map((x) => x + list[0]!));
      expect(Math.max(...[...got.values()].map((l) => l[0]!)), `dual ${dual}`).toBeLessThanOrEqual(30);
    }
  }, 120_000);

  it('trees by latency: nobody links with anyone on another\'s word: a player that makes up searches or offers for a victim gets nobody to call it', () => {
    const { net, where, distance, place } = continents(7);
    const options = { name: 'boss', root: 'root', distance };
    net.add<number>('root', options);
    for (let i = 0; i < 60; i++) {
      place(`p${i}`);
      net.add<number>(`p${i}`, options);
      net.run(50);
    }
    // One outside the tree, that nobody has a reason to link with.
    where.set('victim', 0);
    net.run(4000);
    const calls = () => [...net.asks].filter(([, to]) => to.has('victim')).map(([id]) => id);
    const send = (from: string, to: string, body: Record<string, unknown>) => net.trees.get(to)!.receive(from, { t: TOPIC_TAG, n: 'boss', ...body });
    const kids = (id: string) => [...net.trees].filter(([, t]) => t.parent === id).map(([k]) => k);
    const liar = [...net.trees.keys()].find((id) => id !== 'root' && kids(id).length > 0 && net.trees.get(id)!.parent === 'root')!;
    // Searches for the victim, up and down; offers of a place under it, to its parent, its children and strangers.
    for (let k = 0; k < 20; k++) {
      send(liar, 'root', { k: 'f', m: 'victim', b: 1000, u: 1, h: 1, v: [] });
      for (const c of kids(liar)) send(liar, c, { k: 'f', m: 'victim', b: 1000, h: 2, v: [liar] });
      send(liar, 'root', { k: 'n', x: 'victim', dl: 0, v: ['p1'], u: 1 });
      for (const id of net.trees.keys()) if (id !== liar) send(liar, id, { k: 'n', x: 'victim', dl: 0, v: [id] });
      net.run(200);
    }
    expect(calls()).toEqual([]);
    // Not even one that looks for a nearer place takes an offer that did not come from its parent.
    const looking = [...net.trees.keys()].filter((id) => id !== 'root' && id !== liar && net.trees.get(id)!.parent !== liar);
    for (const id of looking) {
      (net.trees.get(id) as unknown as { finding: unknown }).finding = { at: net.t, bound: 1000 };
      send(liar, id, { k: 'n', x: 'victim', dl: 0, v: [id] });
    }
    net.run(500);
    expect(calls()).toEqual([]);
  });

  it('what the players add goes up: the root hears every hit, each once, from a few', () => {
    const net = new Net();
    const root = net.add<never>('root', { name: 'boss', root: 'root' });
    let total = 0;
    let fromEach = 0;
    root.onTotal((sum, added) => {
      total = sum;
      for (const n of added.values()) fromEach += n;
    });
    const ids = [...Array(500).keys()].map((i) => `p${i}`);
    for (const id of ids) net.add<never, number>(id, { name: 'boss', root: 'root' });
    net.run(8000);
    const sent = net.sent;
    // Every player hits ten times in two seconds.
    for (let k = 0; k < 10; k++) {
      for (const id of ids) net.trees.get(id)!.add(3);
      net.run(200);
    }
    net.run(2000);
    expect(total).toBe(500 * 10 * 3);
    expect(fromEach).toBe(total);
    expect(ids.every((id) => root.totalOf(id) === 30)).toBe(true);
    expect(root.children.length).toBeLessThanOrEqual(8);
    // About one message up a player per quarter second: not one per hit.
    expect((net.sent - sent) / 500 / 4).toBeLessThan(12);
  }, 60_000);

  it('values: each player sets its own, combined on the way, so the root counts who is where at every moment, nobody twice', () => {
    const net = new Net();
    type Map = Record<string, number>;
    const root = net.add<never, Map>('root', { name: 'map', root: 'root', upMs: 500 });
    let last: Map = {};
    root.onValue((m) => (last = m));
    for (let i = 0; i < 300; i++) net.add<never, Map>(`p${i}`, { name: 'map', root: 'root', upMs: 500 });
    root.set({ a: 1 });
    for (let i = 0; i < 300; i++) net.trees.get(`p${i}`)!.set({ [i < 100 ? 'a' : 'b']: 1 });
    net.run(10_000);
    expect(last).toEqual({ a: 101, b: 200 });
    // 50 walk from b to a: the count follows.
    for (let i = 100; i < 150; i++) net.trees.get(`p${i}`)!.set({ a: 1 });
    net.run(4000);
    expect(last).toEqual({ a: 151, b: 150 });
    // The largest instead of the sum: the highest level anyone has.
    const top = new Net();
    let best = 0;
    top.add<never>('root', { name: 'lvl', root: 'root', reduce: 'max' }).onValue((v) => (best = v));
    for (let i = 0; i < 100; i++) top.add<never>(`p${i}`, { name: 'lvl', root: 'root', reduce: 'max' }).set(i === 57 ? 99 : i % 10);
    top.run(6000);
    expect(best).toBe(99);
  }, 60_000);

  it('players that leave are replaced: their children find a new place, keep what they had not sent up yet, and still get what the root publishes', () => {
    const net = new Net();
    const root = net.add<number, number>('root', { name: 'boss', root: 'root' });
    const got = new Map<string, number>();
    for (let i = 0; i < 400; i++) net.add<number, number>(`p${i}`, { name: 'boss', root: 'root' }).onData((d) => got.set(`p${i}`, d));
    net.run(8000);
    // One of the root's children and 39 others go at once.
    const gone = [root.children[0]!, ...[...Array(39).keys()].map((i) => `p${i * 10 + 3}`)];
    for (const id of new Set(gone)) {
      net.remove(id);
      got.delete(id);
    }
    // Everyone hits once at once, those just left without a parent too: what was not sent up yet waits.
    let total = 0;
    root.onTotal((n) => (total = n));
    for (const [id, t] of net.trees) if (id !== 'root') t.add(1);
    // Each one whose parent went asks its grandparent first: back in the tree within 2 s.
    net.run(2000);
    expect([...net.trees.entries()].filter(([id]) => id !== 'root').every(([, t]) => t.parent !== null)).toBe(true);
    net.run(6000);
    expect(total).toBe(net.trees.size - 1);
    const left = [...net.trees.entries()].filter(([id]) => id !== 'root');
    expect(left.every(([, t]) => t.parent !== null && t.depth < 10)).toBe(true);
    expect(root.size).toBe(net.trees.size);
    root.publish(7);
    net.run(500);
    expect(left.every(([id]) => got.get(id) === 7)).toBe(true);
  }, 60_000);

  it('what the root publishes is signed: something else on the way is passed on but not taken', () => {
    const net = new Net();
    const keys = keysOf(1, 31);
    const opts = (id: string) => ({ name: 'news', root: keys.get('root')!.publicKey, sign: (v: unknown) => signValue(keys.get(id)!.secretKey, v), verify: verifyValue });
    const ids = [...keys.keys()];
    const pub = (id: string) => keys.get(id)!.publicKey;
    const got = new Map<string, unknown>();
    for (const id of ids) net.add<string, number>(pub(id), opts(id)).onData((d) => got.set(id, d));
    net.run(6000);
    (net.trees.get(pub('root')) as Topic<string, number>).publish('the real news');
    net.run(500);
    expect(got.size).toBe(31); // the root too
    // A member makes up news to its children with the next number: they pass it on, nobody takes it.
    const [liar, tree] = [...net.trees].find(([, t]) => t.children.length > 0 && !t.isRoot)!;
    for (const c of tree.children) net.trees.get(c)!.receive(liar, { t: 'm2p.t', n: 'news', k: 'd', e: 0, q: 2, d: 'fake', s: 'ab'.repeat(64) });
    net.run(500);
    expect([...got.values()].every((v) => v === 'the real news')).toBe(true);
    // Nor from a run made up, far ahead: the real news still arrives after it.
    for (const c of tree.children) net.trees.get(c)!.receive(liar, { t: 'm2p.t', n: 'news', k: 'd', e: 9e15, q: 1, d: 'fake', s: 'ab'.repeat(64) });
    net.run(500);
    (net.trees.get(pub('root')) as Topic<string, number>).publish('more real news');
    net.run(500);
    expect([...got.values()].every((v) => v === 'more real news')).toBe(true);
  }, 60_000);

  it('a child that floods what goes up, or asks again and again for what it missed, costs little', () => {
    const net = new Net();
    const root = net.add('root', { name: 'news', root: 'root', ordered: true, checks: 1, verify: () => false });
    net.add('kid', { name: 'news', root: 'root', ordered: true });
    net.run(2000);
    expect(root.children).toEqual(['kid']);
    for (let i = 0; i < 100; i++) root.publish(i);
    net.sent = 0;
    for (let i = 0; i < 50; i++) root.receive('kid', { t: TOPIC_TAG, n: 'news', k: 'g', e: root.run, q: 1 });
    expect(net.sent).toBe(100);
    for (let k = 0; k < 300; k++) root.receive('kid', { t: TOPIC_TAG, n: 'news', k: 'u', c: 1, r: 0, e: [...Array(256).keys()].map((i) => [`m${k}-${i}`, 1]) });
    expect((root as unknown as { queue: Map<string, unknown> }).queue.size).toBeLessThanOrEqual(65_536);
  });

  it('a computer takes a phone\'s place near the root, and the phone goes under it', () => {
    const net = new Net();
    const root = net.add<number, number>('root', { name: 't', root: 'root', fanout: 2 });
    net.add<number, number>('phone1', { name: 't', root: 'root', fanout: 0, alone: true });
    net.add<number, number>('phone2', { name: 't', root: 'root', fanout: 0, alone: true });
    net.run(3000);
    expect(root.children).toEqual(['phone1', 'phone2']);
    net.add<number, number>('pc', { name: 't', root: 'root', fanout: 4, alone: true });
    net.run(5000);
    expect(root.children).toContain('pc');
    expect(net.trees.get('pc')!.children.length).toBe(1);
    expect(root.size).toBe(4);
  }, 60_000);

  it('each player says its cell: the root counts them all once a second and everyone gets the counts', () => {
    const net = new Net();
    const cellOf = (id: string) => () => (Number(id.slice(1)) % 4 === 0 ? 'north' : 'south');
    net.add<never, number>('root', { name: 'war', root: 'root', cell: () => 'north' });
    for (let i = 0; i < 600; i++) net.add<never, number>(`p${i}`, { name: 'war', root: 'root', cell: cellOf(`p${i}`), fanout: i % 2 ? 8 : 2 });
    net.run(10_000);
    const c = net.trees.get('p599')!.census!;
    expect(c.cells).toEqual({ north: 151, south: 450 });
    expect(c.age).toBeLessThan(2500);
  }, 60_000);
  it('totals stay exact while relays crash: what they held is sent again by those below, and nothing counts twice', () => {
    const net = new Net();
    const root = net.add<never>('root', { name: 'boss', root: 'root' });
    for (let i = 0; i < 300; i++) net.add<never>(`p${i}`, { name: 'boss', root: 'root', fanout: 4 });
    net.run(8000);
    const hits = new Map<string, number>();
    const removed = new Set<string>();
    for (let k = 0; k < 40; k++) {
      for (const [id, t] of net.trees) {
        if (id === 'root' || net.rng.float() < 0.5) continue;
        t.add(2);
        hits.set(id, (hits.get(id) ?? 0) + 2);
      }
      // Every quarter second a relay with players below it goes without a word (what it held is lost with it).
      const relays = [...net.trees].filter(([id, t]) => id !== 'root' && t.children.length > 0 && !removed.has(id));
      const [gone] = relays[Math.floor(net.rng.float() * relays.length)]!;
      removed.add(gone);
      net.remove(gone);
      net.run(250);
    }
    net.run(12_000);
    for (const [id, n] of hits) {
      if (removed.has(id)) expect(root.totalOf(id)).toBeLessThanOrEqual(n);
      else expect(root.totalOf(id), id).toBe(n);
    }
  }, 60_000);

  it('a relay that forges the totals it passes on: never counted, found and let go; the rest still exact', () => {
    for (const seed of SEEDS) forging(seed);
    // The same with signatures checked away from the page's thread.
    for (const seed of SEEDS.slice(0, 2)) forging(seed, true);
  }, 120_000);

  function forging(seed: number, later = false) {
    const net = new Net();
    const keys = keysOf(seed, 121);
    const pub = (id: string) => keys.get(id)!.publicKey;
    const opts = (id: string) => ({ name: 'boss', root: pub('root'), fanout: 3, sign: (v: unknown) => signValue(keys.get(id)!.secretKey, v), verify: verifyValue, ...(later ? { verifyLater: net.later } : {}), checks: 400 });
    const root = net.add<never>(pub('root'), opts('root'));
    for (const id of keys.keys()) if (id !== 'root') net.add<never>(pub(id), opts(id));
    net.run(8000);
    // A relay with players below it makes every total it passes on ten times larger, always.
    const [liar, liarTree] = [...net.trees].find(([id, t]) => t.children.length >= 2 && t.depth >= 2 && id !== pub('root'))!;
    const above = liarTree.parent!;
    net.tamper.set(liar, (_to, m) => {
      if (m.k === 'u' && Array.isArray(m.e)) m.e = (m.e as [string, number, string][]).map(([id, v, sig]) => (id === liar ? [id, v, sig] : [id, v * 10, sig]));
    });
    let most = 0;
    const real = () => [...net.trees.values()].reduce((n, t) => n + t.total, 0);
    root.onTotal((sum) => {
      expect(sum).toBeLessThanOrEqual(real());
      most = Math.max(most, sum);
    });
    for (let k = 0; k < 20; k++) {
      for (const [id, t] of net.trees) if (id !== pub('root')) t.add(5);
      net.run(500);
    }
    net.run(15_000);
    // Its parent let it go; every player not below it is counted exactly, those below it never more than they hit.
    expect(net.trees.get(above)!.children).not.toContain(liar);
    const below = (id: string): boolean => {
      for (let p = net.trees.get(id)!.parent; p; p = net.trees.get(p)!.parent) if (p === liar) return true;
      return false;
    };
    for (const [id, t] of net.trees) {
      if (id === pub('root') || id === liar) continue;
      if (below(id)) expect(root.totalOf(id)).toBeLessThanOrEqual(t.total);
      else expect(root.totalOf(id), `seed ${seed} ${id}`).toBe(t.total);
    }
    expect(most).toBeLessThanOrEqual(real());
  }

  it('ordered: every message reaches every player once and in order, while relays go (missed ones fetched from the new parent)', () => {
    const net = new Net();
    const root = net.add<number>('root', { name: 'chat', root: 'root', ordered: true });
    const got = new Map<string, number[]>();
    for (let i = 0; i < 200; i++) net.add<number>(`p${i}`, { name: 'chat', root: 'root', ordered: true, fanout: 3 }).onData((d) => got.set(`p${i}`, [...(got.get(`p${i}`) ?? []), d]));
    net.run(8000);
    for (let n = 1; n <= 60; n++) {
      root.publish(n);
      if (n % 6 === 0) {
        const relays = [...net.trees].filter(([id, t]) => id !== 'root' && t.children.length > 0);
        const [gone] = relays[Math.floor(net.rng.float() * relays.length)]!;
        net.remove(gone);
        got.delete(gone);
      }
      net.run(100);
    }
    net.run(6000);
    const all = [...Array(60).keys()].map((i) => i + 1);
    for (const [id, list] of got) expect(list, id).toEqual(all);
  }, 60_000);
  it('two trees: when relays go, almost nobody waits (the other tree still brings each message); with one, many wait a second or more', () => {
    /** Of every message to every player still there, the share that came more than 400 ms after it was published (or never). */
    const late = (dual: boolean) => {
      const net = new Net();
      const make = (id: string) => (dual ? net.dual<number>(id, { name: 'boss', root: 'root', fanout: 3 }) : net.add<number>(id, { name: 'boss', root: 'root', fanout: 3 }));
      const root = make('root');
      const at = new Map<string, Map<number, number>>();
      for (let i = 0; i < 200; i++) {
        const id = `p${i}`;
        at.set(id, new Map());
        make(id).onData((k) => at.get(id)!.set(k, net.t));
      }
      net.run(8000);
      const sentAt: number[] = [];
      for (let k = 0; k < 100; k++) {
        sentAt.push(net.t);
        root.publish(k);
        // Every half second a relay's network goes without a word.
        if (k % 5 === 4) {
          const relays = [...net.trees].filter(([id, t]) => id !== 'root' && t.children.length > 0);
          const [gone] = relays[Math.floor(net.rng.float() * relays.length)]!;
          net.vanish(gone);
          at.delete(gone);
        }
        net.run(100);
      }
      net.run(2000);
      let n = 0, bad = 0;
      for (const got of at.values())
        for (let k = 0; k < 100; k++) {
          n++;
          if (!got.has(k) || got.get(k)! - sentAt[k]! > 400) bad++;
        }
      return bad / n;
    };
    const one = late(false), two = late(true);
    expect(one).toBeGreaterThan(0.05);
    expect(two).toBeLessThan(0.01);
  }, 60_000);

  it('two trees: a relay that forges totals and holds back what the root publishes harms nobody: every total exact, every message there', () => {
    for (const seed of SEEDS) forgingTwo(seed);
  }, 120_000);

  function forgingTwo(seed: number) {
    const net = new Net();
    const keys = keysOf(seed, 121);
    const pub = (id: string) => keys.get(id)!.publicKey;
    const opts = (id: string) => ({ name: 'boss', root: pub('root'), fanout: 3, sign: (v: unknown) => signValue(keys.get(id)!.secretKey, v), verify: verifyValue });
    const root = net.dual<number>(pub('root'), opts('root'));
    const got = new Map<string, number>();
    for (const id of keys.keys()) if (id !== 'root') net.dual<number>(pub(id), opts(id)).onData((d) => got.set(pub(id), d));
    net.run(8000);
    const [liar] = [...net.trees].find(([id, t]) => t.children.length >= 2 && t.depth >= 2 && id !== pub('root'))!;
    net.tamper.set(liar, (_to, m) => {
      if (m.k === 'u' && Array.isArray(m.e)) m.e = (m.e as [string, number, string][]).map(([id, v, sig]) => (id === liar ? [id, v, sig] : [id, v * 10, sig]));
      if (m.k === 'd') m.k = 'nothing';
    });
    const real = () => [...net.trees.values()].reduce((n, t) => n + t.total, 0) / 1;
    root.onTotal((sum) => expect(sum).toBeLessThanOrEqual(real()));
    for (let k = 0; k < 20; k++) {
      for (const [id, t] of net.trees) if (id !== pub('root')) t.add(5);
      root.publish(k);
      net.run(500);
    }
    net.run(6000);
    for (const [id, t] of net.trees) if (id !== pub('root') && id !== liar) expect(root.totalOf(id), id).toBe(t.total);
    expect([...got].filter(([id]) => id !== liar).every(([, d]) => d === 19)).toBe(true);
    expect(got.size).toBe(120);
  }

  it('two trees: when one loses almost all its relays, those that were leaves in it carry it, and it brings every message again', () => {
    const net = new Net();
    const root = net.dual<number>('root', { name: 'boss', root: 'root', fanout: 3 });
    for (let i = 0; i < 150; i++) net.dual<number>(`p${i}`, { name: 'boss', root: 'root', fanout: 3 });
    net.run(8000);
    // Every relay of tree 0 but two goes without a word.
    const home0 = [...net.trees].filter(([id, t]) => id !== 'root' && (t as DualTopic<number>).home === 0).map(([id]) => id);
    for (const id of home0.slice(2)) net.vanish(id);
    net.run(10_000);
    for (let k = 0; k < 5; k++) {
      root.publish(k);
      net.run(200);
    }
    net.run(1000);
    const left = [...net.trees.values()].filter((t) => !t.isRoot) as DualTopic<number>[];
    expect(left.length).toBe(150 - home0.length + 2);
    // Everyone has a place in both trees, and tree 0 brought the last message too.
    expect(left.filter((t) => t.both[0].depth === Infinity).length).toBe(0);
    expect(left.filter((t) => t.both[0].seq !== 5).length).toBe(0);
  }, 60_000);

  it('two trees, ordered: every message once and in order while relays go', () => {
    const net = new Net();
    const root = net.dual<number>('root', { name: 'chat', root: 'root', ordered: true });
    const got = new Map<string, number[]>();
    for (let i = 0; i < 200; i++) net.dual<number>(`p${i}`, { name: 'chat', root: 'root', ordered: true, fanout: 3 }).onData((d) => got.set(`p${i}`, [...(got.get(`p${i}`) ?? []), d]));
    net.run(8000);
    for (let n = 1; n <= 60; n++) {
      root.publish(n);
      if (n % 6 === 0) {
        const relays = [...net.trees].filter(([id, t]) => id !== 'root' && t.children.length > 0);
        const [gone] = relays[Math.floor(net.rng.float() * relays.length)]!;
        net.remove(gone);
        got.delete(gone);
      }
      net.run(100);
    }
    net.run(6000);
    const all = [...Array(60).keys()].map((i) => i + 1);
    for (const [id, list] of got) expect(list, id).toEqual(all);
  }, 60_000);

  it('the root changes (it crashed; a committee chose another): the trees stay, everyone follows the new one within seconds, and every total counts once', () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const net = new Net();
      net.rng.int(0, seed);
      // What the committee keeps: each player's counted total, written by whoever is the root.
      const state = new Map<string, number>();
      const roots = new Map<string, TestRoots>();
      const make = (id: string) => {
        const r = new TestRoots({ run: 1, root: 'r0', heirs: ['h1', 'h2'] });
        roots.set(id, r);
        const t = net.dual<string>(id, { name: 'boss', root: '', roots: r, counted: (p) => state.get(p) ?? 0 });
        r.trees.push(t);
        t.onTotal((_, added) => {
          for (const p of added.keys()) state.set(p, Math.max(state.get(p) ?? 0, t.totalOf(p)));
        });
        return t;
      };
      make('r0');
      make('h1');
      make('h2');
      const ids = [...Array(400).keys()].map((i) => `p${i}`);
      const got = new Map<string, string>();
      for (const id of ids) make(id).onData((d) => got.set(id, d));
      net.run(8000);
      const sent = new Map<string, number>();
      const hit = (ms: number) => {
        for (let k = 0; k < ms / 500; k++) {
          for (const id of ids) {
            net.trees.get(id)!.add(2);
            sent.set(id, (sent.get(id) ?? 0) + 2);
          }
          net.run(500);
        }
      };
      hit(3000);
      net.remove('r0');
      hit(1500);
      // The committee chose h1: it and the other member know at once; the rest are shown it.
      for (const id of ['h1', 'h2']) roots.get(id)!.take([{ run: 2, root: 'h1', heirs: ['h2'] }]);
      const at = net.t;
      const h1 = net.trees.get('h1')! as DualTopic<string>;
      expect(h1.isRoot).toBe(true);
      let all = -1;
      for (let i = 0; i < 80 && all < 0; i++) {
        h1.publish(`h1:${i}`);
        hit(500);
        if (ids.every((id) => got.get(id)?.startsWith('h1:'))) all = net.t;
      }
      expect(all, `seed ${seed}`).toBeGreaterThan(0);
      expect(all - at, `seed ${seed}`).toBeLessThanOrEqual(5000);
      if (process.env.TOPIC_SHOW) console.log(`seed ${seed}: everyone follows the new root ${all - at} ms after it was chosen`);
      for (const id of ids) expect((net.trees.get(id) as DualTopic<string>).root, `seed ${seed}`).toBe('h1');
      hit(2000);
      net.run(8000);
      // Every hit once: what the old root counted is kept, the rest counted by the new one.
      for (const id of ids) expect(state.get(id), `seed ${seed} ${id}`).toBe(sent.get(id));
    }
  }, 120_000);

  it('two trees with two roots (a leader and its substitute): each publishes in its own, everyone gets both; neither passes anything on in the other, so when one crashes nobody waits for the other\'s', () => {
    for (const seed of SEEDS.slice(0, 3)) {
      const net = new Net();
      net.rng.int(0, seed);
      const make = (id: string) => {
        const r = new TestRoots({ run: 1, root: 'r0', root2: 's1', heirs: ['s1'] });
        const tree = (i: 0 | 1): TopicRoots => ({
          get current() {
            const c = r.current;
            return c && { root: i === 0 ? c.proof.root : (c.proof.root2 ?? c.proof.root), run: c.run, proof: c.proof };
          },
          take: (l) => r.take(l),
          since: (run) => r.since(run),
          heirs: () => r.heirs(),
        });
        const t = net.dual<string>(id, { name: 'boss', root: '', roots: tree(0), treeRoots: [tree(0), tree(1)] });
        r.trees.push(t);
        return t;
      };
      const r0 = make('r0'), s1 = make('s1');
      const ids = [...Array(300).keys()].map((i) => `p${i}`);
      const last = new Map<string, number>(), worst = new Map<string, number>();
      let watching = false;
      for (const id of ids) make(id).onData((_, __, root) => {
        if (watching && root === 's1') {
          worst.set(id, Math.max(worst.get(id) ?? 0, net.t - (last.get(id) ?? net.t)));
          last.set(id, net.t);
        }
      });
      const both = (ms: number, a = true) => {
        for (let k = 0; k < ms / 100; k++) {
          if (a) r0.publish('r0');
          s1.publish('s1');
          net.run(100);
        }
      };
      both(8000);
      // Each root of one tree is a leaf in the other: nobody below it there.
      const inner = (t: DualTopic<string>) => (t as unknown as { trees: readonly Topic<string>[] }).trees;
      expect(inner(r0)[1]!.children, `seed ${seed}`).toEqual([]);
      expect(inner(s1)[0]!.children, `seed ${seed}`).toEqual([]);
      expect(r0.rootOf(0)).toBe('r0');
      expect(r0.rootOf(1)).toBe('s1');
      watching = true;
      for (const id of ids) last.set(id, net.t);
      net.vanish('r0');
      both(4000, false);
      // The substitute's messages kept coming to everyone, at the pace it sends them.
      for (const id of ids) expect(worst.get(id) ?? Infinity, `seed ${seed} ${id}`).toBeLessThanOrEqual(300);
    }
  }, 120_000);

  it('the same root in a new run (a substitute that now leads its tree): everyone stays where it is, and nobody waits', () => {
    const net = new Net();
    const roots = new Map<string, TestRoots>();
    const make = (id: string) => {
      const r = new TestRoots({ run: 1, root: 'r0', heirs: ['h1'] });
      roots.set(id, r);
      const t = net.add<string>(id, { name: 'boss', root: '', roots: r });
      r.trees.push(t);
      return t;
    };
    const r0 = make('r0');
    const ids = [...Array(200).keys()].map((i) => `p${i}`);
    const last = new Map<string, number>(), worst = new Map<string, number>();
    let watching = false;
    for (const id of ids) make(id).onData(() => {
      if (watching) worst.set(id, Math.max(worst.get(id) ?? 0, net.t - (last.get(id) ?? net.t)));
      last.set(id, net.t);
    });
    const go = (ms: number) => {
      for (let k = 0; k < ms / 100; k++) {
        r0.publish('x');
        net.run(100);
      }
    };
    go(8000);
    const parents = new Map(ids.map((id) => [id, (net.trees.get(id) as Topic<string>).parent]));
    watching = true;
    for (const id of ids) last.set(id, net.t);
    // Nobody leaves its parent (a player that leaves says so).
    let left = 0;
    for (const id of ids) net.tamper.set(id, (_, m) => void (m.k === 'l' && left++));
    for (const r of roots.values()) r.take([{ run: 2, root: 'r0', heirs: ['h1'] }]);
    go(3000);
    expect(left).toBe(0);
    expect(ids.filter((id) => (net.trees.get(id) as Topic<string>).parent !== parents.get(id)).length).toBe(0);
    for (const id of ids) expect(worst.get(id) ?? Infinity, id).toBeLessThanOrEqual(300);
  });

  it('the player that becomes the root counts what it added itself before (it went up to the root that crashed)', () => {
    for (const dual of [false, true]) {
      const net = new Net();
      const state = new Map<string, number>();
      const roots = new Map<string, TestRoots>();
      const make = (id: string) => {
        const r = new TestRoots({ run: 1, root: 'r0', heirs: ['h1'] });
        roots.set(id, r);
        const t = dual ? net.dual<string>(id, { name: 'boss', root: '', roots: r, counted: (p) => state.get(p) ?? 0 }) : net.add<string>(id, { name: 'boss', root: '', roots: r, counted: (p) => state.get(p) ?? 0 });
        r.trees.push(t);
        t.onTotal((_, added) => {
          for (const p of added.keys()) state.set(p, Math.max(state.get(p) ?? 0, t.totalOf(p)));
        });
        return t;
      };
      make('r0');
      const h1 = make('h1');
      for (let i = 0; i < 30; i++) make(`p${i}`);
      net.run(6000);
      h1.add(4);
      net.run(1000);
      expect(state.get('h1')).toBe(4);
      // The root crashes, and h1 adds again before it is chosen: that hit went to nobody.
      net.remove('r0');
      h1.add(3);
      net.run(500);
      roots.get('h1')!.take([{ run: 2, root: 'h1', heirs: [] }]);
      net.run(2000);
      expect(state.get('h1'), dual ? 'two trees' : 'one tree').toBe(7);
    }
  });

  it('a root replaced while still there: nothing it sends counts once a player knows the new one, and it finds a place below', () => {
    const net = new Net();
    const roots = new Map<string, TestRoots>();
    const got = new Map<string, string[]>();
    const make = (id: string) => {
      const r = new TestRoots({ run: 1, root: 'r0', heirs: ['h1'] });
      roots.set(id, r);
      const t = net.dual<string>(id, { name: 'boss', root: '', roots: r });
      r.trees.push(t);
      t.onData((d) => got.set(id, [...(got.get(id) ?? []), d]));
      return t;
    };
    const r0 = make('r0');
    const h1 = make('h1');
    const ids = [...Array(200).keys()].map((i) => `p${i}`);
    for (const id of ids) make(id);
    net.run(6000);
    r0.publish('old:0');
    net.run(500);
    expect(ids.every((id) => got.get(id)?.includes('old:0'))).toBe(true);
    for (const r of [roots.get('h1')!, roots.get('r0')!]) r.take([{ run: 2, root: 'h1', heirs: ['r0'] }]);
    for (let i = 0; i < 30; i++) {
      h1.publish(`new:${i}`);
      // The old root does not know yet, or lies: what it sends is taken by nobody that knows.
      (r0.both[0] as unknown as { rootNow: string }).rootNow = 'r0';
      r0.both[0].publish(`old:${i + 1}`);
      (r0.both[0] as unknown as { rootNow: string }).rootNow = 'h1';
      net.run(200);
    }
    for (const id of ids) {
      const after = got.get(id)!.slice(got.get(id)!.indexOf('old:0') + 1);
      expect(after.some((d) => d.startsWith('old:')), id).toBe(false);
      expect(after.some((d) => d.startsWith('new:')), id).toBe(true);
    }
    expect(r0.isRoot).toBe(false);
    net.run(4000);
    expect(r0.parent).not.toBeNull();
    expect(h1.size).toBe(202);
  }, 60_000);

  it('a false proof of a new root is refused; one that skips a change is checked with those it missed', () => {
    const net = new Net();
    const roots = new Map<string, TestRoots>();
    for (const id of ['r0', ...[...Array(100).keys()].map((i) => `p${i}`)]) {
      const r = new TestRoots({ run: 1, root: 'r0' });
      roots.set(id, r);
      r.trees.push(net.dual<string>(id, { name: 'boss', root: '', roots: r }));
    }
    net.run(5000);
    // A liar tells its neighbours that it is the root now.
    for (const to of net.near('p7')) for (const n of ['boss/0', 'boss/1']) net.q.push({ at: net.t + 20, from: 'p7', to, msg: { t: TOPIC_TAG, n, k: 'c', c: [{ run: 9, root: 'p7', bad: true }] } });
    net.run(1000);
    for (const [id, r] of roots) expect(r.current!.root, id).toBe('r0');
    // Two changes, the first seen only by the roots involved: the others get the second, and ask for the first.
    roots.get('r0')!.take([{ run: 2, root: 'p1' }]);
    roots.get('p1')!.take([{ run: 2, root: 'p1' }]);
    roots.get('p1')!.take([{ run: 3, root: 'p2' }]);
    roots.get('p2')!.take([{ run: 2, root: 'p1' }, { run: 3, root: 'p2' }]);
    net.run(8000);
    for (const [id, r] of roots) expect(r.current!.root, id).toBe('p2');
    expect(net.trees.get('p2')!.size).toBe(101);
  }, 60_000);
});

describe('Messages to the root (tell)', () => {
  it.each([false, true])('every player\'s messages reach the root once, up both trees, signed; a relay that changes who sent one, or a player that floods, takes nothing from the others (signatures checked away from the thread: %s)', (later) => {
    const net = new Net();
    const keys = keysOf(3, 201);
    const pub = (id: string) => keys.get(id)!.publicKey;
    const opts = (id: string) => ({ name: 'boss', root: pub('root'), fanout: 4, sign: (v: unknown) => signValue(keys.get(id)!.secretKey, v), verify: verifyValue, ...(later ? { verifyLater: net.later } : {}) });
    const root = net.dual<never>(pub('root'), opts('root'));
    for (const id of keys.keys()) if (id !== 'root') net.dual<never>(pub(id), opts(id));
    net.run(8000);
    const heard: [string, unknown][] = [];
    root.onTell((by, d) => heard.push([by, d]));
    const players = [...keys.keys()].filter((id) => id !== 'root');
    // A relay with players below it puts its own name on what it passes on: those are refused.
    const [liar] = [...net.trees].find(([id, t]) => t.children.length >= 2 && id !== pub('root'))!;
    net.tamper.set(liar, (_to, m) => {
      if (m.k === 'o' && m.by !== liar) m.by = liar;
    });
    // One player floods: 200 messages at once.
    const flooder = pub(players[7]!);
    for (let k = 0; k < 200; k++) (net.trees.get(flooder) as unknown as DualTopic<never>).tell({ flood: k });
    for (let k = 0; k < 3; k++) {
      for (const id of players) if (pub(id) !== flooder) expect((net.trees.get(pub(id)) as unknown as DualTopic<never>).tell({ from: id, k })).toBe(true);
      net.run(400);
    }
    net.run(3000);
    // Each honest message once, from whoever sent it (one of the trees passes around the liar).
    for (const id of players) {
      if (pub(id) === flooder) continue;
      for (let k = 0; k < 3; k++) expect(heard.filter(([by, d]) => by === pub(id) && (d as { k: number }).k === k).length, `${id} ${k}`).toBe(1);
    }
    expect(heard.filter(([by]) => by === liar).every(([, d]) => !(d as { from?: string }).from || pub((d as { from: string }).from) === liar)).toBe(true);
    // The flood: at most what its relays let through (twice the second's allowance, and a little more as it refills).
    const flood = heard.filter(([by]) => by === flooder).length;
    expect(flood).toBeGreaterThan(0);
    expect(flood).toBeLessThanOrEqual(80);
    // Too big: refused at once.
    expect((net.trees.get(pub(players[0]!)) as unknown as DualTopic<never>).tell({ big: 'x'.repeat(3000) })).toBe(false);
  }, 60_000);
});

/** Proofs of who the root is, for these tests: each run follows the one before, and a false one says so. */
type Proof = { run: number; root: string; root2?: string; heirs?: string[]; bad?: boolean };
class TestRoots implements TopicRoots {
  readonly trees: { rerooted(): void }[] = [];
  private readonly known: Proof[] = [];
  constructor(first?: Proof) {
    if (first) this.known.push(first);
  }
  get current() {
    const p = this.known[this.known.length - 1];
    return p && { root: p.root, run: p.run, proof: p };
  }
  take(list: readonly unknown[]): 'root' | 'kept' | 'old' | 'gap' | 'bad' {
    let out: 'root' | 'old' = 'old';
    for (const x of list as Proof[]) {
      if (typeof x?.run !== 'number' || typeof x.root !== 'string' || x.bad) return 'bad';
      const cur = this.current;
      if (cur && x.run <= cur.run) continue;
      if (cur && x.run !== cur.run + 1) return 'gap';
      this.known.push(x);
      out = 'root';
    }
    if (out === 'root') for (const t of this.trees) t.rerooted();
    return out;
  }
  since(run: number): readonly unknown[] {
    return this.known.filter((p) => p.run > run);
  }
  heirs(): readonly string[] {
    return this.known[this.known.length - 1]?.heirs ?? [];
  }
}
