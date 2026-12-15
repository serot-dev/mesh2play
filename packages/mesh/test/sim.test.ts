// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { SimNet, Topic } from '../src';

/** Players that each send a ping to everyone they are linked with every 100 ms, and a trace of what arrived. */
function chatter(seed: number) {
  const sim = new SimNet({ seed, loss: 0.1 });
  const trace: string[] = [];
  const ids = ['a', 'b', 'c', 'd'];
  const links = ids.map((id) => {
    const l = sim.add(id);
    l.onMessage((from, m) => trace.push(`${sim.t.toFixed(1)} ${from}>${id} ${JSON.stringify(m)}`));
    l.onStatus((p, s) => trace.push(`${sim.t} ${id}:${p} ${s}`));
    return l;
  });
  for (const l of links) for (const p of ids) l.connect(p);
  let n = 0;
  sim.run(2000, (t) => {
    if (t % 100 === 0) links.forEach((l, i) => l.peers.forEach((p) => l.send(p, { n: n++, i }, { reliable: i % 2 === 0 })));
  });
  return { sim, trace };
}

describe('SimNet: a simulated network, the same every time', () => {
  it('the same seed gives the same run, message by message; another seed another', () => {
    const a = chatter(5), b = chatter(5), c = chatter(6);
    expect(a.trace.length).toBeGreaterThan(100);
    expect(a.trace).toEqual(b.trace);
    expect(c.trace).not.toEqual(a.trace);
    expect(a.sim.lost).toBeGreaterThan(0);
  });

  it('what is reliable arrives in order and is never lost; faults: crash, vanish, split, a liar', () => {
    const sim = new SimNet({ seed: 1, loss: 0.5, detectMs: 3000 });
    const [a, b, c] = ['a', 'b', 'c'].map((id) => sim.add(id));
    const got: number[] = [];
    const closed: string[] = [];
    b!.onMessage((_f, m) => got.push((m as { n: number }).n));
    for (const l of [a!, b!, c!]) l.onStatus((p, s) => s === 'closed' && closed.push(`${sim.t}:${p}`));
    a!.connect('b');
    a!.connect('c');
    sim.run(500);
    for (let n = 0; n < 50; n++) a!.send('b', { n });
    sim.run(500);
    expect(got).toEqual([...Array(50).keys()]);
    // c vanishes: a hears of it 3 s later; b crashes: a hears at once.
    sim.vanish('c');
    sim.run(100);
    sim.crash('b');
    sim.run(100);
    expect(closed).toEqual(['1110:b']); // at the next step
    sim.run(3000);
    expect(closed).toEqual(['1110:b', '4000:c']);
    // A split, and back.
    const sim2 = new SimNet({ seed: 2, detectMs: 1000 });
    const [x, y] = ['x', 'y'].map((id) => sim2.add(id));
    x!.connect('y');
    sim2.run(500);
    sim2.split(['x'], ['y']);
    sim2.run(1500);
    expect(x!.peers).toEqual([]);
    sim2.heal();
    x!.release('y');
    x!.connect('y');
    sim2.run(500);
    expect(x!.peers).toEqual(['y']);
    // A liar drops what it should pass on: the sender thinks it went.
    sim2.tamper('x', () => undefined);
    let heard = 0;
    y!.onMessage(() => heard++);
    expect(x!.send('y', { hi: 1 })).toBe(true);
    sim2.run(200);
    expect(heard).toBe(0);
  });

  it('a tree on it: an inner player that vanishes, then the network split in two; the tree comes back whole', () => {
    const sim = new SimNet({ seed: 9, detectMs: 5000 });
    const ids = ['root', ...[...Array(120).keys()].map((i) => `p${String(i).padStart(3, '0')}`)];
    const links = new Map(ids.map((id) => [id, sim.add(id)]));
    const trees = new Map(ids.map((id) => {
      const l = links.get(id)!;
      // Each one's neighbours: the next five by name, linked from the start.
      const i = ids.indexOf(id);
      const near = ids.slice(i + 1, i + 6);
      for (const p of near) l.connect(p);
      const t = new Topic<number, number>({ me: id, name: 'raid', root: 'root', links: l, near: () => l.peers, now: () => sim.t });
      l.onMessage((f, m) => t.receive(f, m));
      l.onStatus((p, s) => s === 'closed' && t.gone(p));
      return [id, t];
    }));
    const tick = (t: number) => t % 100 === 0 && [...trees.entries()].forEach(([id, tr]) => sim.isUp(id) && tr.tick());
    sim.run(8000, tick);
    const root = trees.get('root')!;
    expect(root.size).toBe(121);
    // An inner player's network goes without a word: its children notice (3 s with no word), and find a place.
    const inner = [...trees.entries()].find(([id, t]) => id !== 'root' && t.children.length >= 3)![0];
    sim.vanish(inner);
    sim.run(8000, tick);
    expect(root.size).toBe(120);
    // Half the network cannot reach the root for a while: when it can again, everyone is back.
    const half = ids.filter((id, i) => i % 2 === 1 && id !== inner);
    sim.split(['root', ...ids.filter((id, i) => i % 2 === 0 && id !== 'root')], half);
    sim.run(6000, tick);
    expect(root.size).toBeLessThan(120);
    sim.heal();
    sim.run(15_000, tick);
    expect(root.size).toBe(120);
  });
});
