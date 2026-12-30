// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * "What if…" with a few Netplay clients (see examples/party): a player leaves for good,
 * or its connection drops for a moment and comes back.
 */
import { describe, expect, it } from 'vitest';
import { hashState } from '@mesh2play/core';
import { hiccup } from '../../../examples/party/hiccup';
import { leave } from '../../../examples/party/leave';
import { PartySim, type In } from '../../../examples/party/party';
import { Netplay } from '../src';

describe('Netplay when a player goes away', () => {
  it('a player who leaves is dropped at the same tick on every screen, and the rest play on', () => {
    const r = leave();
    expect(r.dropped.map((d) => d.player)).toEqual(['d', 'd', 'd']);
    expect(new Set(r.dropped.map((d) => d.tick)).size).toBe(1);
    expect(r.peers[0]!.play.currentTick).toBeGreaterThan(500); // not frozen for good
    expect(r.same).toBe(true);
  });

  it('a 1 s outage (what was in flight is lost) only pauses the match: lost inputs are sent again', () => {
    const r = hiccup(60);
    expect(r.dropped).toEqual([]);
    expect(Math.min(...r.ticks)).toBeGreaterThan(500);
    expect(r.same).toBe(true);
  });

  it('after a long outage the others drop the player and agree', () => {
    const r = hiccup(250);
    expect(r.stayed).toEqual(['a', 'b', 'c']);
    expect(r.same).toBe(true);
  });

  it('the player who slept learns the match went on without it, and only that player', () => {
    const r = hiccup(400); // a phone asleep for ~7 s
    expect(r.leftBehind).toEqual(['d']);
    expect(r.stayed).toEqual(['a', 'b', 'c']);
    expect(r.same).toBe(true);
    const d = r.peers.find((p) => p.id === 'd')!;
    expect(d.play.leftBehind).toBe(true);
    expect(d.play.tick({ dx: 1, dy: 0 })).toBe(false); // it stops, instead of playing on alone
  });
});

describe('Netplay with two players', () => {
  it('after a long outage only one of the two stops: the other plays on (it used to be both)', async () => {
    // Found on the published demo: with two players each one drops the other, alone, and when the
    // connection came back each thought the match had gone on without it. Both went back to the
    // room, each seeing the other still racing.
    const { network } = await import('../../../examples/party/party');
    const ids = ['a', 'b'];
    const net = network(ids, { a: 2, b: 3 }, 0);
    const leftBehind: string[] = [];
    const dropped: string[] = [];
    const plays = ids.map((id) => new Netplay<In>({ links: net.links(id), me: id, players: ids, sim: new PartySim(ids), emptyInput: { dx: 0, dy: 0 }, onDrop: (p) => dropped.push(`${id}:${p}`), onLeftBehind: () => leftBehind.push(id) }));
    for (let f = 0; f < 1000; f++) {
      net.deliver(f);
      if (f === 200) net.cut('b');
      if (f === 600) net.restore('b');
      for (const p of plays) p.tick({ dx: 1, dy: 0 });
    }
    expect(dropped.sort()).toEqual(['a:b', 'b:a']); // each dropped the other
    expect(leftBehind).toEqual(['b']); // but only one stops
    expect(plays[0]!.leftBehind).toBe(false);
    expect(plays[0]!.currentTick).toBeGreaterThan(800); // and the other plays on (after the wait before a drop)
  });
});

describe('Netplay when a screen sleeps (a locked phone, a hidden tab)', () => {
  // Found playing the published demo: a phone locked in the middle of a race, and a PC whose tab was
  // hidden, came back frozen in the race for good. The others had dropped them; they themselves
  // ticked no frames while asleep, so they never found anyone silent, never dropped anyone, and
  // never learned the match had gone on: their inputs were too far behind to be taken.
  const sleepy = async (ids: string[], sleeper: string) => {
    const { network } = await import('../../../examples/party/party');
    const net = network(ids, Object.fromEntries(ids.map((id) => [id, 2])), 0);
    const clock = { t: 0 };
    const leftBehind: string[] = [];
    const plays = ids.map((id) => new Netplay<In>({ links: net.links(id), me: id, players: ids, sim: new PartySim(ids), emptyInput: { dx: 0, dy: 0 }, now: () => clock.t, onLeftBehind: () => leftBehind.push(id) }));
    for (let f = 0; f < 1200; f++) {
      clock.t += 16;
      net.deliver(f);
      if (f === 200) net.cut(sleeper); // asleep: no frames, nothing heard
      if (f === 600) {
        net.restore(sleeper);
        clock.t += 7000; // ~7 s passed for the sleeper
      }
      plays.forEach((p, i) => (f < 200 || f >= 600 || ids[i] !== sleeper) && p.tick({ dx: 1, dy: 0 }));
    }
    return { leftBehind, plays };
  };

  it('with three players, the sleeper is told it is out and leaves the race', async () => {
    const r = await sleepy(['a', 'b', 'c'], 'a');
    expect(r.leftBehind).toEqual(['a']);
    expect(r.plays[1]!.currentTick).toBeGreaterThan(1000); // the others played on
  });

  it('one player alone cannot tell another it is out', async () => {
    const { network } = await import('../../../examples/party/party');
    const ids = ['a', 'b', 'c'];
    const net = network(ids, { a: 2, b: 2, c: 2 }, 0);
    const left: string[] = [];
    const plays = ids.map((id) => new Netplay<In>({ links: net.links(id), me: id, players: ids, sim: new PartySim(ids), emptyInput: { dx: 0, dy: 0 }, onLeftBehind: () => left.push(id) }));
    const liar = net.links('b');
    for (let f = 0; f < 300; f++) {
      net.deliver(f);
      if (f % 20 === 0) liar.broadcast({ t: 'm2p.np', m: 'match', gone: 'c' }, { reliable: true });
      for (const p of plays) p.tick({ dx: 1, dy: 0 });
    }
    expect(left).toEqual([]);
  });

  it('with two players, the sleeper leaves, whichever id it has; the other plays on', async () => {
    for (const sleeper of ['a', 'b']) {
      const r = await sleepy(['a', 'b'], sleeper);
      expect(r.leftBehind).toEqual([sleeper]);
    }
  });
});

describe('Netplay drop votes', () => {
  it('one peer cannot kick a player that the others still hear', async () => {
    const { network } = await import('../../../examples/party/party');
    const ids = ['a', 'b', 'c'];
    const net = network(ids, { a: 2, b: 2, c: 2 }, 0);
    const kicked: string[] = [];
    const plays = ids.map((id) => new Netplay({ links: net.links(id), me: id, players: ids, sim: new PartySim(ids), emptyInput: { dx: 0, dy: 0 }, onDrop: (p) => kicked.push(p) }));
    for (let f = 0; f < 400; f++) {
      net.deliver(f);
      // A rogue "a" keeps voting to drop "c", who is playing normally.
      if (f > 50) net.links('a').broadcast({ t: 'm2p.np', m: 'match', drop: 'c', last: 0 }, { reliable: true });
      for (const p of plays) p.tick({ dx: 1, dy: 0 });
    }
    expect(kicked).toEqual([]);
    expect(Math.min(...plays.map((p) => p.currentTick))).toBeGreaterThan(350);
  });
});

describe('Netplay desync detection', () => {
  const run = async (broken: boolean) => {
    const { bot, network } = await import('../../../examples/party/party');
    const ids = ['a', 'b', 'c'];
    const net = network(ids, { a: 2, b: 3, c: 4 });
    const seen: string[] = [];
    const fixed: string[] = [];
    class Sloppy extends PartySim {
      // A bug a game could have: a rule that only this machine applies (a local setting, a float…).
      override step(inputs: Readonly<Record<string, In>>) {
        super.step(inputs);
        if (this.state.tick === 150) this.state.score.c! += 1;
      }
    }
    const peers = ids.map((id) => {
      const sim = broken && id === 'c' ? new Sloppy(ids) : new PartySim(ids);
      return { id, sim, play: new Netplay({ links: net.links(id), me: id, players: ids, sim, emptyInput: { dx: 0, dy: 0 }, onDesync: (t, p) => seen.push(`${id} sees ${p} differ at ${t}`), onResync: () => fixed.push(id) }) };
    });
    for (let f = 0; f < 500; f++) {
      net.deliver(f);
      for (const p of peers) p.play.tick(f < 400 ? bot(p.sim.state, p.id) : { dx: 0, dy: 0 });
    }
    const { hashState } = await import('@mesh2play/core');
    return { seen, fixed, same: new Set(peers.map((p) => hashState({ ...p.sim.state, tick: 0 }))).size === 1 };
  };
  it('stays quiet when every screen agrees', async () => {
    expect((await run(false)).seen).toEqual([]);
  });
  it('tells every screen when one simulation drifts, and the drifted one takes the others\' state', async () => {
    const { seen, fixed, same } = await run(true);
    expect(fixed).toEqual(['c']);
    expect(same).toBe(true);
    expect(seen.some((x) => x.startsWith('a sees c'))).toBe(true);
    expect(seen.some((x) => x.startsWith('c sees a'))).toBe(true);
    expect(seen.some((x) => x.startsWith('a sees b'))).toBe(false);
  });
});

describe('Netplay against a hostile peer', () => {
  const setup = async () => {
    let deliver: (from: string, msg: unknown) => void = () => {};
    const sent: unknown[] = [];
    const links = { broadcast: (m: unknown) => (sent.push(m), 2), onMessage: (fn: (from: string, msg: unknown) => void) => ((deliver = fn), () => {}) };
    const sim = new PartySim(['a', 'b', 'c']);
    const play = new Netplay<In>({ links, me: 'c', players: ['a', 'b', 'c'], sim, emptyInput: { dx: 0, dy: 0 } });
    for (let i = 0; i < 5; i++) play.tick({ dx: 1, dy: 0 });
    return { play, sim, sent, deliver: (from: string, m: unknown) => deliver(from, m) };
  };

  it('only the peer it asked can hand a drifted screen a state', async () => {
    const { play, sent, deliver } = await setup();
    const internal = play as unknown as { fixing: number; fixingFrom: string[]; fixingHash: number; session: { resync: (t: number, s: unknown) => boolean } };
    let resyncs = 0;
    internal.session.resync = () => (resyncs++, true);
    internal.fixing = 3;
    internal.fixingFrom = ['a', 'b'];
    const good = { tick: 3, pos: {}, coin: {}, score: { c: 1 } };
    internal.fixingHash = hashState(good);
    const bogus = { tick: 3, pos: {}, coin: {}, score: { c: 9999 } };
    deliver('b', { t: 'm2p.np', m: 'match', fix: 3, of: 'c', state: good }); // not the one asked
    expect(resyncs).toBe(0);
    sent.length = 0;
    deliver('a', { t: 'm2p.np', m: 'match', fix: 3, of: 'c', state: bogus }); // not what most of them have: the next one is asked
    expect(resyncs).toBe(0);
    expect(sent).toEqual([{ t: 'm2p.np', m: 'match', fix: 3, of: 'b' }]);
    deliver('b', { t: 'm2p.np', m: 'match', fix: 3, of: 'c', state: good });
    expect(resyncs).toBe(1);
  });

  it('a peer cannot stop the checks between screens by filling them with ticks nobody reaches', async () => {
    let deliver: (from: string, msg: unknown) => void = () => {};
    const links = { broadcast: () => 1, onMessage: (fn: (from: string, msg: unknown) => void) => ((deliver = fn), () => {}) };
    const differ: number[] = [];
    const play = new Netplay<In>({ links, me: 'a', players: ['a', 'b'], sim: new PartySim(['a', 'b']), emptyInput: { dx: 0, dy: 0 }, onDesync: (t) => differ.push(t) });
    for (let i = 1; i <= 40; i++) deliver('b', { t: 'm2p.np', m: 'match', sync: 60 * i, h: 1 });
    for (let i = 0; i < 700; i++) {
      deliver('b', { t: 'm2p.np', m: 'match', i: [[i, { dx: 0, dy: 0 }]] });
      play.tick({ dx: 0, dy: 0 });
      if (i === 640) deliver('b', { t: 'm2p.np', m: 'match', sync: 600, h: 1 });
    }
    expect(differ).toContain(600);
  });

  it('a peer asking for my inputs again and again gets them once every 10 frames', async () => {
    const { play, sent, deliver } = await setup();
    sent.length = 0;
    for (let i = 0; i < 50; i++) deliver('b', { t: 'm2p.np', m: 'match', need: 0, of: 'c' });
    const resent = sent.filter((m) => Array.isArray((m as { i?: unknown }).i)).length;
    expect(resent).toBe(1);
    void play;
  });
});
