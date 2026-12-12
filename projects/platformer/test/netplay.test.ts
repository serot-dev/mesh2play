// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { hashState } from '@mesh2play/core';
import { Netplay } from '@mesh2play/mesh';
import { BODY_IDS, type BodyId } from '../src/rules/bodies';
import { GONE, HZ, RIGHT, RaceSim, isInput } from '../src/rules/race';
import { autopilot } from '../src/rules/autopilot';
import type { BotLevel } from '../src/rules/bots';
import { SPRINT } from '../src/tracks/sprint';

/**
 * N screens of one race over a simulated network: each frame every screen sends its input to the
 * others, which get it `latency` frames later (± jitter), and the fast lane loses packets.
 */
function match(o: {
  record?: boolean;
  players: number;
  latency: number;
  jitter: number;
  loss: number;
  frames: number;
  leaveAt?: number;
  /** Bots in the race (driven by the race on every screen; they send nothing). */
  bots?: BotLevel[];
  input?: (sim: RaceSim, id: string, frame: number) => number;
}) {
  const ids = Array.from({ length: o.players }, (_, i) => `p${i}`);
  const bodies = Object.fromEntries(ids.map((id, i) => [id, BODY_IDS[i % 3]!])) as Record<string, BodyId>;
  let frame = 0;
  let seed = 11;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const queue: { at: number; to: string; from: string; msg: unknown }[] = [];
  const handlers = new Map<string, (from: string, msg: unknown) => void>();
  const gone = new Set<string>();
  let desyncs = 0;
  const screens = ids.map((me) => {
    const bots = (o.bots ?? []).map((level, i) => ({ id: `bot-${i + 1}`, level }));
    const sim = new RaceSim({
      track: SPRINT,
      players: [
        ...ids.map((id) => ({ id, body: bodies[id]! })),
        ...bots.map((b, i) => ({ id: b.id, body: BODY_IDS[i % 3]! })),
      ],
      seed: 5,
      bots,
    });
    const links = {
      broadcast: (msg: unknown, opts?: { reliable?: boolean }) => {
        if (gone.has(me)) return 0;
        for (const to of ids) {
          if (to === me || gone.has(to)) continue;
          if (opts?.reliable === false && rnd() < o.loss) continue;
          queue.push({
            at: frame + o.latency + Math.floor(rnd() * o.jitter),
            to,
            from: me,
            msg: structuredClone(msg),
          });
        }
        return ids.length - 1;
      },
      onMessage: (fn: (from: string, msg: unknown) => void) => (
        handlers.set(me, fn),
        () => handlers.delete(me)
      ),
    };
    const play = new Netplay<number>({
      links,
      me,
      players: ids,
      sim,
      emptyInput: 0,
      isInput,
      leftInput: GONE, // as the game does
      onDesync: () => void desyncs++,
    });
    /** Hash of the state this screen considers settled, per tick: what every screen must agree on. */
    const settled = new Map<number, number>();
    return { me, sim, play, settled };
  });
  for (frame = 0; frame < o.frames; frame++) {
    if (frame === o.leaveAt) gone.add(ids.at(-1)!); // the last player's connection dies
    const due = queue.filter((q) => q.at <= frame);
    queue.splice(0, queue.length, ...queue.filter((q) => q.at > frame));
    for (const m of due) if (!gone.has(m.to)) handlers.get(m.to)?.(m.from, m.msg);
    for (const s of screens) {
      if (gone.has(s.me)) continue;
      s.play.tick(o.input ? o.input(s.sim, s.me, frame) : autopilot(s.sim, s.me));
      if (!o.record) continue;
      const t = s.play.session.confirmedTick;
      const state = s.play.session.settledState(t);
      if (state && !s.settled.has(t)) s.settled.set(t, hashState(state));
    }
  }
  return { screens: screens.filter((s) => !gone.has(s.me)), desyncs: () => desyncs, ids };
}

describe('the race over the network', () => {
  it('8 players, 200 ms each way with jitter and 10% loss: every screen ends the race with the same state', () => {
    const { screens, desyncs } = match({ players: 8, latency: 12, jitter: 4, loss: 0.1, frames: 60 * HZ });
    expect(desyncs()).toBe(0);
    const [first, ...rest] = screens;
    expect(first!.sim.state.phase).toBe('done');
    for (const s of rest) expect(hashState(s.sim.state.runners)).toBe(hashState(first!.sim.state.runners));
    // Everyone reached the finish: pushes, pits and crates with 8 runners and lag, and nobody stuck.
    expect(Object.values(first!.sim.state.runners).every((r) => r.finish >= 0)).toBe(true);
  }, 60_000);

  it('honest case: two runners shoving each other with 200 ms of lag agree on where both ended', () => {
    const { screens, desyncs } = match({
      record: true,
      players: 2,
      latency: 12,
      jitter: 6,
      loss: 0.2,
      frames: 20 * HZ,
      // p0 (short) runs back and forth into p1 (tall), which runs right: many pushes, many wrong guesses.
      input: (_sim, id, f) => (id === 'p0' ? (Math.floor(f / 20) % 2 ? RIGHT : 1) : RIGHT),
    });
    expect(desyncs()).toBe(0);
    const [a, b] = screens;
    // Every tick both screens settled (built from real inputs only) must hash the same, all match long.
    const common = [...a!.settled.keys()].filter((t) => b!.settled.has(t));
    expect(common.filter((t) => t > 15 * HZ).length).toBeGreaterThan(50); // well into the shoving
    for (const t of common) expect(a!.settled.get(t), `tick ${t}`).toBe(b!.settled.get(t));
  });

  it('bots ride the rollbacks: two people and three bots with lag and loss agree tick by tick', () => {
    const { screens, desyncs } = match({
      record: true,
      players: 2,
      latency: 10,
      jitter: 6,
      loss: 0.2,
      frames: 60 * HZ,
      bots: ['easy', 'normal', 'hard'],
    });
    expect(desyncs()).toBe(0);
    const [a, b] = screens;
    const common = [...a!.settled.keys()].filter((t) => b!.settled.has(t));
    expect(common.length).toBeGreaterThan(10 * HZ); // the whole short race, settled on both
    for (const t of common) expect(a!.settled.get(t), `tick ${t}`).toBe(b!.settled.get(t));
    expect(a!.sim.state.phase).toBe('done');
    expect(hashState(a!.sim.state.runners)).toBe(hashState(b!.sim.state.runners));
    expect(a!.sim.state.order).toHaveLength(5);
  }, 60_000);

  it('a player whose connection dies is dropped on every screen and the race goes on', () => {
    const { screens, desyncs, ids } = match({
      players: 4,
      latency: 3,
      jitter: 2,
      loss: 0,
      frames: 140 * HZ,
      leaveAt: 10 * HZ,
    });
    expect(desyncs()).toBe(0);
    const left = ids.at(-1)!;
    for (const s of screens) {
      expect(s.play.dropped.has(left)).toBe(true);
      expect(s.sim.state.phase).toBe('done');
    }
    const ticks = screens.map((s) => s.play.dropped.get(left));
    expect(new Set(ticks).size).toBe(1); // the same tick everywhere
    expect(hashState(screens[0]!.sim.state.runners)).toBe(hashState(screens[1]!.sim.state.runners));
    // Nobody waits for the one who left: the race ends when the last of the others finishes.
    const s = screens[0]!.sim.state;
    expect(s.runners[left]!.gone).toBe(true);
    expect(s.end).toBe(Math.max(...ids.filter((id) => id !== left).map((id) => s.runners[id]!.finish)));
  });
});
