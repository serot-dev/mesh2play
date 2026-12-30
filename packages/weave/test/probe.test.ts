// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { SimNet, type SimLinks } from '../src';
import { Probe } from '../src/mesh/probe';

/** Players on a simulated network, each with a probe; `pairs` are linked from the start. WebRTC would notice a vanished player after 20 s here. */
function world(ids: string[], pairs: [string, string][], o: { loss?: number; seed?: number } = {}) {
  const sim = new SimNet({ seed: o.seed ?? 3, detectMs: 20_000, ...(o.loss !== undefined ? { loss: o.loss } : {}) });
  const links = new Map<string, SimLinks>(ids.map((id) => [id, sim.add(id)]));
  const downs: string[] = [];
  const probes = new Map(ids.map((id) => {
    const l = links.get(id)!;
    const probe = new Probe({ me: id, links: l, now: () => sim.t, through: (p) => l.peers.filter((h) => links.get(h)!.peers.includes(p)) });
    l.onMessage((from, m) => probe.receive(from, m));
    probe.onDown((peer, alive) => downs.push(`${sim.t} ${id}:${peer} ${alive ? 'alive' : 'gone'}`));
    return [id, probe];
  }));
  for (const [a, b] of pairs) links.get(a)!.connect(b);
  const run = (ms: number) => sim.run(ms, (t) => t % 100 === 0 && [...probes].forEach(([id, p]) => sim.isUp(id) && p.tick()));
  return { sim, links, downs, run };
}

describe('Probe: who is still there', () => {
  it('a player whose network goes is found down within about two seconds, by everyone linked with it', () => {
    const { sim, downs, run } = world(['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['a', 'c']]);
    run(3000);
    sim.vanish('b');
    run(4000);
    expect(downs.map((d) => d.split(' ').slice(1).join(' ')).sort()).toEqual(['a:b gone', 'c:b gone']);
    expect(downs.every((d) => Number(d.split(' ')[0]) <= 3000 + 2500)).toBe(true);
  });

  it('a link broken while the player is there: down, but alive (others still reach it)', () => {
    const { sim, downs, run } = world(['a', 'b', 'c'], [['a', 'b'], ['b', 'c'], ['a', 'c']]);
    run(3000);
    sim.split(['a'], ['b']); // only the link between a and b
    run(4000);
    expect(downs.map((d) => d.split(' ').slice(1).join(' ')).sort()).toEqual(['a:b alive', 'b:a alive']);
  });

  it('no player is taken down by loss or a slow network (ten runs of a minute, 30 % lost, one player 0.8 s away)', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const { sim, downs, run } = world(['a', 'b', 'c', 'd'], [['a', 'b'], ['b', 'c'], ['a', 'c'], ['c', 'd']], { loss: 0.3, seed });
      sim.slow('d', 400);
      run(60_000);
      expect(downs, `seed ${seed}`).toEqual([]);
      // Down for real: found all the same, a little later on such a link (more pings to be sure).
      sim.vanish('d');
      run(8000);
      expect(downs.map((d) => d.split(' ').slice(1).join(' ')), `seed ${seed}`).toEqual(['c:d gone']);
      expect(Number(downs[0]!.split(' ')[0]) - 60_000, `seed ${seed}`).toBeLessThan(7000);
    }
  });
});
