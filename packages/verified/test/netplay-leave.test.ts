// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Netplay when a player leaves on purpose or its link is known to be down: the others must not
 * freeze for seconds waiting for its silence. And the time sync that keeps screens level.
 */
import { describe, expect, it } from 'vitest';
import { hashState } from '@mesh2play/core';
import { Netplay } from '@mesh2play/verified';
import { PartySim, type In } from '../../../examples/party/party';

/** Every message takes `delay` frames; `block(from, to)` stops one direction only. */
function net(ids: string[], delay = 3) {
  let frame = 0;
  const queue: { at: number; to: string; from: string; msg: unknown }[] = [];
  const handlers = new Map<string, (from: string, msg: unknown) => void>();
  const blocked = new Set<string>();
  const down = new Set<string>();
  return {
    links: (me: string) => ({
      broadcast: (msg: unknown) => {
        if (down.has(me)) return 0;
        for (const to of ids) if (to !== me && !blocked.has(`${me}>${to}`)) queue.push({ at: frame + delay, to, from: me, msg: structuredClone(msg) });
        return ids.length - 1;
      },
      onMessage: (fn: (from: string, msg: unknown) => void) => (handlers.set(me, fn), () => handlers.delete(me)),
    }),
    block: (from: string, to: string) => blocked.add(`${from}>${to}`),
    cut: (id: string) => down.add(id),
    deliver(now: number) {
      frame = now;
      for (const m of queue.filter((q) => q.at <= now)) if (!down.has(m.to)) handlers.get(m.to)?.(m.from, m.msg);
      queue.splice(0, queue.length, ...queue.filter((q) => q.at > now));
    },
  };
}

const party = (ids: string[], n: ReturnType<typeof net>, extra: Partial<ConstructorParameters<typeof Netplay<In>>[0]> = {}) => {
  const dropped: string[] = [];
  const peers = ids.map((id) => {
    const sim = new PartySim(ids);
    const play = new Netplay<In>({ links: n.links(id), me: id, players: ids, sim, emptyInput: { dx: 0, dy: 0 }, dropAfter: 300, onDrop: (p, at) => dropped.push(`${id}:${p}@${at}`), ...extra });
    return { id, sim, play, live: true };
  });
  return { peers, dropped };
};

const same = (peers: { sim: PartySim; live: boolean }[]) => new Set(peers.filter((p) => p.live).map((p) => hashState({ ...p.sim.state, tick: 0 }))).size === 1;

describe('Netplay leave', () => {
  it('a player who leaves on purpose is dropped at once: the others wait a few frames, not dropAfter', () => {
    const ids = ['a', 'b', 'c'];
    const n = net(ids);
    const { peers, dropped } = party(ids, n);
    let waited = 0;
    for (let f = 0; f < 400; f++) {
      n.deliver(f);
      if (f === 100) {
        peers[2]!.play.leave();
        peers[2]!.live = false;
      }
      for (const p of peers) if (p.live && !p.play.tick({ dx: 1, dy: 0 }) && f > 100) waited++;
    }
    expect(dropped.map((d) => d.split('@')[0]).sort()).toEqual(['a:c', 'b:c']);
    expect(new Set(dropped.map((d) => d.split('@')[1])).size).toBe(1); // the same tick on both
    expect(waited).toBeLessThan(40); // both screens together; dropAfter is 300 frames
    expect(same(peers)).toBe(true);
  });

  it('a link known to be down (suspect) is dropped after a second of silence, not dropAfter', () => {
    const ids = ['a', 'b', 'c'];
    const n = net(ids);
    const { peers, dropped } = party(ids, n);
    for (let f = 0; f < 250; f++) {
      n.deliver(f);
      if (f === 100) {
        n.cut('c'); // a closed page, a crash: no goodbye
        peers[2]!.live = false;
        peers[0]!.play.suspect('c');
        peers[1]!.play.suspect('c');
      }
      for (const p of peers) if (p.live) p.play.tick({ dx: 1, dy: 0 });
    }
    expect(dropped.map((d) => d.split('@')[0]).sort()).toEqual(['a:c', 'b:c']);
    expect(peers[0]!.play.currentTick).toBeGreaterThan(150);
    expect(same(peers)).toBe(true);
  });

  it('a vote that arrives while this screen still hears the player is kept for later (it froze the match for good)', () => {
    // d stops reaching b (one direction), so b votes; c still hears d and ignored that vote. Then d
    // goes for good: c votes too, but b's vote was thrown away and b never sends it again.
    const ids = ['a', 'b', 'c', 'd'];
    const n = net(ids);
    const { peers, dropped } = party(ids, n);
    for (let f = 0; f < 1600; f++) {
      n.deliver(f);
      if (f === 100) n.block('d', 'b');
      if (f === 300) {
        n.cut('d');
        peers[3]!.live = false;
      }
      for (const p of peers) if (p.live) p.play.tick({ dx: 1, dy: 0 });
    }
    expect(dropped.map((d) => d.split('@')[0]).sort()).toEqual(['a:d', 'b:d', 'c:d']);
    expect(Math.min(...peers.slice(0, 3).map((p) => p.play.currentTick))).toBeGreaterThan(1000);
    expect(same(peers)).toBe(true);
  });
});

describe('Netplay time sync', () => {
  it('a screen that started ahead measures how far ahead it is; the other measures nothing', () => {
    const ids = ['a', 'b'];
    const n = net(ids, 4);
    const { peers } = party(ids, n, { maxPrediction: 20 });
    for (let f = 0; f < 300; f++) {
      n.deliver(f);
      peers[0]!.play.tick({ dx: 1, dy: 0 });
      if (f >= 8) peers[1]!.play.tick({ dx: 1, dy: 0 }); // b started 8 frames later
    }
    expect(peers[0]!.play.advantage).toBeGreaterThanOrEqual(7);
    expect(peers[0]!.play.advantage).toBeLessThanOrEqual(9);
    expect(peers[1]!.play.advantage).toBe(0);
  });
});
