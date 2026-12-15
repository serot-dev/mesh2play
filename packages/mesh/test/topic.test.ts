// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { generateKeyPair, signValue, verifyValue } from '@mesh2play/trust';
import { Topic, type TopicOptions } from '../src';

/**
 * Players on a test network: a link opens 60 ms after either side asks for it, a message takes
 * 20 ms, and a player reaches only those it has a link with. Each one's neighbours are its nearest
 * few on a map (they are asked first for a place).
 */
class Net {
  t = 0;
  readonly rng = new Rng(3);
  private q: { at: number; from: string; to: string; msg: unknown }[] = [];
  readonly asks = new Map<string, Map<string, number>>();
  readonly trees = new Map<string, Topic<unknown, unknown>>();
  readonly places = new Map<string, [number, number]>();
  sent = 0;
  linked(a: string, b: string): boolean {
    const since = Math.min(this.asks.get(a)?.get(b) ?? Infinity, this.asks.get(b)?.get(a) ?? Infinity);
    return this.trees.has(a) && this.trees.has(b) && this.t - since >= 60;
  }
  near(id: string, n = 8): string[] {
    const [x, y] = this.places.get(id)!;
    return [...this.places].filter(([o]) => o !== id && this.trees.has(o)).sort((a, b) => Math.hypot(a[1][0] - x, a[1][1] - y) - Math.hypot(b[1][0] - x, b[1][1] - y)).slice(0, n).map(([o]) => o);
  }
  add<D, A>(id: string, o: Omit<TopicOptions<A>, 'me' | 'links' | 'now' | 'near'> & { alone?: boolean }): Topic<D, A> {
    const asks = new Map<string, number>();
    this.asks.set(id, asks);
    if (!this.places.has(id)) this.places.set(id, [this.rng.float() * 1000, this.rng.float() * 1000]);
    // Its neighbours on the map are linked from the start.
    const nearby = o.alone ? [] : this.near(id);
    for (const p of nearby) asks.set(p, -1000);
    const tree = new Topic<D, A>({
      ...o, me: id, now: () => this.t, ...(o.alone ? {} : { near: () => nearby.filter((p) => this.trees.has(p)) }),
      links: {
        send: (to, msg) => {
          if (!this.linked(id, to)) return false;
          this.sent++;
          this.q.push({ at: this.t + 20, from: id, to, msg: structuredClone(msg) });
          return true;
        },
        connect: (p) => void (asks.has(p) || asks.set(p, this.t)),
        release: () => {}, // links stay (the areas may use them)
      },
    });
    this.trees.set(id, tree as Topic<unknown, unknown>);
    return tree;
  }
  remove(id: string): void {
    this.trees.get(id)?.leave();
    this.trees.delete(id);
    // Their links close: each player that had one hears of it.
    for (const t of this.trees.values()) t.gone(id);
  }
  run(ms: number): void {
    const end = this.t + ms;
    while (this.t < end) {
      this.t += 10;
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

  it('what the players add goes up merged: the root hears the sum of every hit, each once, from a few', () => {
    const net = new Net();
    const root = net.add<never, number>('root', { name: 'boss', root: 'root' });
    let total = 0;
    const heard: number[] = [];
    root.onTotal((n) => {
      total += n;
      heard.push(n);
    });
    const ids = [...Array(500).keys()].map((i) => `p${i}`);
    for (const id of ids) net.add<never, number>(id, { name: 'boss', root: 'root' });
    net.run(8000);
    total = 0;
    const sent = net.sent;
    // Every player hits ten times in two seconds.
    for (let k = 0; k < 10; k++) {
      for (const id of ids) net.trees.get(id)!.add(3);
      net.run(200);
    }
    net.run(2000);
    expect(total).toBe(500 * 10 * 3);
    expect(root.children.length).toBeLessThanOrEqual(8);
    // About one message up a player per quarter second: not one per hit.
    expect((net.sent - sent) / 500 / 4).toBeLessThan(12);
  }, 60_000);

  it('`latest`: each player sends its whole part, so the root counts who is where at every moment, nobody twice', () => {
    const net = new Net();
    type Map = Record<string, number>;
    const merge = (a: Map, b: Map) => {
      const out = { ...a };
      for (const [k, n] of Object.entries(b)) out[k] = (out[k] ?? 0) + n;
      return out;
    };
    const root = net.add<never, Map>('root', { name: 'map', root: 'root', latest: true, merge, upMs: 500 });
    let last: Map = {};
    root.onTotal((m) => (last = m));
    for (let i = 0; i < 300; i++) net.add<never, Map>(`p${i}`, { name: 'map', root: 'root', latest: true, merge, upMs: 500 });
    root.add({ a: 1 });
    for (let i = 0; i < 300; i++) net.trees.get(`p${i}`)!.add({ [i < 100 ? 'a' : 'b']: 1 });
    net.run(10_000);
    expect(last).toEqual({ a: 101, b: 200 });
    // 50 walk from b to a: the count follows.
    for (let i = 100; i < 150; i++) net.trees.get(`p${i}`)!.add({ a: 1 });
    net.run(4000);
    expect(last).toEqual({ a: 151, b: 150 });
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
    root.onTotal((n) => (total += n));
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
    const keys = new Map([...Array(31).keys()].map((i) => [i === 0 ? 'root' : `p${i}`, generateKeyPair()]));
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
    for (const c of tree.children) net.trees.get(c)!.receive(liar, { t: 'm2p.t', n: 'news', k: 'd', q: 2, d: 'fake', s: 'ab'.repeat(64) });
    net.run(500);
    expect([...got.values()].every((v) => v === 'the real news')).toBe(true);
  }, 60_000);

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
});
