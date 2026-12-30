// Mesh2Play — developed by Serot.Dev — MIT License
/** A shared thing: who keeps it, what it gives, and how it sleeps and wakes. */
import { describe, expect, it } from 'vitest';
import type { World } from 'mesh2play';
import { fnv1a } from '@mesh2play/core';
import { dragon, fast, ghost, play, setup, wait, type Dragon } from './players';

describe('joinWorld: a shared thing (a committee)', () => {
  it('a boss kept by three of the room: every screen sees it, every hit counts once, and its leader leaving pauses nobody', async () => {
    const { join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const others = [];
    for (let i = 0; i < 4; i++) others.push(await join({ room: { join: a.room!.code } }));
    const worlds = [a, ...others];
    await play(worlds, 600);
    const bosses = worlds.map((w) => w.shared<Dragon, { damage: number }>('dragon', dragon));
    await play(worlds, 2500);
    const leader = bosses.find((b, i) => b.leader === worlds[i]!.me)!;
    expect(leader.members.length).toBe(3);
    for (let k = 0; k < 4; k++) {
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 250);
    }
    await play(worlds, 800);
    for (const b of bosses) expect(b.state).toEqual({ hp: 10_000 - 7 * 20, hits: 20 });
    expect(leader.confirmed).toBeGreaterThan(leader.tick - 10);
    // The leader leaves: another member carries on from the last tick.
    const gone = worlds[bosses.indexOf(leader)]!;
    await gone.leave();
    const left = worlds.filter((w) => w !== gone);
    const rest = bosses.filter((b) => b !== leader);
    await play(left, 2500);
    for (let k = 0; k < 3; k++) {
      for (const b of rest) b.act('hit', { damage: 7 });
      await play(left, 250);
    }
    await play(left, 1000);
    const next = rest.find((b, i) => b.leader === left[i]!.me);
    expect(next).toBeDefined();
    expect(next!.members).not.toContain(gone.me);
    for (const b of rest) expect(b.state).toEqual({ hp: 10_000 - 7 * 32, hits: 32 });
  }, 30_000);

  for (const who of ['leader', 'substitute', 'member'] as const) {
    it(`its ${who} dies and comes back elsewhere (the game's keep says no): out of the committee at once, the lead goes on, every hit counts once`, async () => {
      const { join } = setup();
      const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
      const others = [];
      for (let i = 0; i < 4; i++) others.push(await join({ room: { join: a.room!.code } }));
      const worlds = [a, ...others];
      await play(worlds, 600);
      const dead = new Set<string>();
      const bosses = worlds.map((w) => w.shared<Dragon, { damage: number }>('dragon', { ...dragon, size: 3, keep: (p) => !dead.has(p) }));
      await play(worlds, 2500);
      const lead = bosses.find((b, i) => b.leader === worlds[i]!.me)!;
      const members = (lead as unknown as { members: readonly string[] }).members;
      const gone = who === 'leader' ? lead.leader! : who === 'substitute' ? members[1]! : members[2]!;
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 300);
      // Killed: every screen's `keep` says so (its player comes back far from the lair).
      dead.add(gone);
      await play(worlds, 1000);
      for (const [i, b] of bosses.entries()) {
        expect(b.leader, who).not.toBe(gone);
        expect((b as unknown as { members: readonly string[] }).members, `${who}: screen ${i}${worlds[i]!.me === gone ? ' (its own)' : ''}, leader ${b.leader === worlds[i]!.me}`).not.toContain(gone);
      }
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 1000);
      for (const b of bosses) expect(b.state, who).toEqual({ hp: 10_000 - 7 * 10, hits: 10 });
    }, 30_000);
  }

  it("its leader's tab goes to the background: the lead goes to its substitute at once, and every hit counts once", async () => {
    // A page the test can send to the background.
    const fns = new Set<() => void>();
    const doc = { visibilityState: 'visible', addEventListener: (_: string, f: () => void) => fns.add(f), removeEventListener: (_: string, f: () => void) => fns.delete(f) };
    (globalThis as { document?: unknown }).document = doc;
    try {
      const { join } = setup();
      const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
      const others = [];
      for (let i = 0; i < 3; i++) others.push(await join({ room: { join: a.room!.code } }));
      const worlds = [a, ...others];
      await play(worlds, 600);
      const bosses = worlds.map((w) => w.shared<Dragon, { damage: number }>('dragon', dragon));
      await play(worlds, 2500);
      const leader = bosses.find((b, i) => b.leader === worlds[i]!.me)!;
      const sub = (leader as unknown as { members: readonly string[] }).members[1]!;
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 300);
      // Only the leader's page goes to the background: the others are told nothing.
      doc.visibilityState = 'hidden';
      const leaderWorld = worlds[bosses.indexOf(leader)]!;
      for (const f of [...fns]) f();
      doc.visibilityState = 'visible';
      await play(worlds, 1000);
      for (const b of bosses) expect(b.leader).toBe(sub);
      expect(leaderWorld.me).not.toBe(sub);
      for (const b of bosses) b.act('hit', { damage: 7 });
      await play(worlds, 1000);
      for (const b of bosses) expect(b.state).toEqual({ hp: 10_000 - 7 * 8, hits: 8 });
    } finally {
      delete (globalThis as { document?: unknown }).document;
    }
  }, 30_000);

  it("outside its committee a screen never stops: while the leader's states are late it runs the thing on by itself, then the leader's replace it, never a tick back", async () => {
    type Clock = { t: number; hits: number };
    // Every message 120 ms on the way: more than a tick.
    const { bus, join } = setup(undefined, 120);
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    await play(worlds, 800);
    const things = worlds.map((w) => w.shared<Clock, never>('clock', { spawn: () => ({ t: 0, hits: 0 }), step: (c, acts, _near, ctx) => ({ t: ctx.tick, hits: c.hits + acts.length }), size: 3 }));
    await play(worlds, 3000);
    const leader = things.find((x, i) => x.leader === worlds[i]!.me)!;
    const lw = worlds[things.indexOf(leader)]!;
    const outside = things.filter((x, i) => !x.members.includes(worlds[i]!.me));
    expect(outside.length).toBe(2);
    let back = 0, wrong = 0, stopped = 0;
    const last = new Map<object, { n: number; at: number }>();
    for (const x of outside) x.onState((st, n) => {
      const was = last.get(x);
      if (was && n < was.n) back++;
      last.set(x, { n, at: Date.now() });
      if (st.t !== n) wrong++;
    });
    const watch = async (ms: number) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        for (const w of worlds) w.frame();
        for (const x of outside) if (Date.now() - (last.get(x)?.at ?? Date.now()) > 350) stopped++;
        await wait(10);
      }
    };
    await watch(1000);
    // Its states stop coming for 800 ms (a busy tab, a stalled link): nobody outside stops seeing it.
    bus.muted.add(lw.me);
    await watch(800);
    expect(outside.every((x) => x.predicted)).toBe(true);
    bus.muted.delete(lw.me);
    await watch(1500);
    expect(stopped).toBe(0);
    expect(back).toBe(0);
    expect(wrong).toBe(0);
    for (const w of worlds) await w.leave();
  }, 30_000);

  it('a player that goes into the committee, or out of it, never sees an older state: it goes on from the last it showed', async () => {
    type Clock = { t: number };
    for (const crowd of [false, true]) {
      const { join } = setup(undefined, 120);
      const worlds: World[] = [];
      if (crowd) {
        // Each sees only the nearest: who is chosen may have no link with the leader yet.
        for (let i = 0; i < 9; i++) {
          const w = await join({ things: { ghost }, sight: 25, grain: 10 });
          w.move({ at: [i * 10, 0] });
          worlds.push(w);
        }
      } else {
        worlds.push(await join({ room: { create: { type: 'party', visibility: 'private' } } }));
        for (let i = 0; i < 5; i++) worlds.push(await join({ room: { join: worlds[0]!.room!.code } }));
      }
      await play(worlds, 1500);
      const out = new Set<string>();
      const things = worlds.map((w) => w.shared<Clock, never>('clock', {
        ...(crowd ? { crowd: true } : {}), spawn: () => ({ t: 0 }), step: (_, __, ___, ctx) => ({ t: ctx.tick }), size: 3, keep: (p) => !out.has(p),
      }));
      await play(worlds, 4000);
      const last = things.map((x) => ({ n: x.tick, at: Date.now() }));
      let back = 0, stopped = 0, wrong = 0, ins = 0, outs = 0;
      const was = things.map((x, i) => x.members.includes(worlds[i]!.me));
      const watch = async (ms: number) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          for (const w of worlds) w.frame();
          for (const [i, x] of things.entries()) {
            const n = x.tick, l = last[i]!;
            if (n < l.n) back++;
            if (x.state.t !== n) wrong++;
            if (n !== l.n) last[i] = { n, at: Date.now() };
            else if (Date.now() - l.at > 600) stopped++;
            const m = x.members.includes(worlds[i]!.me);
            if (m && !was[i]) ins++;
            if (!m && was[i]) outs++;
            was[i] = m;
          }
          await wait(10);
        }
      };
      // One of its members after another may keep it no longer (killed, and back elsewhere), and may again later.
      for (let k = 0; k < 6; k++) {
        const members = things.find((x, i) => x.leader === worlds[i]!.me)?.members ?? things[0]!.members;
        out.clear();
        out.add(members[k % 2 ? 1 : 2] ?? members[0]!);
        await watch(1500);
      }
      const what = `crowd ${crowd}, ${ins} in, ${outs} out`;
      expect(ins, what).toBeGreaterThan(1);
      expect(outs, what).toBeGreaterThan(1);
      expect({ back, stopped, wrong }, what).toEqual({ back: 0, stopped: 0, wrong: 0 });
      for (const w of worlds) await w.leave();
    }
  }, 60_000);

  it('a player taken out of the committee that is never told (what its members say does not reach it) goes on with what the crowd shows it, and never stops', async () => {
    type Clock = { t: number };
    const { bus, join } = setup(undefined, 40);
    const worlds: World[] = [];
    for (let i = 0; i < 9; i++) {
      const w = await join({ things: { ghost }, sight: 25, grain: 10 });
      w.move({ at: [i * 10, 0] });
      worlds.push(w);
    }
    await play(worlds, 1500);
    const out = new Set<string>();
    const things = worlds.map((w) => w.shared<Clock, never>('clock', { crowd: true, spawn: () => ({ t: 0 }), step: (_, __, ___, ctx) => ({ t: ctx.tick }), size: 3, keep: (p) => !out.has(p) }));
    await play(worlds, 4000);
    const li = things.findIndex((x, i) => x.leader === worlds[i]!.me);
    const who = things[li]!.members[2]!, x = things[worlds.findIndex((w) => w.me === who)]!;
    expect(x.members).toContain(who);
    // Nothing of the committees' reaches it any more (only what comes down the trees), and it is taken out.
    bus.lost = (_from, to, kind) => to === who && kind === 'm2p.cm';
    out.add(who);
    let last = { n: x.tick, at: Date.now() }, longest = 0, back = 0;
    const end = Date.now() + 14_000;
    while (Date.now() < end) {
      for (const w of worlds) w.frame();
      const n = x.tick;
      if (n < last.n) back++;
      if (n !== last.n) {
        longest = Math.max(longest, Date.now() - last.at);
        last = { n, at: Date.now() };
      } else longest = Math.max(longest, Date.now() - last.at);
      await wait(10);
    }
    expect({ longest: longest < 700, back }, `${longest} ms`).toEqual({ longest: true, back: 0 });
    expect(x.members).not.toContain(who);
    expect(x.leader).toBe(things[li]!.leader);
    for (const w of worlds) await w.leave();
  }, 40_000);

  it("its leader is the member nearest the others on the Netmap (one far hands the lead over), and one that claims a place nearer than its round trips is never handed it", async () => {
    const clock = { t: Date.now() };
    const { bus, join } = setup(clock);
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    // The committee as every screen works it out (rendezvous hashing): the first leads at first.
    const score = (id: string) => -Math.log((fnv1a(`dragon@${a.room!.id}/1|${id}`) + 0.5) / 4294967296);
    const [first, second, third, ...rest] = worlds.map((w) => w.me).sort((x, y) => score(x) - score(y));
    // The first is far, the second far too but says it is the nearest of all, the rest near.
    bus.places.set(first!, { x: 0, y: 0, h: 600 });
    bus.places.set(second!, { x: 0, y: 0, h: 900 });
    bus.claims.set(second!, { x: 0, y: 0, h: 0.1 });
    for (const [i, id] of [third!, ...rest].entries()) bus.places.set(id, { x: 0, y: 0, h: 5 + 5 * i });
    await fast(worlds, clock, 600);
    const things = worlds.map((w) => w.shared<Dragon, { damage: number }>('dragon', dragon));
    const leaders: string[] = [];
    for (let i = 0; i < 50; i++) {
      await fast(worlds, clock, 500);
      for (const x of things) x.act('hit', { damage: 1 });
      const l = things[0]!.leader;
      if (l && l !== leaders[leaders.length - 1]) leaders.push(l);
    }
    await fast(worlds, clock, 2000);
    // The far one led first, then handed the lead to the near one (never to the one that lied).
    expect(leaders).toEqual([first, third]);
    for (const x of things) expect(x.state.hits).toBe(5 * 50);
    for (const w of worlds) await w.leave();
  }, 60_000);

  it('a thing nobody owns (the weather): every screen works out the same state from the hub\'s time, with no message, told once a tick', async () => {
    const clock = { t: 1_000_000 };
    const { bus, join } = setup(clock);
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const b = await join({ room: { join: a.room!.code } });
    await fast([a, b], clock, 600);
    type Weather = { sky: 'clear' | 'rain'; wind: number };
    const at = (tick: number, ctx: { random(): number }): Weather => ({ sky: Math.floor(tick / 30) % 2 ? 'rain' : 'clear', wind: Math.round(ctx.random() * 100) });
    const sent = [...bus.sent.values()].reduce((x, y) => x + y, 0);
    const skies = [a, b].map((w) => w.ambient<Weather>('weather', { at }));
    const told: number[] = [];
    skies[0]!.onState((_, tick) => told.push(tick));
    for (let i = 0; i < 10; i++) {
      await fast([a, b], clock, 1000);
      expect(skies[0]!.state).toEqual(skies[1]!.state);
      expect(skies[0]!.tick).toBe(Math.floor(clock.t / 1000));
    }
    // Once a tick: the one it was at, then each of the ten after.
    expect(told.length).toBe(11);
    expect(new Set(told).size).toBe(11);
    // No message for it (the room's own messages aside).
    expect([...bus.sent.entries()].filter(([k]) => k.includes('amb')).length).toBe(0);
    expect(sent).toBeGreaterThan(0);
    expect(() => a.shared('weather2', { importance: 'ambient', spawn: () => 0, step: (x: number) => x })).toThrow(/world.ambient/);
    for (const w of [a, b]) await w.leave();
  }, 30_000);

  it('a door nobody touches is quiet: its committee sends a tick now and then, the others get its state once a second, and the first use after it shows on every screen at once', async () => {
    type Door = { open: boolean; uses: number };
    const { bus, join } = setup();
    const a = await join({ room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 5; i++) worlds.push(await join({ room: { join: a.room!.code } }));
    await play(worlds, 600);
    const doors = worlds.map((w) => w.shared<Door, null>('door', { spawn: () => ({ open: false, uses: 0 }), step: (d, acts) => (acts.length ? { open: !d.open, uses: d.uses + acts.length } : d), size: 3 }));
    await play(worlds, 3000);
    const count = () => (bus.sent.get('m2p.sh') ?? 0) + (bus.sent.get('m2p.cm') ?? 0);
    const from = count();
    await play(worlds, 3000);
    // Ten ticks a second would be about 100 messages a second here (each tick to two members and
    // back, and the state to three players); quiet, a few (more on a busy machine: this one runs in real time).
    const perSecond = (count() - from) / 3;
    if (process.env.QUIET_SHOW) console.log(`door: ${perSecond.toFixed(1)} messages a second`);
    expect(perSecond).toBeLessThanOrEqual(30);
    doors[4]!.act('use', null);
    await play(worlds, 400);
    for (const d of doors) expect(d.state).toEqual({ open: true, uses: 1 });
    for (const w of worlds) await w.leave();
  }, 30_000);

  it('a chest picked: once the tick is confirmed, the committee signs the item and the quest step for whoever picked it and the hub keeps each once, its leader leaving right after too', async () => {
    type Chest = { owner: string };
    const { join } = setup();
    const a = await join({ account: true, room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [a];
    for (let i = 0; i < 4; i++) worlds.push(await join({ account: true, room: { join: a.room!.code } }));
    await play(worlds, 600);
    const chests = worlds.map((w) => w.shared<Chest, null>('chest', {
      importance: 'high',
      spawn: () => ({ owner: '' }),
      step: (c, acts) => (c.owner || !acts.length ? c : { owner: acts[0]!.by }),
      // The chest, a step of the quest that asked for it, and what is never signed (taking the player's gold).
      gives: (before, after) => (!before.owner && after.owner ? [
        { id: 'fight-1/chest-1', player: after.owner, items: [{ kind: 'loot.chest' }] },
        { id: 'fight-1/quest', player: after.owner, kind: 'quest', data: { quest: 'treasure', step: 1 } },
        { id: 'fight-1/take', player: after.owner, kind: 'consume', data: { remove: { gold: 1 } } },
      ] : []),
    }));
    await play(worlds, 3000);
    const leader = worlds.find((w, i) => chests[i]!.leader === w.me)!;
    const picker = worlds.find((w, i) => !chests[i]!.members.includes(w.me))!;
    chests[worlds.indexOf(picker)]!.act('pick', null);
    await play(worlds, 300);
    // Its leader leaves at once: whoever leads next sends it (the hub keeps it once).
    await leader.leave();
    const left = worlds.filter((w) => w !== leader);
    await play(left, 4000);
    for (const [i, w] of worlds.entries()) if (w !== leader) expect(chests[i]!.state.owner).toBe(picker.me);
    const mine = await picker.hub.assets();
    expect(mine.items.map((x) => x.kind)).toEqual(['loot.chest']);
    // The quest's step in its ledger, once; nothing taken (each is sent on its own: whichever got there first).
    expect((await picker.hub.ledger()).entries.map((x) => [x.receipt.kind, x.receipt.data]).sort(([x], [y]) => (String(x) < String(y) ? -1 : 1))).toEqual([['grant', { items: [{ kind: 'loot.chest' }] }], ['quest', { quest: 'treasure', step: 1 }]]);
    // Nobody else got anything.
    for (const w of left) if (w !== picker) expect((await w.hub.assets()).items).toEqual([]);
    for (const w of left) await w.leave();
  }, 30_000);

  it('sleep and wake (`sleep`): in the open world, a boss killed stays dead when everyone leaves, and those who come later find it as it was, for the time it slept; a committee of one keeps nothing', async () => {
    type Boss = { hp: number; slept: number };
    const { join } = setup();
    const spec = (w: World) => w.shared<Boss, number>('boss', {
      importance: 'high',
      spawn: () => ({ hp: 100, slept: 0 }),
      step: (b, acts) => ({ ...b, hp: Math.max(0, b.hp - acts.reduce((n, x) => n + x.data, 0)) }),
      sleep: { wake: (b, ms) => ({ ...b, slept: b.slept + ms }) },
    });
    const near = async (n: number) => {
      const ws: World[] = [];
      for (let i = 0; i < n; i++) {
        const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
        w.move({ at: [i * 10, 0] });
        ws.push(w);
      }
      await play(ws, 2500);
      return ws;
    };
    const first = await near(4);
    const bosses = first.map(spec);
    // (A newcomer to the open world waits 4 s to see who is near before it may start a committee.)
    await play(first, 5000);
    bosses[1]!.act('hit', 60);
    await play(first, 500);
    bosses[2]!.act('hit', 60);
    // They stop: it is kept.
    await play(first, 4000);
    for (const b of bosses) expect(b.state.hp).toBe(0);
    for (const w of first) await w.leave();
    // Later, others come (at once): it is still dead, and knows how long it slept.
    const later = await near(3);
    const again = later.map(spec);
    await play(later, 6000);
    for (const b of again) {
      expect(b.state.hp).toBe(0);
      expect(b.state.slept).toBeGreaterThan(0);
    }
    for (const w of later) await w.leave();
    // A player alone: what it does is not kept (no two accounts to sign it); the next finds it as it was kept before.
    const [alone] = await near(1);
    const b = spec(alone!);
    await play([alone!], 6000);
    b.act('hit', -50);
    await play([alone!], 4000);
    expect(b.state.hp).toBe(50);
    await alone!.leave();
    const [next] = await near(1);
    const nb = spec(next!);
    await play([next!], 6000);
    expect(nb.state.hp).toBe(0);
    await next!.leave();
  }, 90_000);

  it('sleep and wake: what time does to a thing asleep is the game\'s (`wake`): a wounded boss heals as it would have, loot left too long is gone, and what another version of the game kept is not woken; in a room, nothing sleeps', async () => {
    type Troll = { hp: number; loot: string | null };
    const { join } = setup();
    const spec = (w: World, version = 1) => w.shared<Troll, number>('troll', {
      importance: 'high', tickMs: 100,
      spawn: () => ({ hp: 100, loot: 'axe' }),
      // Hits hurt it; with none, it heals 1 a second (the same as `wake` gives for the time asleep).
      step: (t, acts, _near, ctx) => {
        const dmg = acts.reduce((n, x) => n + x.data, 0);
        const hp = Math.max(0, t.hp - dmg);
        return { ...t, hp: !dmg && hp > 0 && hp < 100 && ctx.tick % 10 === 0 ? hp + 1 : hp };
      },
      sleep: { version, wake: (t, ms) => ({ hp: t.hp > 0 ? Math.min(100, t.hp + Math.floor(ms / 1000)) : 0, loot: ms > 2000 ? null : t.loot }) },
    });
    const near = async (n: number) => {
      const ws: World[] = [];
      for (let i = 0; i < n; i++) {
        const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
        w.move({ at: [i * 10, 0] });
        ws.push(w);
      }
      await play(ws, 2500);
      return ws;
    };
    const first = await near(4);
    const trolls = first.map((w) => spec(w));
    await play(first, 5000);
    trolls[1]!.act('hit', 60);
    await play(first, 6000);
    const left = trolls[0]!.state.hp;
    expect(left).toBeGreaterThanOrEqual(44);
    for (const w of first) await w.leave();
    const leftAt = Date.now();
    await wait(2500);
    // Those who come later: healed for the time it slept (as if they had stayed), the loot gone.
    const later = await near(3);
    const woken = later.map((w) => spec(w));
    await play(later, 6000);
    const healed = Math.floor((Date.now() - leftAt) / 1000);
    for (const t of woken) {
      expect(t.state).toEqual(woken[0]!.state);
      expect(t.state.loot).toBeNull();
      expect(t.state.hp).toBeGreaterThanOrEqual(left + healed - 3);
      expect(t.state.hp).toBeLessThanOrEqual(left + healed + 2);
    }
    for (const w of later) await w.leave();
    // A newer game, whose troll holds something else (`version` 2): not woken from what the old one kept.
    const newer = await near(2);
    const fresh = newer.map((w) => spec(w, 2));
    await play(newer, 6000);
    for (const t of fresh) expect(t.state).toEqual({ hp: 100, loot: 'axe' });
    for (const w of newer) await w.leave();
    // In a room (an instance: its things end with it), the troll is as spawned, whatever the open world kept.
    const r = [await join({ account: true, room: { create: { type: 'party', visibility: 'private' } } })];
    r.push(await join({ account: true, room: { join: r[0]!.room!.code } }));
    await play(r, 600);
    const inRoom = r.map((w) => spec(w));
    await play(r, 3000);
    for (const t of inRoom) expect(t.state).toEqual({ hp: 100, loot: 'axe' });
    for (const w of r) await w.leave();
  }, 90_000);

  it('sleep and wake, the hub slow to answer: the boss killed is not brought back by a hit made meanwhile, nor written over on the hub; the same with a crowd', async () => {
    type Boss = { hp: number };
    for (const crowd of [false, true]) {
      const { join } = setup();
      const spec = (w: World) => w.shared<Boss, number>('boss', {
        importance: 'high', ...(crowd ? { crowd: true } : {}),
        spawn: () => ({ hp: 100 }),
        step: (b, acts) => ({ hp: Math.max(0, b.hp - acts.reduce((n, x) => n + x.data, 0)) }),
        sleep: {},
      });
      type Hub = { sharedGet(space: string, key: string): Promise<{ version: number; data: { s: Boss } | null }> };
      const hubOf = (w: World) => (w as unknown as { hub: Hub }).hub;
      const near = async (n: number, slowMs: number) => {
        const ws: World[] = [];
        for (let i = 0; i < n; i++) {
          const w = await join({ account: true, things: { ghost }, sight: 300, grain: 10 });
          const hub = hubOf(w), get = hub.sharedGet.bind(hub);
          if (slowMs) hub.sharedGet = async (space, key) => {
            await wait(slowMs);
            return get(space, key);
          };
          w.move({ at: [i * 10, 0] });
          ws.push(w);
        }
        await play(ws, 2500);
        return ws;
      };
      const key = (w: World) => (w as unknown as { sharedThings: Map<string, { sleep: { key: string } }> }).sharedThings.values().next().value!.sleep.key;
      const first = await near(3, 0);
      const bosses = first.map(spec);
      await play(first, 5000);
      bosses[1]!.act('hit', 200);
      await play(first, 6000);
      for (const b of bosses) expect(b.state.hp, `crowd ${crowd}`).toBe(0);
      const at = key(first[0]!);
      expect((await hubOf(first[0]!).sharedGet('sleep', at)).data?.s, `crowd ${crowd}`).toEqual({ hp: 0 });
      for (const w of first) await w.leave();
      // Those who come next hear from the hub after 4 s: until then the boss is as spawned, and says it may not be so.
      const later = await near(3, 4000);
      const again = later.map(spec);
      // (Its committee asks as soon as it starts; the hub's answer is here 4 s after.)
      let spawned = false;
      for (let i = 0; i < 30 && !spawned; i++) {
        await play(later, 100);
        spawned = again.some((b) => b.leader !== null && b.state.hp > 0 && b.provisional);
      }
      expect(spawned, `crowd ${crowd}`).toBe(true);
      again[2]!.act('hit', 1);
      await play(later, 9000);
      for (const b of again) {
        expect(b.state.hp, `crowd ${crowd}`).toBe(0);
        expect(b.provisional, `crowd ${crowd}`).toBe(false);
      }
      expect((await hubOf(later[0]!).sharedGet('sleep', at)).data?.s, `crowd ${crowd}`).toEqual({ hp: 0 });
      for (const w of later) await w.leave();
    }
  }, 120_000);
});
