// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it, vi } from 'vitest';
import { generateKeyPair, signValue, verifyValue } from '@mesh2play/proof';
import { Rng } from '@mesh2play/core';
import { VerifiedWorld, committeeSize, own, presence, type Links } from '../src';

/** A network with delay, jitter, loss and cuts, on a clock the test moves. */
class Net {
  t = 0;
  private q: { at: number; from: string; to: string; msg: unknown }[] = [];
  private readonly fns = new Map<string, (from: string, msg: unknown) => void>();
  readonly cut = new Set<string>();
  private readonly rng = new Rng(11);
  constructor(private readonly o: { delay: number; jitter: number; loss: number }) {}
  /** What was handed to the links: by whom, to whom ('*' for all), and how. */
  readonly log: { from: string; to: string; msg: Record<string, unknown>; opt?: { reliable?: boolean; urgent?: boolean; key?: string } }[] = [];
  links(me: string, one = false): Links {
    return {
      broadcast: (msg, opt) => {
        this.log.push({ from: me, to: '*', msg: msg as Record<string, unknown>, ...(opt ? { opt } : {}) });
        for (const to of this.fns.keys()) if (to !== me) this.post(me, to, msg, opt?.reliable ?? true);
      },
      ...(one
        ? {
            send: (to: string, msg: unknown, opt?: { reliable?: boolean }) => {
              this.log.push({ from: me, to, msg: msg as Record<string, unknown>, ...(opt ? { opt } : {}) });
              this.post(me, to, msg, opt?.reliable ?? true);
            },
          }
        : {}),
      onMessage: (fn) => (this.fns.set(me, fn), () => this.fns.delete(me)),
    };
  }
  private post(from: string, to: string, msg: unknown, reliable: boolean): void {
    if (this.cut.has(from) || this.cut.has(to)) return;
    if (!reliable && this.rng.float() < this.o.loss) return;
    const at = this.t + this.o.delay + (this.rng.float() * 2 - 1) * this.o.jitter;
    this.q.push({ at, from, to, msg: structuredClone(msg) });
  }
  deliver(now: number): void {
    this.t = now;
    const due = this.q.filter((m) => m.at <= now).sort((a, b) => a.at - b.at);
    this.q = this.q.filter((m) => m.at > now);
    for (const m of due) this.fns.get(m.to)?.(m.from, m.msg);
  }
}

type Runner = { x: number; v: number };
const runner = own<Runner, number>({
  idle: 0,
  spawn: () => ({ x: 0, v: 0 }),
  step: (r, dir) => {
    const v = dir ? Math.max(-8, Math.min(8, r.v + dir)) : r.v - Math.sign(r.v);
    return { x: r.x + v, v };
  },
  affect: (r, a) => (a.name === 'push' && typeof a.data === 'number' ? { ...r, x: r.x + a.data } : r),
  isInput: (v): v is number => v === -1 || v === 0 || v === 1,
  isState: (v): v is Runner => typeof v === 'object' && v !== null && Number.isFinite((v as Runner).x) && Number.isFinite((v as Runner).v),
});

/** Four players changing direction now and then; every screen records each owner's true states. */
interface Sim {
  worlds: Map<string, VerifiedWorld>;
  truth: Map<string, Map<number, Runner>>;
  changed: Map<string, number>;
}

function race(net: Net, ids: string[], seconds: number, onFrame?: (t: number, sim: Sim) => void, stagger = 0) {
  const worlds = new Map<string, VerifiedWorld>();
  const truth = new Map<string, Map<number, Runner>>(ids.map((id) => [id, new Map()]));
  const changed = new Map<string, number>(ids.map((id) => [id, 0]));
  const rng = new Rng(5);
  const ran = new Map<string, number>(ids.map((id) => [id, 0]));
  let frames = 0;
  for (let t = 0; t <= seconds * 1000; t += 16) {
    net.deliver(t);
    ids.forEach((id, i) => {
      if (!worlds.has(id) && t >= i * stagger) worlds.set(id, new VerifiedWorld({ me: id, links: net.links(id), things: { runner }, now: () => net.t }));
    });
    for (const [id, w] of worlds) {
      if (rng.int(0, 60) === 0) {
        w.move(rng.int(-1, 1));
        changed.set(id, t);
      }
      ran.set(id, ran.get(id)! + w.frame(t).ran);
      const me = w.view<Runner>('runner', t).get(id)!;
      truth.get(id)!.set(me.tick, me.state);
    }
    frames++;
    onFrame?.(t, { worlds, truth, changed });
  }
  return { worlds, truth, changed, ran, frames };
}

describe('VerifiedWorld', () => {
  it('nobody ever waits, and the others are predicted exactly between input changes (10 % loss, 100 ± 50 ms)', () => {
    const net = new Net({ delay: 100, jitter: 50, loss: 0.1 });
    const ids = ['a', 'b', 'c', 'd'];
    let checked = 0, exact = 0;
    const sim = race(net, ids, 20, (t, s) => {
      if (t < 2000 || t % 160 !== 0) return;
      for (const [viewer, w] of s.worlds) {
        for (const [owner, v] of w.view<Runner>('runner', t)) {
          if (owner === viewer || t - s.changed.get(owner)! < 600) continue;
          const real = s.truth.get(owner)!.get(v.tick);
          if (!real) continue;
          checked++;
          if (real.x === v.state.x && real.v === v.state.v) exact++;
        }
      }
    }, 700);
    for (const id of ids) expect(sim.ran.get(id)).toBeGreaterThan(20 * 60 - 0.7 * 3 * 60 - 5); // every tick ran, whatever the network
    expect(checked).toBeGreaterThan(200);
    expect(exact / checked).toBeGreaterThan(0.97);
    for (const w of sim.worlds.values()) expect(w.stats(20_000).waits).toBe(0);
  });

  it('a player cut off for 5 s moves on as an Echo, the others never stop, and it is exact again soon after', () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const ids = ['a', 'b'];
    let echoSeen = false, againAt = -1;
    const sim = race(net, ids, 14, (t, s) => {
      if (t >= 3000 && t < 8000) net.cut.add('b');
      else net.cut.delete('b');
      const a = s.worlds.get('a');
      const vb = a?.view<Runner>('runner', t).get('b');
      if (!vb) return;
      if (t > 4000 && t < 8000 && vb.echo) echoSeen = true;
      if (t > 8000 && againAt < 0 && !vb.echo) {
        const real = s.truth.get('b')!.get(vb.tick);
        if (real && real.x === vb.state.x) againAt = t;
      }
    });
    expect(echoSeen).toBe(true);
    expect(sim.ran.get('a')).toBeGreaterThan(14 * 60 - 10); // never waited for b
    expect(againAt).toBeGreaterThan(8000);
    expect(againAt).toBeLessThan(8000 + 1500);
  });

  it('an action on another player is applied by its owner and seen by everyone', () => {
    const net = new Net({ delay: 50, jitter: 0, loss: 0 });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { runner }, now: () => net.t });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { runner }, now: () => net.t });
    let affected = 0;
    b.on('affected', () => affected++);
    for (let t = 0; t <= 3000; t += 16) {
      net.deliver(t);
      if (t === 1008) a.affect('b', 'push', 500);
      a.frame(t);
      b.frame(t);
    }
    expect(affected).toBe(1);
    expect(b.view<Runner>('runner', 3000).get('b')!.state.x).toBe(500);
    expect(a.view<Runner>('runner', 3000).get('b')!.state.x).toBe(500);
  });

  it('a player who leaves is removed at once; one who goes silent is dropped after dropAfter', () => {
    const net = new Net({ delay: 30, jitter: 0, loss: 0 });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { runner }, now: () => net.t, dropAfter: 2000 });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { runner }, now: () => net.t });
    const c = new VerifiedWorld({ me: 'c', links: net.links('c'), things: { runner }, now: () => net.t });
    const left: string[] = [];
    a.on('leave', (p) => left.push(`${p}@${net.t}`));
    for (let t = 0; t <= 6000; t += 16) {
      net.deliver(t);
      if (t === 1008) b.leave();
      if (t === 1504) net.cut.add('c');
      a.frame(t);
      if (t < 1008) b.frame(t);
      c.frame(t);
    }
    expect(left[0]).toMatch(/^b@10[0-9]{2}$/); // within a frame or two of leaving
    const lost = Number(left[1]!.split('@')[1]);
    expect(left[1]!.startsWith('c@')).toBe(true);
    expect(lost).toBeGreaterThan(1504 + 2000 - 300); // its last message may be up to a keepalive before the cut
    expect(lost).toBeLessThan(1504 + 2000 + 200);
  });

  it('ignores what does not pass the checks: bad inputs, forged actions, other worlds', () => {
    const net = new Net({ delay: 0, jitter: 0, loss: 0 });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { runner }, now: () => net.t });
    const evil = net.links('x');
    let affected = 0;
    a.on('affected', () => affected++);
    evil.broadcast({ t: 'm2p.v', w: 'world', o: 's', k: 'runner', n: 5, s: { x: 1, v: 0 }, i: 7 }); // not an input
    evil.broadcast({ t: 'm2p.v', w: 'world', o: 's', k: 'runner', n: 5, s: { x: 'far' }, i: 0 }); // not a state
    evil.broadcast({ t: 'm2p.v', w: 'world', o: 'a', to: 'a', k: 'runner', id: 'b:1', a: 'push', d: 9 }); // an id of someone else
    evil.broadcast({ t: 'm2p.v', w: 'other', o: 's', k: 'runner', n: 5, s: { x: 1, v: 0 }, i: 0 }); // another world
    net.deliver(0);
    a.frame(100);
    expect(a.view('runner', 100).has('x')).toBe(false);
    expect(affected).toBe(0);
  });

  it('draws corrections smoothly: never a jump bigger than the fastest move, unless snap says so', () => {
    const net = new Net({ delay: 120, jitter: 60, loss: 0.05 });
    let worst = 0, prev: number | undefined;
    race(net, ['a', 'b'], 12, (t, s) => {
      const v = s.worlds.get('a')?.view<Runner>('runner', t).get('b');
      if (!v) return;
      if (prev !== undefined) worst = Math.max(worst, Math.abs(v.state.x - prev));
      prev = v.state.x;
    });
    // At most 8 units a tick, about one tick a 16 ms frame; a correction adds a little on top.
    expect(worst).toBeLessThan(30);
  });

  it('while a correction fades, what is drawn is between two states; `exact` is always one that the rules give', () => {
    const net = new Net({ delay: 120, jitter: 60, loss: 0.05 });
    let between = 0;
    race(net, ['a', 'b'], 12, (t, s) => {
      const views = s.worlds.get('a')?.view<Runner>('runner', t), v = views?.get('b'), mine = views?.get('a');
      if (mine) expect(mine.exact).toBe(mine.state);
      if (!v) return;
      if (!Number.isInteger(v.state.x) || !Number.isInteger(v.state.v)) between++;
      else if (JSON.stringify(v.state) === JSON.stringify(v.exact)) return;
      expect(Number.isInteger(v.exact.x) && Number.isInteger(v.exact.v)).toBe(true);
      expect(Math.abs(v.exact.v)).toBeLessThanOrEqual(8);
    });
    expect(between).toBeGreaterThan(10);
  });

  it('interpolate: drawn a little in the past along a curve, the delay growing with the jitter, never stopping', () => {
    const glide = own<Runner, number>({ ...runner.spec, display: 'interpolate' });
    const net = new Net({ delay: 80, jitter: 40, loss: 0.05 });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { runner: glide }, now: () => net.t });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { runner: glide }, now: () => net.t });
    b.move(1);
    let worst = 0, prev: number | undefined, behind = 0;
    for (let t = 0; t <= 8000; t += 16) {
      net.deliver(t);
      a.frame(t);
      b.frame(t);
      const v = a.view<Runner>('runner', t).get('b');
      if (!v || t < 1000) continue;
      if (prev !== undefined) worst = Math.max(worst, Math.abs(v.state.x - prev));
      prev = v.state.x;
      behind = b.tick - v.tick;
    }
    expect(worst).toBeLessThan(20);
    expect(behind).toBeGreaterThan(3);
    expect(behind).toBeLessThan(40);
  });

  it('presence: the latest value wins, sent a few times a second at most', () => {
    const net = new Net({ delay: 20, jitter: 0, loss: 0 });
    const cursor = presence<{ x: number }>({ rate: 5, isValue: (v): v is { x: number } => typeof (v as { x: number })?.x === 'number' });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { cursor }, now: () => net.t });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { cursor }, now: () => net.t });
    const before = a.stats(0).sent;
    for (let t = 0; t <= 1000; t += 16) {
      net.deliver(t);
      a.presence<{ x: number }>('cursor').set({ x: t });
      a.frame(t);
      b.frame(t);
    }
    net.deliver(1100);
    expect(b.presence<{ x: number }>('cursor').others.get('a')!.x).toBeGreaterThan(700);
    const pings = 1; // one ping in the first second
    expect(a.stats(1100).sent - before - pings).toBeLessThanOrEqual(6);
  });
  it('a player runs extra things (a bot) that every screen predicts; despawned, they go everywhere', () => {
    const net = new Net({ delay: 60, jitter: 10, loss: 0 });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { runner }, now: () => net.t });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { runner }, now: () => net.t });
    a.spawn('runner', 'bot-1', { x: 100, v: 0 });
    const truth = new Map<number, Runner>();
    let exact = 0, checked = 0;
    for (let t = 0; t <= 6000; t += 16) {
      net.deliver(t);
      if (t === 1600) a.move(1, 'runner', 'bot-1');
      if (t === 3200) a.move(-1, 'runner', 'bot-1');
      a.frame(t);
      b.frame(t);
      const mine = a.view<Runner>('runner', t).get('a/bot-1')!;
      truth.set(mine.tick, mine.state);
      const seen = b.view<Runner>('runner', t).get('a/bot-1');
      if (seen && t > 2400 && (t < 3200 || t > 4000)) {
        checked++;
        if (truth.get(seen.tick)?.x === seen.state.x) exact++;
      }
    }
    expect(b.view<Runner>('runner').get('a/bot-1')).toMatchObject({ owner: 'a', name: 'bot-1', echo: false });
    expect(exact / checked).toBeGreaterThan(0.95);
    expect(() => a.spawn('runner', 'bad/name')).toThrow();
    a.despawn('runner', 'bot-1');
    for (let t = 6016; t <= 7000; t += 16) {
      net.deliver(t);
      a.frame(t);
      b.frame(t);
    }
    expect(b.view<Runner>('runner').has('a/bot-1')).toBe(false);
    expect(b.view<Runner>('runner').has('a')).toBe(true);
  });

  it('a shared start lines the ticks up; nothing runs before it; each tick can react; self-affects apply next tick', () => {
    const net = new Net({ delay: 40, jitter: 0, loss: 0 });
    const start = 1000;
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { runner }, now: () => net.t, start });
    const ticks: number[] = [];
    a.on('tick', (n) => {
      ticks.push(n);
      if (n === 10) a.affect('a', 'push', 7);
    });
    net.deliver(0);
    a.frame(0);
    expect(a.tick).toBe(0);
    for (let t = 0; t <= start + 300; t += 16) {
      net.deliver(t);
      a.frame(t);
    }
    expect(ticks[0]).toBe(1);
    expect(a.tick).toBe(Math.floor((1296 - start) / (1000 / 60))); // the last frame was at 1296
    expect(a.view<Runner>('runner').get('a')!.state.x).toBe(7); // pushed at tick 11, nothing else moved it
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { runner }, now: () => net.t, start, spawn: false });
    b.frame(start + 400);
    expect(b.view<Runner>('runner').has('b')).toBe(false); // a spectator controls nothing
  });

  it('a removed (kicked) player disappears at once, and what still arrives from it is ignored', () => {
    const net = new Net({ delay: 20, jitter: 0, loss: 0 });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { runner }, now: () => net.t });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { runner }, now: () => net.t });
    const left: string[] = [];
    a.on('leave', (p) => left.push(p));
    for (let t = 0; t <= 500; t += 16) {
      net.deliver(t);
      a.frame(t);
      b.frame(t);
    }
    expect(a.players).toEqual(['b']);
    a.remove('b');
    expect(left).toEqual(['b']);
    for (let t = 516; t <= 1500; t += 16) {
      net.deliver(t);
      a.frame(t);
      b.frame(t); // b goes on sending
    }
    expect(a.view('runner').has('b')).toBe(false);
    expect(a.players).toEqual([]);
  });

});

describe('VerifiedWorld: shots and interest', () => {
  type Walker = { x: number; hp: number };
  const seenBy: { seen?: number; then?: Walker }[] = [];
  const walker = own<Walker, number>({
    idle: 0,
    spawn: () => ({ x: 0, hp: 100 }),
    step: (w, dx) => ({ ...w, x: w.x + dx }),
    rewind: 200,
    affect: (w, a, ctx) => {
      const then = a.seen === undefined ? undefined : ctx.at(a.seen);
      seenBy.push({ ...(a.seen !== undefined ? { seen: a.seen } : {}), ...(then ? { then } : {}) });
      return then && Math.abs(then.x - (a.data as number)) <= 2 ? { ...w, hp: w.hp - 25 } : w;
    },
  });

  it('a shot goes only to its target, carries what the shooter saw, and is checked against the target then', () => {
    const net = new Net({ delay: 80, jitter: 0, loss: 0 });
    const w = (id: string) => new VerifiedWorld({ me: id, links: net.links(id, true), things: { walker }, now: () => net.t });
    const [a, b, c] = [w('a'), w('b'), w('c')];
    b.move(1); // b walks right all along
    let shot = '';
    for (let t = 0; t <= 2000; t += 16) {
      net.deliver(t);
      if (t === 1008) {
        const v = a.view<Walker>('walker', t).get('b')!;
        shot = JSON.stringify(v);
        a.affect('b', 'shoot', v.state.x);
      }
      for (const x of [a, b, c]) x.frame(t);
    }
    const v = JSON.parse(shot) as { tick: number; state: Walker };
    expect(seenBy).toEqual([{ seen: v.tick, then: v.state }]); // exactly what a's screen showed of b
    expect(b.mine<Walker>('walker')!.hp).toBe(75);
    expect(c.view<Walker>('walker', 2000).get('b')!.state.hp).toBe(75); // the result reached everyone
    expect(net.log.filter((m) => m.msg.o === 'a').map((m) => m.to)).toEqual(['b']); // the shot itself only b
    expect(net.log.filter((m) => m.msg.o === 'pong').every((m) => m.to !== '*')).toBe(true);
    // A shot claiming to have seen b long ago (more than its 200 ms of past): nothing to check it against, a miss.
    seenBy.length = 0;
    net.links('a', true).send!('b', { t: 'm2p.v', w: 'world', o: 'a', to: 'b', k: 'walker', id: 'a:99', a: 'shoot', d: 0, v: 3 });
    for (let t = 2016; t <= 2300; t += 16) {
      net.deliver(t);
      for (const x of [a, b, c]) x.frame(t);
    }
    expect(seenBy).toEqual([{ seen: 3 }]);
    expect(b.mine<Walker>('walker')!.hp).toBe(75);
  });

  it('says what may come less often: each thing by its key, a hit and what is reliable at once', () => {
    const net = new Net({ delay: 20, jitter: 0, loss: 0 });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a', true), things: { walker, cursor: presence<number>() }, now: () => net.t });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b', true), things: { walker, cursor: presence<number>() }, now: () => net.t });
    a.presence<number>('cursor').set(3);
    for (let t = 0; t <= 1000; t += 16) {
      net.deliver(t);
      if (t === 496) b.affect('a', 'shoot', 999); // a miss, but a state goes out anyway
      a.frame(t);
      b.frame(t);
    }
    const mine = net.log.filter((m) => m.from === 'a' && m.to === '*');
    const states = mine.filter((m) => m.msg.o === 's');
    expect(states[0]!.opt).toEqual({ reliable: false, urgent: true, key: 'walker' }); // spawned: everyone at once
    expect(states.slice(1).filter((m) => m.opt!.urgent)).toHaveLength(1); // only the one after the hit
    expect(states.every((m) => m.opt!.key === 'walker')).toBe(true);
    expect(mine.find((m) => m.msg.o === 'p')!.opt).toMatchObject({ urgent: false, key: 'p:cursor' });
    a.despawn('walker');
    expect(net.log.at(-1)!.opt).toMatchObject({ reliable: true, urgent: true });
  });

  it('a player out of sight is forgotten at once and comes back with its next state', () => {
    const net = new Net({ delay: 20, jitter: 0, loss: 0 });
    const a = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { walker }, now: () => net.t });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { walker }, now: () => net.t });
    const run = (from: number, to: number) => {
      for (let t = from; t <= to; t += 16) {
        net.deliver(t);
        a.frame(t);
        b.frame(t);
      }
    };
    run(0, 500);
    a.forget('b');
    expect(a.view('walker').has('b')).toBe(false);
    run(516, 1200); // b's keepalives bring it back (unlike `remove`)
    expect(a.view('walker').has('b')).toBe(true);
  });

  it('a thing its owner hides is gone at once; a state sent before, arriving late, does not bring it back', () => {
    const net = new Net({ delay: 20, jitter: 0, loss: 0 });
    let toA: (from: string, msg: unknown) => void = () => {};
    const base = net.links('a');
    const a = new VerifiedWorld({ me: 'a', links: { ...base, onMessage: (fn) => ((toA = fn), base.onMessage(fn)) }, things: { walker }, now: () => net.t });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { walker }, now: () => net.t });
    const run = (from: number, to: number) => {
      for (let t = from; t <= to; t += 16) {
        net.deliver(t);
        a.frame(t);
        b.frame(t);
      }
    };
    run(0, 500);
    const late = [...net.log].reverse().find((l) => l.from === 'b' && l.msg.o === 's')!.msg;
    toA('b', { t: 'm2p.v', w: 'world', o: 'h', k: 'walker', n: late.n });
    expect(a.view('walker').has('b')).toBe(false);
    toA('b', late);
    expect(a.view('walker').has('b')).toBe(false);
    // Another player cannot hide b's things.
    run(516, 900);
    expect(a.view('walker').has('b')).toBe(true); // b's next states
    toA('c', { t: 'm2p.v', w: 'world', o: 'h', k: 'walker', n: 1e9 });
    expect(a.view('walker').has('b')).toBe(true);
  });
});

describe('VerifiedWorld: actions carried by others, and areas', () => {
  type Spot = { x: number; hp: number };
  const spot = own<Spot, number>({
    idle: 0,
    spawn: () => ({ x: 0, hp: 100 }),
    step: (w, dx) => ({ ...w, x: w.x + dx }),
    position: (w) => ({ x: w.x, y: 0 }),
    affect: (w, a) => ({ ...w, hp: w.hp - (a.name === 'blast' ? 25 : 1) }),
  });
  /** A world signed with its own key (its id is its public key); `out` keeps what it sends. */
  const signedWorld = (net: Net, keys: { publicKey: string; secretKey: string }, out?: Record<string, unknown>[], member?: (id: string) => boolean) => {
    const links = net.links(keys.publicKey, true);
    return new VerifiedWorld({
      me: keys.publicKey,
      links: out ? { ...links, broadcast: (m, o) => (out.push(m as Record<string, unknown>), links.broadcast(m, o)), send: (p, m, o) => (out.push(m as Record<string, unknown>), links.send!(p, m, o)) } : links,
      things: { spot },
      now: () => net.t,
      sign: (v) => signValue(keys.secretKey, v),
      verify: (by, v, sig) => verifyValue(by, v, sig),
      ...(member ? { member } : {}),
    });
  };
  const run = (net: Net, worlds: VerifiedWorld[], from: number, to: number) => {
    for (let t = from; t <= to; t += 16) {
      net.deliver(t);
      for (const w of worlds) w.frame(t);
    }
  };

  it('an action carried by another player counts only with its author\'s signature', () => {
    const net = new Net({ delay: 20, jitter: 0, loss: 0 });
    const [ka, kb, kc] = [generateKeyPair(), generateKeyPair(), generateKeyPair()];
    const sent: Record<string, unknown>[] = [];
    const a = signedWorld(net, ka, sent), b = signedWorld(net, kb), c = signedWorld(net, kc);
    run(net, [a, b, c], 0, 400);
    a.affect(kc.publicKey, 'poke', null);
    const shot = sent.find((m) => m.o === 'a')!;
    expect(shot.b).toBe(ka.publicKey);
    run(net, [a, b, c], 416, 600);
    expect(c.mine<Spot>('spot')!.hp).toBe(99); // a's own, sent straight
    // b carries the same action again: it is applied once only.
    net.links(kb.publicKey, true).send!(kc.publicKey, shot);
    // b carries one with its data changed, and one that says it is a's with no signature: refused.
    net.links(kb.publicKey, true).send!(kc.publicKey, { ...shot, id: `${ka.publicKey}:77`, d: 'more' });
    const unsigned: Record<string, unknown> = { ...shot, id: `${ka.publicKey}:78` };
    delete unsigned.s;
    net.links(kb.publicKey, true).send!(kc.publicKey, unsigned);
    run(net, [a, b, c], 616, 800);
    expect(c.mine<Spot>('spot')!.hp).toBe(99);
  });

  it('an old action cannot be repeated by pushing it out of what is remembered, nor carried for a stranger', () => {
    const net = new Net({ delay: 20, jitter: 0, loss: 0 });
    const [ka, kb, kc, stranger] = [generateKeyPair(), generateKeyPair(), generateKeyPair(), generateKeyPair()];
    const sent: Record<string, unknown>[] = [];
    const a = signedWorld(net, ka, sent), b = signedWorld(net, kb), c = signedWorld(net, kc, undefined, (id) => id !== stranger.publicKey);
    run(net, [a, b, c], 0, 400);
    a.affect(kc.publicKey, 'poke', null);
    const shot = sent.find((m) => m.o === 'a')!;
    run(net, [a, b, c], 416, 600);
    expect(c.mine<Spot>('spot')!.hp).toBe(99);
    // b fills c's memory with actions of its own that do nothing, then repeats a's.
    const cheat = net.links(kb.publicKey, true);
    for (let i = 1; i <= 2100; i++) cheat.send!(kc.publicKey, { t: 'm2p.v', w: 'world', o: 'A', id: `${kb.publicKey}:${i}`, a: 'x', d: null, c: [1e6, 0], r: 0, n: 1 });
    run(net, [a, b, c], 616, 700);
    cheat.send!(kc.publicKey, shot);
    // One signed by a key that plays nowhere.
    const made: Record<string, unknown> = { ...shot, b: stranger.publicKey, id: `${stranger.publicKey}:1` };
    delete made.t;
    delete made.s;
    cheat.send!(kc.publicKey, { ...made, t: 'm2p.v', s: signValue(stranger.secretKey, made) });
    run(net, [a, b, c], 716, 900);
    expect(c.mine<Spot>('spot')!.hp).toBe(99);
  });

  it('an area action hits the things that were inside at its tick, the caster\'s own too, once', () => {
    const net = new Net({ delay: 60, jitter: 0, loss: 0 });
    const [ka, kb, kc] = [generateKeyPair(), generateKeyPair(), generateKeyPair()];
    const sent: Record<string, unknown>[] = [];
    const a = signedWorld(net, ka, sent), b = signedWorld(net, kb), c = signedWorld(net, kc);
    b.move(1); // b walks right: inside at the blast's tick, outside by the time it arrives
    c.move(0);
    run(net, [a, b, c], 0, 400);
    c.move(100);
    run(net, [a, b, c], 416, 432); // c far away now
    const bx = b.mine<Spot>('spot')!.x;
    a.affectArea({ x: bx, y: 0 }, 1.5, 'blast', null); // around b, and a at 0 only if near
    a.affectArea({ x: 0, y: 0 }, 1, 'blast', null); // around a's own spot (and c's old place)
    run(net, [a, b, c], 448, 800);
    expect(b.mine<Spot>('spot')!.hp).toBe(75); // where it was at the blast's tick, though it moved on
    expect(a.mine<Spot>('spot')!.hp).toBe(75); // the caster's own thing inside the second one
    expect(c.mine<Spot>('spot')!.hp).toBe(100); // c had left
    // Carried again by someone else: not applied twice.
    for (const m of sent.filter((x) => x.o === 'A')) net.links(kc.publicKey, true).send!(kb.publicKey, { ...m, h: 1 });
    run(net, [a, b, c], 816, 1000);
    expect(b.mine<Spot>('spot')!.hp).toBe(75);
  });
  it('a thing taken out stays out: a state of it that comes late does not bring it back; one spawned again does', () => {
    const net = new Net({ delay: 20, jitter: 0, loss: 0 });
    const held: { to: string; msg: unknown }[] = [];
    const links = net.links('a'), late: Links = { ...links, broadcast: (msg, o) => ((msg as { o: string; n?: number }).o === 's' && (msg as { n: number }).n === 60 ? void held.push({ to: 'b', msg: structuredClone(msg) }) : links.broadcast(msg, o)) };
    const a = new VerifiedWorld({ me: 'a', links: late, things: { runner }, now: () => net.t, keepalive: 1 });
    const b = new VerifiedWorld({ me: 'b', links: net.links('b'), things: { runner }, now: () => net.t });
    a.spawn('runner', 'bot');
    const run = (from: number, to: number) => {
      for (let t = from; t <= to; t += 16) {
        net.deliver(t);
        a.frame(t);
        b.frame(t);
        if (a.tick === 60 && a.mine('runner', 'bot')) a.despawn('runner', 'bot');
      }
    };
    run(0, 1104);
    expect(held.length).toBeGreaterThan(0);
    expect([...b.view('runner').keys()]).toEqual(['b', 'a']);
    for (const h of held) links.broadcast(h.msg, { reliable: true });
    run(1120, 1200);
    expect([...b.view('runner').keys()]).toEqual(['b', 'a']);
    a.spawn('runner', 'bot');
    run(1216, 1300);
    expect(b.view('runner').has('a/bot')).toBe(true);
  });
});

describe('VerifiedWorld: a player who leaves its screen (a locked phone, a page in the background)', () => {
  const two = (o: { delay?: number } = {}) => {
    const net = new Net({ delay: o.delay ?? 40, jitter: 0, loss: 0 });
    const w = (me: string) => new VerifiedWorld({ me, links: net.links(me), things: { runner }, now: () => net.t });
    return { net, a: w('a'), b: w('b') };
  };
  /** Frames from `from` to `to`; `a` every `every` ms (0: never, its device sleeps and hears nothing). */
  const play = (net: Net, a: VerifiedWorld, b: VerifiedWorld, from: number, to: number, every = 16, look?: (t: number) => void) => {
    let last = -Infinity;
    for (let t = from; t <= to; t += 16) {
      if (!every && t > from + 100) net.cut.add('a'); // (what it sent as it left has arrived)
      else net.cut.delete('a');
      net.deliver(t);
      if (every && t - last >= every) {
        a.frame(t);
        last = t;
      }
      b.frame(t);
      look?.(t);
    }
  };
  const seen = (w: VerifiedWorld, t: number, id = 'a') => w.view<Runner>('runner', t).get(id)!;

  it('a button that was held is let go at once, on every screen, and the others are told it is away', () => {
    const { net, a, b } = two();
    a.move(1);
    play(net, a, b, 0, 1600);
    a.setAway(true);
    const left = a.mine<Runner>('runner')!.x;
    expect(seen(a, 1600)).toMatchObject({ away: true, input: 0 });
    a.move(1); // (a game's loop may go on for a moment)
    a.frame(1616);
    expect(seen(a, 1616)).toMatchObject({ away: true, input: 0 });
    // Its device sleeps: not one frame more. What it sent as it left is enough.
    play(net, a, b, 1616, 4000, 0);
    const there = seen(b, 4000);
    expect(there).toMatchObject({ away: true, echo: true, input: 0 });
    expect(there.state.v).toBe(0);
    expect(there.state.x - left).toBeLessThan(50); // it braked: 8 + 7 + 6…
    // Back: where the others saw it, and nobody sees it jump.
    a.setAway(false);
    let far = 0;
    play(net, a, b, 4016, 5000, 16, (t) => (far = Math.max(far, Math.abs(seen(b, t).state.x - there.state.x))));
    expect(far).toBeLessThan(10);
    expect(seen(b, 5000)).toMatchObject({ away: false, echo: false });
    expect(seen(b, 5000).state.x).toBe(a.mine<Runner>('runner')!.x);
  });

  it('in the background, with a frame a second, its clock and its bots keep up with everyone', () => {
    const { net, a, b } = two();
    a.spawn('runner', 'bot');
    a.move(1, 'runner', 'bot');
    play(net, a, b, 0, 800);
    a.setAway(true);
    let dropped = false, late = 0;
    play(net, a, b, 816, 12_000, 1000, (t) => {
      dropped ||= seen(b, t).echo;
      late = Math.max(late, b.tick - a.tick);
    });
    expect(dropped).toBe(false); // a page there runs once a second: that silence is no news
    expect(late).toBeLessThanOrEqual(64); // (a second at most since its last frame)
    const bot = seen(b, 12_000, 'a/bot');
    expect(bot.exact.v).toBe(8); // still running: nobody was at its buttons before either
    expect(Math.abs(bot.exact.x - (a.mine<Runner>('runner', 'bot')!.x + 8 * (b.tick - a.tick)))).toBeLessThan(80);
  });

  it('back from a sleep, its bots and its own thing are where the others had them', () => {
    const { net, a, b } = two();
    a.spawn('runner', 'bot');
    a.move(1, 'runner', 'bot');
    a.move(1);
    play(net, a, b, 0, 800);
    a.setAway(true);
    play(net, a, b, 816, 8000, 0);
    const bot = seen(b, 8000, 'a/bot').exact.x, own = seen(b, 8000).exact.x;
    a.setAway(false);
    play(net, a, b, 8016, 8064);
    expect(Math.abs(a.mine<Runner>('runner', 'bot')!.x - bot)).toBeLessThan(80); // (a few ticks at 8 each)
    expect(Math.abs(a.mine<Runner>('runner')!.x - own)).toBeLessThan(50);
  });

  it('whatever the game does to a thing nobody moves (a belt it stands on), it did to one that slept; and nobody plays for it, though its kind has an Echo of its own', () => {
    const net = new Net({ delay: 40, jitter: 0, loss: 0 });
    // It stands on a belt; its Echo would run, for a player whose signal drops.
    const belt = own<Runner, number>({ spawn: () => ({ x: 100, v: 0 }), step: (s, i) => ({ x: s.x + 3 + 5 * i, v: 0 }), idle: 0, echo: () => 1 });
    const w = (me: string) => new VerifiedWorld({ me, links: net.links(me), things: { runner: belt }, now: () => net.t });
    const a = w('a'), b = w('b');
    a.move(1);
    play(net, a, b, 0, 800);
    const { x } = a.mine<Runner>('runner')!, from = a.tick;
    a.setAway(true);
    play(net, a, b, 816, 8000, 0);
    const there = seen(b, 8000).exact.x;
    expect(Math.abs(there - (x + 3 * (b.tick - from)))).toBeLessThan(30);
    a.setAway(false);
    play(net, a, b, 8016, 8064);
    expect(Math.abs(a.mine<Runner>('runner')!.x - there)).toBeLessThan(40);
    // One whose signal drops is played by its Echo.
    a.move(0);
    play(net, a, b, 8080, 9000);
    const last = seen(b, 9000).exact.x;
    play(net, a, b, 9016, 12_000, 0);
    expect(seen(b, 12_000).exact.x - last).toBeGreaterThan(3 * 180 + 5 * 100);
  });

  it('back in a match after a reload, its actions are new ones: none is taken for one it did before', () => {
    const { net, a, b } = two();
    play(net, a, b, 0, 400);
    for (let i = 0; i < 3; i++) a.affect('b', 'push', 100);
    play(net, a, b, 416, 1000);
    expect(b.mine<Runner>('runner')!.x).toBe(300);
    vi.setSystemTime(Date.now() + 1000);
    const again = new VerifiedWorld({ me: 'a', links: net.links('a'), things: { runner }, now: () => net.t });
    vi.useRealTimers();
    play(net, again, b, 1016, 1400);
    again.affect('b', 'push', 100);
    play(net, again, b, 1416, 2000);
    expect(b.mine<Runner>('runner')!.x).toBe(400);
  });
});

describe('committeeSize', () => {
  it('none for ambient, one owner for low, then from the accepted risk, at least 2 and at most the candidates', () => {
    const c = (importance: 'ambient' | 'low' | 'normal' | 'high' | 'critical', candidates = 12, cheaters = 0.1) => committeeSize({ importance, cheaters, candidates });
    expect([c('ambient'), c('low'), c('normal'), c('high'), c('critical')]).toEqual([0, 1, 2, 3, 5]);
    expect(c('high', 2)).toBe(2);
    expect(c('normal', 12, 0.001)).toBe(2);
    expect(c('critical', 12, 0.3)).toBe(10);
  });

  it('candidates or cheaters that are not numbers give a size, never NaN: no candidates, and the worst cheaters', () => {
    const c = (candidates: number, cheaters = 0.1) => committeeSize({ importance: 'high', cheaters, candidates });
    expect([c(NaN), c(-1), c(0), c(Infinity)]).toEqual([0, 0, 0, 3]);
    expect(c(12, NaN)).toBe(12);
    expect(c(Infinity, NaN)).toBeGreaterThan(5);
    expect(Number.isFinite(c(Infinity, NaN))).toBe(true);
  });
});
