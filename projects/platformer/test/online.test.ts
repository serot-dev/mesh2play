// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { BODIES } from '../src/rules/bodies';
import { ContactMemo, contacts } from '../src/rules/online';
import { RaceSim, soloStart, standings, type RaceSetup, type RaceState } from '../src/rules/race';
import { SPRINT } from '../src/tracks/sprint';
import { Track } from '../src/rules/track';
import { Net, race, room } from './online-net';

describe('the race online: nobody waits for anybody', () => {
  it('four screens and a bot, 100 ± 50 ms and 10 % loss: everyone ends the race with the same results', async () => {
    const net = new Net({ delay: 100, jitter: 50, loss: 0.1 });
    const players = await room(net, 4);
    // What a runner is told to do is in whole numbers, as the rules take it: never from a place
    // drawn between two (a push or a swap would be lost).
    const odd: unknown[] = [];
    for (const p of players) p.world.on('affected', (a) => {
      if (Object.values((a.data ?? {}) as object).some((v) => typeof v === 'number' && !Number.isInteger(v))) odd.push([a.name, a.data]);
    });
    const { races, ticks } = await race(net, players, { bots: 1, seconds: 90 });
    expect(odd).toEqual([]);
    for (const r of races) expect(r.state!.phase).toBe('done');
    // The results come from what each runner's own screen sent: the same places and times everywhere.
    const order = standings(races[0]!.known!);
    expect(order).toHaveLength(5);
    for (const r of races) expect(standings(r.known!)).toEqual(order);
    for (const id of order) {
      const finishes = new Set(races.map((r) => r.known!.runners[id]!.finish));
      expect(finishes.size, id).toBe(1);
      // Every person finishes; the bot may still be running when the last person finishes (the race
      // waits for no bot), stopped where it is on every screen alike.
      if (!id.startsWith('bot-')) expect([...finishes][0], id).toBeGreaterThan(0);
    }
    // Every screen ran every tick on time (never held back by anyone): one tick each 16.7 ms.
    for (const tk of ticks) for (let i = 1; i < tk.length; i++) expect(tk[i]! - tk[i - 1]!).toBeLessThanOrEqual(2);
    for (const p of players) expect(p.world.net().waits).toBe(0);
  }, 120_000);

  it('a runner hit just before the line on its own screen: every screen shows the same results the moment the race ends there', async () => {
    const net = new Net({ delay: 250, jitter: 100, loss: 0.1 });
    const players = await room(net, 3);
    const gates = new Track(SPRINT).gates;
    const line = gates[gates.length - 1]!.x;
    const hit = new Set<number>();
    // What each screen shows as results: taken once, when the race ends on it (as the game does).
    const shown = new Map<number, string[]>();
    const { races } = await race(net, players, {
      seconds: 120,
      each: (_t, rs) =>
        rs.forEach((r, i) => {
          // A fireball reaches each runner a few steps before the line (more than the fastest runs in
          // a frame of two ticks), on its own screen only: the others learn of it a quarter of a
          // second later.
          const w = players[i]!.world;
          const mine = w.view<RaceState>('runner').get(w.me)?.state;
          const me = mine?.runners[w.me];
          if (me && !hit.has(i) && me.finish < 0 && me.x + BODIES[me.body].w / 2 >= line - 80) {
            hit.add(i);
            w.affect(w.me, 'hit', { kind: 'fireball', vx: -6 }, 'runner');
          }
          const s = r.known;
          if (!shown.has(i) && r.state?.phase === 'done' && s) shown.set(i, standings(s).map((id) => `${id}:${s.runners[id]!.finish}`));
        }),
    });
    expect(hit.size).toBe(3);
    for (const r of races) expect(r.state!.phase).toBe('done');
    expect(shown.size).toBe(3);
    for (const i of [1, 2]) expect(shown.get(i)).toEqual(shown.get(0));
  }, 120_000);

  it('a screen cut off for 5 seconds: the others never stop, it races on as an Echo, then it is back', async () => {
    const net = new Net({ delay: 60, jitter: 20, loss: 0 });
    const players = await room(net, 3);
    const cutId = players[2]!.world.me;
    let echoed = false, backAt = -1;
    const { races, ticks } = await race(net, players, {
      seconds: 90,
      each: (t, rs) => {
        if (t >= 6000 && t < 11_000) net.cut.add(cutId);
        else net.cut.delete(cutId);
        const seen = players[0]!.world.view<RaceState>('runner').get(cutId);
        if (t > 7000 && t < 11_000 && seen?.echo) echoed = true;
        if (t > 11_000 && backAt < 0 && seen && !seen.echo) backAt = t;
        void rs;
      },
    });
    expect(echoed).toBe(true);
    expect(backAt).toBeGreaterThan(11_000);
    expect(backAt).toBeLessThan(12_500);
    // The others' ticks went on at the clock's pace all along, cut or not.
    for (const tk of ticks.slice(0, 2)) for (let i = 1; i < tk.length; i++) expect(tk[i]! - tk[i - 1]!).toBeLessThanOrEqual(2);
    for (const r of races) expect(r.state!.phase).toBe('done');
    const order = standings(races[0]!.known!);
    for (const r of races) expect(standings(r.known!)).toEqual(order);
    for (const id of order) expect(new Set(races.map((r) => r.known!.runners[id]!.finish)).size, id).toBe(1);
  }, 120_000);

  it('a player who leaves is out of every screen at once, and the race ends without waiting for it', async () => {
    const net = new Net({ delay: 40, jitter: 10, loss: 0 });
    const players = await room(net, 3);
    const leaver = players[2]!.world.me;
    let left = false;
    const { races } = await race(net, players.slice(0, 3), {
      seconds: 90,
      each: (t, rs) => {
        if (!left && t > 5000) {
          left = true;
          rs[2]!.leave();
        }
      },
    });
    for (const r of races.slice(0, 2)) {
      expect(r.state!.phase).toBe('done');
      expect(r.known!.runners[leaver]!.gone).toBe(true);
      expect(r.known!.runners[leaver]!.finish).toBe(-1);
    }
    expect(standings(races[0]!.known!)).toEqual(standings(races[1]!.known!));
  }, 120_000);
});

describe('what runners do to each other online', () => {
  const setup: RaceSetup = { track: SPRINT, players: [{ id: 'a', body: 'short' }, { id: 'b', body: 'heavy' }], seed: 1 };
  const sim = new RaceSim(setup);
  /** A runner's race well into the race, with its runner at `x`. */
  const at = (id: string, x: number): RaceState => {
    const s = soloStart(setup, id);
    s.tick = 400;
    s.phase = 'race';
    Object.assign(s.runners[id]!, { x, y: s.runners[id]!.y });
    return s;
  };
  const apply = (s: RaceState, name: string, data: unknown, by: string, self: boolean) => {
    sim.restore(s);
    sim.apply(name, data, by, self);
    return sim.state;
  };
  const seen = (s: RaceState) => ({ thing: s.order[0]!, owner: s.order[0]!, name: '', state: s });

  it('a fireball reaching a runner: its screen applies the hit, and the fireball goes for everyone', () => {
    const a = at('a', 1000);
    const b = at('b', 1400);
    const r = a.runners.a!;
    b.fireballs.push({ n: 3, x: r.x + 10, y: r.y + 10, vx: -16, vy: 0, owner: 'b', life: 100 });
    const memo = new ContactMemo();
    const out = contacts({ ...seen(a) }, [seen(b)], ['b', 'a'], memo);
    expect(out).toEqual([
      { self: true, player: 'a', thing: '', action: 'hit', data: { kind: 'fireball', vx: -6 } },
      { self: false, player: 'b', thing: '', action: 'gone', data: { what: 'fireball', n: 3 } },
    ]);
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo)).toEqual([]); // once
    expect(apply(a, 'hit', { kind: 'fireball', vx: -6 }, 'a', true).runners.a!.stun).toBeGreaterThan(0);
    expect(apply(a, 'hit', { kind: 'fireball', vx: -6 }, 'b', false).runners.a!.stun).toBe(0); // only its own screen decides a hit
    expect(apply(b, 'gone', { what: 'fireball', n: 3 }, 'a', false).fireballs).toHaveLength(0);
  });

  it('a dropped coin goes to the first who asks its owner, and is counted once', () => {
    const a = at('a', 1000);
    let b = at('b', 1600);
    b.loose.push({ n: 5, x: a.runners.a!.x + 20, y: a.runners.a!.y + 20, vx: 0, vy: 0, from: 'b', at: 380 });
    const memo = new ContactMemo();
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo)).toContainEqual({ self: false, player: 'b', thing: '', action: 'take', data: { n: 5, to: 'a' } });
    b = apply(b, 'take', { n: 5, to: 'a' }, 'a', false);
    expect(b.loose).toHaveLength(0);
    const again = apply(b, 'take', { n: 5, to: 'c' }, 'c', false); // someone else, a moment later: nothing left
    expect(again.gave).toEqual([{ n: 5, to: 'a', tick: 400 }]);
    const credit = contacts(seen(a), [seen(b)], ['b', 'a'], memo);
    expect(credit).toContainEqual({ self: true, player: 'a', thing: '', action: 'coin', data: {} });
    expect(contacts(seen(a), [seen(b)], ['b', 'a'], memo).filter((c) => c.action === 'coin')).toEqual([]);
    expect(apply(a, 'coin', {}, 'a', true).runners.a!.coins).toBe(1);
    expect(apply(a, 'coin', {}, 'b', false).runners.a!.coins).toBe(0); // nobody else gives coins
  });

  it('two pressed together push each other for a moment, then go through each other until they have been apart', () => {
    const memo = new ContactMemo();
    const pushed = (tick: number, gap: number) => {
      const a = at('a', 1000), b = at('b', 1000 + gap);
      a.tick = b.tick = tick;
      b.runners.b!.y = a.runners.a!.y + BODIES.short.h - BODIES.heavy.h;
      return contacts(seen(a), [seen(b)], ['b', 'a'], memo).some((c) => c.action === 'push');
    };
    const ticks = (from: number, to: number, gap: number) => Array.from({ length: to - from }, (_, k) => pushed(from + k, gap));
    expect(ticks(400, 440, 20)).not.toContain(false);
    expect(ticks(441, 700, 20)).not.toContain(true); // nobody blocks the way for ever
    expect(ticks(700, 720, 300)).not.toContain(true); // apart
    expect(pushed(721, 20)).toBe(false); // not for long enough
    expect(ticks(722, 760, 300)).not.toContain(true);
    expect(pushed(761, 20)).toBe(true);
  });

  it('a swap used while standing on somebody: only the swap, not a jump to where that head was', () => {
    const a = at('a', 1000), b = at('b', 1010), c = at('b', 3000);
    c.order = ['c'];
    c.runners = { c: { ...c.runners.b!, body: 'short' } };
    a.runners.a!.y = b.runners.b!.y - BODIES.short.h + 5;
    expect(contacts(seen(a), [seen(b), seen(c)], ['c', 'a', 'b'], new ContactMemo())).toEqual([{ self: true, player: 'a', thing: '', action: 'push', data: { y: b.runners.b!.y - BODIES.short.h } }]);
    a.casts = [{ n: 1, item: 'swap', tick: 399 }];
    const out = contacts(seen(a), [seen(b), seen(c)], ['c', 'a', 'b'], new ContactMemo());
    expect(out.map((x) => [x.player, x.action])).toEqual([['a', 'swap'], ['c', 'swap']]);
    // The same if the swap is another's, and comes in the tick of the push: a push moves a runner a little, or nothing.
    const { x, y } = apply(a, 'swap', out[0]!.data, 'a', true).runners.a!;
    expect(x).toBeGreaterThan(2900);
    for (const far of [{ y: y - 500 }, { y: y + 500 }, { dx: 150 }]) {
      const s = structuredClone(sim.state), r = apply(s, 'push', far, 'a', true).runners.a!;
      expect([r.x, r.y], JSON.stringify(far)).toEqual([x, y]);
    }
    const thrown = apply(at('a', 1000), 'hit', { kind: 'mine', vx: 40, vy: -40 }, 'a', true).runners.a!;
    expect([thrown.stun > 0, thrown.vx, thrown.vy]).toEqual([true, 0, 0]);
  });

  it('nobody bumps into an Echo, stands on it or swaps with it; nor into its runner when it is back in the same place, until they part', () => {
    const memo = new ContactMemo();
    const meet = (tick: number, gap: number, echo: boolean) => {
      const a = at('a', 1000), b = at('b', 1000 + gap);
      a.tick = b.tick = tick;
      b.runners.b!.y = a.runners.a!.y + BODIES.short.h - BODIES.heavy.h;
      return contacts(seen(a), [{ ...seen(b), echo }], ['b', 'a'], memo).length;
    };
    for (let t = 400; t < 500; t++) expect(meet(t, 20, true)).toBe(0);
    for (let t = 500; t < 600; t++) expect(meet(t, 20, false)).toBe(0);
    for (let t = 600; t < 640; t++) expect(meet(t, 300, false)).toBe(0);
    expect(meet(640, 20, false)).toBe(1);
    const a = at('a', 1000), b = at('b', 1010), c = at('b', 3000);
    a.runners.a!.y = b.runners.b!.y - BODIES.short.h + 5;
    expect(contacts(seen(a), [{ ...seen(b), echo: true }], ['b', 'a'], new ContactMemo())).toEqual([]);
    // The swap is with the nearest ahead that is there; with nobody, nothing.
    a.casts = [{ n: 1, item: 'swap', tick: 399 }];
    c.order = ['c'];
    c.runners = { c: c.runners.b! };
    const swap = (cThere: boolean) => contacts(seen(a), [{ ...seen(b), echo: true }, { ...seen(c), echo: !cThere }], ['c', 'b', 'a'], new ContactMemo()).map((x) => x.player);
    expect([swap(true), swap(false)]).toEqual([['a', 'c'], []]);
  });

  it('items that need the others are aimed by whoever used them; pushes move the lighter runner more', () => {
    const a = at('a', 1000);
    const b = at('b', 3000);
    a.casts = [{ n: 1, item: 'bolt', tick: 399 }, { n: 2, item: 'comet', tick: 399 }];
    const out = contacts(seen(a), [seen(b)], ['b', 'a'], new ContactMemo());
    expect(out).toContainEqual({ self: false, player: 'b', thing: '', action: 'bolt', data: {} });
    expect(out).toContainEqual({ self: false, player: 'b', thing: '', action: 'comet', data: { at: 399 + 120 } });
    expect(apply(b, 'bolt', {}, 'a', false).runners.b!.slowUntil).toBeGreaterThan(400);
    // Side by side, overlapping: the short one (a) is pushed further than the heavy one (b) would be.
    const near = at('b', a.runners.a!.x + 20);
    near.runners.b!.y = a.runners.a!.y + BODIES.short.h - BODIES.heavy.h; // feet on the same ground
    const pa = contacts(seen(a), [seen(near)], ['b', 'a'], new ContactMemo()).find((c) => c.action === 'push');
    const pb = contacts(seen(near), [seen(a)], ['b', 'a'], new ContactMemo()).find((c) => c.action === 'push');
    expect(Math.abs(pa!.data.dx as number)).toBeGreaterThan(Math.abs(pb!.data.dx as number));
  });
});
