// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { fnv1a, hashState } from '@mesh2play/core';
import { SimNet } from '@mesh2play/weave';
import { Committee, type Action, type CommitteeOptions, type SharedContext } from '@mesh2play/verified';

// Each test has a state and actions of its own: what they are is not what is tested here.
/* eslint-disable @typescript-eslint/no-explicit-any */
type Step = (s: any, acts: readonly Action<any>[], ctx: SharedContext, me: string, near: readonly any[]) => unknown;

/** Honest players only: whatever happens here, nobody is to be found at fault. */
const keepers = (step: Step, o: { ids?: string[]; engine?: (id: string) => string; spawn?: () => unknown; over?: Partial<CommitteeOptions<any, any>> | ((id: string, now: () => number) => Partial<CommitteeOptions<any, any>>); seed?: number; absent?: Record<string, 'silent' | 'answers'> } = {}) => {
  const sim = new SimNet({ seed: o.seed ?? 1, detectMs: 3000 });
  const ids = o.ids ?? ['k0', 'k1', 'k2'];
  const links = new Map(ids.map((id) => [id, sim.add(id)]));
  for (const a of ids) for (const b of ids) if (a < b) links.get(a)!.hold(b);
  const faults: string[] = [], errors = new Map<string, string>();
  const make = (id: string) => {
    const l = links.get(id)!;
    const c = new Committee<any, any>({
      me: id, id: 'thing', spec: { spawn: o.spawn ?? (() => ({ hits: 0 })), step: (s, acts, near, ctx) => step(s, acts, ctx, id, near) }, links: l, size: 3, tickMs: 100, leaseMs: 1000, now: () => sim.t,
      candidates: () => ids.map((p) => ({ id: p })), sign: (v) => `${id}:${hashState(v)}`, verify: (p, v, s) => s === `${p}:${hashState(v)}`, ...(o.engine ? { engine: o.engine(id) } : {}),
      onFault: (leader, _t, _n, what) => void faults.push(`${leader} ${what}`), onError: (what, e) => void errors.set(`${id} ${what}`, String(e)), ...(typeof o.over === 'function' ? o.over(id, () => sim.t) : o.over),
    });
    l.onMessage((from, m) => void c.receive(from, m));
    return c;
  };
  const cs = new Map<string, ReturnType<typeof make>>();
  for (const id of ids) {
    if (!o.absent?.[id]) cs.set(id, make(id));
    // One that does not run the thing: it says nothing, or only that it does.
    else if (o.absent[id] === 'answers') links.get(id)!.onMessage((from, m) => void ((m as { k?: string }).k === 'w' && links.get(id)!.send(from, { t: 'm2p.cm', i: 'thing', k: 'i' }, { reliable: true })));
  }
  const run = (ms: number) => sim.run(ms, (t) => {
    if (t % 50 === 0) for (const c of cs.values()) c.tick();
  });
  const same = () => new Set([...cs.values()].map((c) => JSON.stringify(c.state))).size === 1;
  return { sim, cs, run, faults, errors, same, leader: () => [...cs.values()].find((c) => c.isLeader)! };
};

describe('nobody honest is taken for a cheat', () => {
  it('a step that changes the state it gets (a slip of the game): said to the developer; the thing does not change, on any screen, and no leader is blamed', () => {
    const w = keepers((s, acts) => {
      for (const a of acts) s.hits += a.data;
      return s;
    });
    w.run(2000);
    for (const c of w.cs.values()) c.act({ name: 'hit', data: 1 });
    w.run(3000);
    expect(w.faults).toEqual([]);
    expect(w.leader().currentTerm).toBe(1);
    expect(w.same()).toBe(true);
    expect(w.errors.get('k1 step')).toMatch(/read only|not extensible/);
  });

  it('an action that breaks the step (made on purpose, or by a bug) runs for nobody and stops nothing: what the others do counts', async () => {
    const w = keepers((s, acts) => ({ hits: s.hits + acts.reduce((n, a) => n + a.data.n, 0), ticks: s.ticks + 1 }), { spawn: () => ({ hits: 0, ticks: 0 }) });
    w.run(2000);
    const at = w.leader().state.ticks;
    let went = '';
    void w.cs.get('k1')!.attempt({ name: 'hit', data: null }).outcome.then((x) => (went = x));
    for (let i = 0; i < 20; i++) {
      w.cs.get('k1')!.act({ name: 'hit', data: i % 2 ? null : { n: 0 / 0 } });
      w.cs.get('k2')!.act({ name: 'hit', data: { n: 1 } });
      w.run(100);
    }
    w.run(2000);
    await Promise.resolve();
    expect(w.leader().state.hits).toBe(20);
    expect(w.leader().state.ticks - at).toBeGreaterThan(35);
    for (const c of w.cs.values()) expect([c.state.hits, c.mismatches]).toEqual([20, 0]);
    expect(w.faults).toEqual([]);
    expect(went).toBe('conflict');
  });

  it('a step that gives what is not plain JSON (NaN, a Map): the tick changes nothing, and it says where', () => {
    for (const [bad, text] of [[() => ({ hits: 0 / 0 }), 'state.hits is NaN'], [() => ({ hits: new Map() }), 'state.hits is a Map'], [() => undefined, 'state is undefined']] as const) {
      const w = keepers(bad as Step);
      w.run(3000);
      expect(w.leader().at).toBeGreaterThan(15);
      expect(w.leader().state).toEqual({ hits: 0 });
      expect(w.faults).toEqual([]);
      expect(w.errors.get('k0 step')).toContain(text);
    }
  });

  it('−0, undefined and what the game changes after: every player has the same as one that came later, with the state sent to it', () => {
    const data = { v: -0, gone: undefined as unknown };
    const w = keepers((s, acts, _ctx, _me, near) => ({ side: 1 / near[0]?.x > 0, dir: acts.length ? acts[0]!.data.v * -1 : s.dir, up: 1 / s.dir > 0, has: 'gone' in s, gone: undefined, seen: s.seen + acts.length }), { spawn: () => ({ dir: 0, seen: 0 }), ids: ['k0', 'k1', 'k2', 'k3'], over: { near: () => [{ id: 'p', x: -0, y: 1 }] } });
    w.run(2000);
    for (let i = 0; i < 40; i++) {
      w.leader().act({ name: 'turn', data });
      data.v = data.v === 0 ? 1 : -0;
      w.run(300);
      // The one that is not in the committee comes in, with the state as sent.
      if (i % 4 === 3) w.leader().handTo([...w.cs.keys()].find((id) => !w.leader().members.includes(id))!);
    }
    expect(w.faults).toEqual([]);
    for (const c of w.cs.values()) expect(c.mismatches).toBe(0);
  });

  it("a step with `Math.sin` between two browsers: the leader is replaced by those that agree, and it is said to be the browser's, not a lie; two of the same browser that disagree is another thing", () => {
    const sin = (me: string, x: number) => Math.sin(x) + (me === 'k1' ? 2e-16 * Math.sign(Math.sin(x)) : 0);
    const step: Step = (s, acts, ctx, me) => ({ hits: s.hits + acts.length, x: sin(me, ctx.tick * 0.7) * 1.5 });
    const w = keepers(step, { engine: (id) => (id === 'k1' ? 'webkit' : 'blink') });
    w.run(8000);
    expect(new Set(w.faults)).toEqual(new Set(['k1 engine']));
    const alike = keepers(step, { engine: () => 'blink' });
    alike.run(8000);
    expect(new Set(alike.faults)).toEqual(new Set(['k1 hash']));
  });

  it('a player cannot get a good leader replaced: floods, actions shown only to the members, two under one number, times that are not true', () => {
    const ways: Record<string, (send: (to: string, a: Record<string, unknown>) => void, i: number, now: number) => void> = {
      'only to the members': (send, i) => ['k1', 'k2'].forEach((to) => send(to, { n: i, data: 1 })),
      'thirty a tick, to all': (send, i) => { for (let j = 0; j < 30; j++) for (const to of ['k0', 'k1', 'k2']) send(to, { n: i * 30 + j, data: 1 }); },
      'thirty a tick, only to the members, each its own': (send, i) => { for (let j = 0; j < 30; j++) send(j % 2 ? 'k1' : 'k2', { n: i * 30 + j, data: 1 }); },
      'thirty a tick, the same to both members, none to the leader': (send, i) => { for (let j = 0; j < 30; j++) for (const to of ['k1', 'k2']) send(to, { n: i * 30 + j, data: 1 }); },
      'two under one number': (send, i) => ['k0', 'k1', 'k2'].forEach((to, k) => send(to, { n: i, data: k + 1 })),
      'made in an hour': (send, i, now) => ['k0', 'k1', 'k2'].forEach((to) => send(to, { n: i, data: 1, at: now + 3_600_000 })),
      'made an hour ago': (send, i, now) => ['k1', 'k2'].forEach((to) => send(to, { n: i, data: 1, at: now - 3_600_000 })),
      'numbers with holes, out of order': (send, i) => ['k1', 'k2'].forEach((to) => send(to, { n: (i * 7919) % 100_000, data: 1 })),
      'attempts': (send, i) => ['k1', 'k2'].forEach((to) => send(to, { n: i, data: 1, attempt: true })),
      'a very long name': (send, i) => ['k1', 'k2'].forEach((to) => send(to, { n: i, data: 1, name: 'x'.repeat(65) })),
    };
    for (const [what, way] of Object.entries(ways)) for (const fair of [0, 150]) {
      const w = keepers((s, acts) => ({ hits: s.hits + acts.filter((a) => a.by !== 'bad').length, bad: s.bad + acts.filter((a) => a.by === 'bad').length }), { spawn: () => ({ hits: 0, bad: 0 }), over: { fair } });
      const bad = w.sim.add('bad');
      for (const id of w.cs.keys()) bad.hold(id);
      w.run(2500);
      const leader = w.leader();
      let i = 0;
      for (let t = 0; t < 20_000; t += 100) {
        way((to, a) => {
          const { n, ...rest } = a;
          const act = { id: `bad:1:${(n as number) + 1}`, by: 'bad', name: 'hit', tick: 0, at: w.sim.t, ...rest };
          bad.send(to, { t: 'm2p.cm', i: 'thing', k: 'a', a: act, s: `bad:${hashState({ t: 'm2p.cm.a/thing', by: 'bad', i: act.id, d: { a: act } })}` }, { reliable: true });
        }, i++, w.sim.t);
        if (i % 10 === 0) w.cs.get('k2')!.act({ name: 'hit', data: 1 });
        w.run(100);
      }
      w.run(3000);
      expect(w.faults, `${what}, fair ${fair}`).toEqual([]);
      expect(w.leader() === leader, what).toBe(true);
      expect(leader.state.hits, what).toBe(20);
    }
  });

  it('a thing starts though those that should start it do not run it: a page that has not opened it, one that says nothing on purpose, one that answers and never leads; and what was done meanwhile counts', () => {
    // Which of the six come first is the thing's: all but two of them, in turn, say nothing.
    for (const how of ['silent', 'answers'] as const) for (const good of [['k0', 'k1'], ['k2', 'k3'], ['k4', 'k5'], ['k1', 'k4']]) {
      const ids = ['k0', 'k1', 'k2', 'k3', 'k4', 'k5'];
      const w = keepers((s, acts) => ({ hits: s.hits + acts.length }), { ids, absent: Object.fromEntries(ids.filter((id) => !good.includes(id)).map((id) => [id, how])) });
      for (const c of w.cs.values()) c.act({ name: 'hit', data: 1 });
      let at = 0;
      for (; at < 60_000 && !w.cs.get(good[0]!)!.leader; at += 100) w.run(100);
      const what = `${how}, ${good.join()} are there: ${at} ms`;
      expect(at, what).toBeLessThan(how === 'silent' ? 5000 : 25_000);
      w.run(4000);
      const l = w.leader();
      expect(l, what).toBeDefined();
      expect(l.state.hits, what).toBe(2);
      for (const c of w.cs.values()) expect(c.leader, what).toBe(l.leader);
      expect(w.faults, what).toEqual([]);
    }
  });

  // Twelve players round a thing: some stand, some run round it at 20 a second, some come and go.
  const at = (i: number, t: number) => (i % 3 === 0 ? { x: i, y: 5 } : i % 3 === 1 ? { x: 30 * Math.cos(t * 0.67 + i), y: 30 * Math.sin(t * 0.67 + i) } : { x: i, y: 40 * Math.sin(t / 2 + i) });
  const crowd = (id: string, now: () => number, o: { lag?: number; sees?: number } = {}) => ({
    near: () => {
      const out = [];
      for (let i = 0; i < 12; i++) {
        // (Each screen sees some of them, each as it was a while ago: up to `lag` ms, its own way.)
        const h = fnv1a(`${id}${i}`);
        if (h % 100 < (o.sees ?? 100)) out.push(at(i, (now() - (h % (o.lag ?? 1))) / 1000));
      }
      return out;
    },
  });

  it('screens that see different players, late and rounded, never take a leader for one that lies about where they are', () => {
    for (let seed = 1; seed <= 12; seed++) for (const [lag, sees] of [[100, 100], [800, 100], [400, 70], [1200, 80]] as const) {
      const w = keepers((s) => ({ hits: s.hits }), { ids: ['k0', 'k1', 'k2', 'k3', 'k4'], seed, over: (id, now) => ({ size: 5, ...crowd(`${id}|${seed}`, now, { lag, sees }) }) });
      w.run(30_000);
      expect(w.faults, `seed ${seed}, ${lag} ms, ${sees} %`).toEqual([]);
    }
  }, 60_000);

  it('a leader that says nobody is near, or that everybody is elsewhere, is replaced in seconds, and the thing goes on by where they are; one player alone against the rest replaces nobody', () => {
    const lies: Record<string, (p: { x: number; y: number }[]) => { x: number; y: number }[]> = { nobody: () => [], elsewhere: (p) => p.map((q) => ({ x: q.x + 500, y: q.y })), one: () => [{ x: 900, y: 900 }] };
    for (const [name, lie] of Object.entries(lies)) {
      let liar = '';
      const w = keepers((_s, _a, _c, _m, near) => ({ hits: near.length }), { over: (id, now) => ({ near: () => (id === liar ? lie(crowd(id, now, { lag: 300 }).near()) : crowd(id, now, { lag: 300 }).near()) }) });
      w.run(5000);
      const was = (liar = w.leader() === w.cs.get('k0') ? 'k0' : w.leader() === w.cs.get('k1') ? 'k1' : 'k2');
      w.run(8000);
      expect(new Set(w.faults), name).toEqual(new Set([`${was} places`]));
      expect(w.leader(), name).not.toBe(w.cs.get(was));
      expect(w.leader().state.hits, name).toBe(12);
      // The liar is a member now: what it alone sees replaces nobody.
      const n = w.faults.length;
      w.run(20_000);
      expect(w.faults.length, name).toBe(n);
    }
  });

  it('a game that gives each screen other places (its own bug): one change of leader every two minutes at most, not one after another', () => {
    const w = keepers((s) => ({ hits: s.hits }), { ids: Array.from({ length: 8 }, (_, i) => `k${i}`), over: (id) => ({ near: () => [{ x: Number(id[1]) * 1000, y: 0 }, { x: Number(id[1]) * 1000 + 5, y: 0 }] }) });
    w.run(60_000);
    expect(new Set(w.faults).size).toBe(1);
    expect(w.leader().currentTerm).toBeLessThanOrEqual(3);
  });

  it('settings that change while it runs: the same tick on every member; a leader that did not get them is replaced without being taken for a liar', () => {
    // Every hit gives what the settings say at its tick: 1, then 2 from ten seconds on.
    const rates = [{ gold: 1 }, { gold: 2 }] as const;
    const at = (t: number, from: number) => rates[t >= from ? 1 : 0];
    const step: Step = (s, acts, ctx) => ({ hits: s.hits + acts.length * ((ctx.config.gold as number | undefined) ?? 0), ticks: s.ticks + 1 });
    const spawn = () => ({ hits: 0, ticks: 0 });
    for (let seed = 1; seed <= 20; seed++) {
      const w = keepers(step, { seed, spawn, over: { config: (t: number) => at(t, 10_000) } });
      for (let i = 0; i < 200; i++) {
        for (const c of w.cs.values()) if (i % 3 === 0) c.act({ name: 'hit', data: 1 });
        w.run(100);
      }
      w.run(2000);
      expect([w.faults, [...w.cs.values()].map((c) => c.mismatches), new Set([...w.cs.values()].map((c) => c.state.hits)).size], `seed ${seed}`).toEqual([[], [0, 0, 0], 1]);
      expect(w.leader().state.hits).toBeGreaterThan(201);
    }
    // One of them is still on the old ones.
    let behind = '';
    const w = keepers(step, { spawn, over: (id) => ({ config: (t: number) => (id === behind ? rates[0] : at(t, 10_000)) }) });
    w.run(5000);
    behind = [...w.cs].find(([, c]) => c.isLeader)![0];
    for (let i = 0; i < 150; i++) {
      w.cs.get('k1')!.act({ name: 'hit', data: 1 });
      w.run(100);
    }
    expect(new Set(w.faults)).toEqual(new Set([`${behind} stale`]));
    expect(w.leader()).not.toBe(w.cs.get(behind));
  });
});
