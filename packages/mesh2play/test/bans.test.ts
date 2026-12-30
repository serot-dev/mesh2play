// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { generateKeyPair, signValue } from '@mesh2play/proof';
import { banMark, type BanList } from '@mesh2play/hub';
import { SimNet } from '@mesh2play/weave';
import { LawfulLinks } from '../src/bans';
import type { GameLinks } from '../src/transport';

const MIN = 60_000;

/** `n` players, each linked with a few others, and a hub that signs who may not play. */
function crowd(n: number, o: { offline?: (i: number) => boolean } = {}) {
  const sim = new SimNet({ seed: 7, detectMs: 3000 }), hub = generateKeyPair();
  const names = Array.from({ length: n }, (_, i) => `p${i}`);
  let bans: [string, number][] = [], since = 0, asks = 0, full = 0;
  const signed = (at: number): BanList => ({ at, bans, sig: signValue(hub.secretKey, { t: 'm2p.bans', at, bans }) });
  const log: string[] = [], got = new Map<string, unknown[]>();
  const nodes = names.map((id, i) => {
    const l = sim.add(id);
    const raw: GameLinks = {
      send: (p, m, x) => l.send(p, m, x), broadcast: () => 0, onMessage: (fn) => l.onMessage(fn), onStatus: (fn) => l.onStatus(fn),
      full: true, get peers() { return l.peers; }, route: () => 'direct', enter: async () => {}, contacts: [], connect: () => {}, release: () => {}, close: () => {},
    };
    const lawful = new LawfulLinks({
      links: raw, me: id, hubKey: hub.publicKey, now: () => sim.t, onMe: (until) => log.push(`${id} is told ${until}`),
      ask: async (have) => {
        if (o.offline?.(i)) throw new Error('no hub');
        asks++;
        if (have && have.at >= since) return { ...signed(sim.t), bans: have.bans };
        full++;
        return signed(sim.t);
      },
    });
    got.set(id, []);
    lawful.links.onMessage((from, m) => got.get(id)!.push([from, m]));
    lawful.links.onStatus((p, st) => log.push(`${id}: ${p} ${st}`));
    return { id, l, raw, lawful };
  });
  // A ring, and a link across: nobody is linked with everybody.
  for (let i = 0; i < n; i++) for (const d of [1, 7]) nodes[i]!.l.hold(names[(i + d) % n]!);
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += 250) {
      sim.run(250, () => {});
      for (const x of nodes) x.lawful.tick();
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return {
    sim, hub, nodes, run, log, got, signed,
    ban: (list: [string, number][]) => {
      bans = list.map(([id, until]): [string, number] => [banMark(id), until]).sort(([a], [b]) => (a < b ? -1 : 1));
      since = sim.t;
    },
    get asks() { return asks; }, get full() { return full; },
    know: (id: string) => nodes.filter((x) => x.id !== id && x.lawful.has(id)).length,
  };
}

describe('players the staff banned', () => {
  it('the first player to know tells the whole game: 60 players in seconds, one in three of them with no hub, and the hub hardly asked', async () => {
    const w = crowd(60, { offline: (i) => i % 3 === 1 });
    await w.run(5000);
    const asks = w.asks;
    w.ban([['p20', 0]]);
    let took = 0;
    while (w.know('p20') < 59 && took < 10 * MIN) {
      await w.run(1000);
      took += 1000;
    }
    // Each asks every ten minutes or so: among 40, one does in well under a minute; the rest is a few hops.
    expect(took).toBeLessThan(2 * MIN);
    expect(w.asks - asks).toBeLessThan(15);
    expect(w.full).toBeLessThan(40 + 10);
    // Out: no link, no message in or out, not a neighbour; it is told so.
    const near = w.nodes[21]!;
    expect(w.log.filter((x) => x === 'p21: p20 closed').length).toBe(1);
    expect(near.raw.peers).toContain('p20');
    expect(near.lawful.links.full).toBe(true); // (as the links say)
    expect(near.lawful.links.peers).not.toContain('p20');
    expect(near.lawful.links.send('p20', { hello: 1 })).toBe(false);
    w.nodes[20]!.lawful.links.send('p21', { hello: 1 });
    w.nodes[19]!.lawful.links.send('p18', { hello: 1 });
    await w.run(1000);
    expect([w.got.get('p21'), w.got.get('p18')]).toEqual([[], [['p19', { hello: 1 }]]]);
    expect(w.log).toContain('p20 is told 0');
    // Lifted: back the same way.
    w.ban([]);
    for (took = 0; w.know('p20') > 0 && took < 10 * MIN; took += 1000) await w.run(1000);
    expect(took).toBeLessThan(2 * MIN);
    expect(w.log).toContain('p21: p20 open');
    expect(w.log).toContain('p20 is told null');
    expect(near.lawful.links.send('p20', { hello: 2 })).toBe(true);
  });

  it('nobody is put out by a list that the hub did not sign, by an old one, or by one sent unasked; a ban with an end ends by itself', async () => {
    const w = crowd(12);
    await w.run(3000);
    w.ban([['p3', 0]]);
    const old = w.signed(w.sim.t);
    w.ban([['p3', w.sim.t + 15 * MIN]]);
    await w.run(14 * MIN);
    expect(w.know('p3')).toBe(11);
    // (Its end came: everybody lets it back, asked or not.)
    await w.run(1 * MIN + 2000);
    expect(w.know('p3')).toBe(0);
    w.ban([]);
    await w.run(15 * MIN);
    const liar = w.nodes[4]!, forged = generateKeyPair(), at = w.sim.t + 1000, bans: [string, number][] = [[banMark('p6'), 0]];
    const fake = { at, bans, sig: signValue(forged.secretKey, { t: 'm2p.bans', at, bans }) };
    for (const l of [old, fake, { ...w.signed(at), bans }]) {
      // It says it knows more, and sends it when asked; and sends it without that too.
      liar.l.onMessage((from, m) => void ((m as { q?: number }).q === 1 && liar.l.send(from, { t: 'm2p.bans', l })));
      liar.l.send('p5', { t: 'm2p.bans', at, h: 'x' });
      liar.l.send('p5', { t: 'm2p.bans', l });
      await w.run(MIN);
      expect([w.know('p3'), w.know('p6')]).toEqual([0, 0]);
    }
  });

  it('asking for the list again and again gets it once: 40 KB a time is not to be had for a few bytes', async () => {
    const w = crowd(12);
    w.ban(Array.from({ length: 1000 }, (_, i) => [`x${i}`, 0]));
    await w.run(3000);
    let bytes = 0;
    w.nodes[4]!.l.onMessage((from, m) => void (from === 'p5' && (bytes += JSON.stringify(m).length)));
    for (let i = 0; i < 100; i++) {
      w.nodes[4]!.l.send('p5', { t: 'm2p.bans', q: 1 });
      await w.run(250);
    }
    expect(bytes).toBeGreaterThan(30_000);
    expect(bytes).toBeLessThan(45_000);
  });
});
