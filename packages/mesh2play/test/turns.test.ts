// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { plain } from '@mesh2play/core';
import { turns, type Move, type TurnsOptions, type WorldShared, type WorldTurns } from 'mesh2play';
import type { Action, Outcome } from '@mesh2play/verified';
import { fast, setup } from './players';

/** Cards on a pile, two at the table; whoever does not play in 5 s passes. */
type Pile = { seats: string[]; pile: number[]; next: number; passed: number };
type Play = { sit: true } | { card: number };
const rules: TurnsOptions<Pile, Play> = {
  start: () => ({ seats: [], pile: [], next: 0, passed: 0 }),
  turn: (t) => (t.seats.length < 2 ? 'anyone' : t.pile.length < 6 ? t.seats[t.next]! : null),
  valid: (t, m, by) => ('sit' in m ? t.seats.length < 2 && !t.seats.includes(by) : t.seats.length === 2 && Number.isInteger(m.card) && m.card > (t.pile.at(-1) ?? 0)),
  apply: (t, m, by) => ('sit' in m ? { ...t, seats: [...t.seats, by] } : { ...t, pile: [...t.pile, m.card], next: 1 - t.next }),
  time: { ms: 5000, out: (t) => (t.seats.length < 2 ? t : { ...t, next: 1 - t.next, passed: t.passed + 1 }) },
};

/** One table and its players, with no network: each move reaches it `late` ticks after it is made, and each state its players as it is. */
function table<S, M>(o: TurnsOptions<S, M>, players: string[], late = 1) {
  const kind = turns<S, M>(o);
  const ctx = (tick: number) => ({ tick, dt: 0.1, owner: 'shared/t', random: () => 0.5, config: {}, added: new Map<string, number>() });
  let state: unknown = plain(kind.spec.spawn('t', ctx(0))), tick = 0, seq = 0;
  const way: { at: number; a: Action<unknown>; done: (o: Outcome) => void; lost: boolean }[] = [];
  const fns = new Set<() => void>();
  let lose = false;
  const at = (me: string): WorldTurns<S, M> => {
    const thing = {
      id: 't', get state() { return state; }, get tick() { return tick; },
      attempt: (name: string, data: unknown) => {
        const a: Action<unknown> = { id: `${me}:1:${++seq}`, by: me, name, data: JSON.parse(JSON.stringify(data)), tick, attempt: true };
        return { id: a.id, outcome: new Promise<Outcome>((done) => way.push({ at: tick + late, a, done, lost: lose })) };
      },
      onState: (fn: () => void) => (fns.add(fn), () => fns.delete(fn)), close: () => {},
    } as unknown as WorldShared<unknown, unknown>;
    return kind.open(thing, me, () => ({}));
  };
  const run = async (n: number) => {
    for (let i = 0; i < n; i++) {
      tick++;
      const due = way.filter((x) => x.at <= tick);
      for (const x of due) way.splice(way.indexOf(x), 1);
      const refused = new Set<Action<unknown>>();
      const acts = due.filter((x) => !x.lost).map((x) => x.a);
      state = plain(kind.spec.step(state, acts, [], { ...ctx(tick), refuse: (a) => void refused.add(a) }));
      for (const fn of [...fns]) fn();
      for (const x of due) x.done(x.lost ? 'undone' : refused.has(x.a) ? 'conflict' : 'confirmed');
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { all: players.map(at), run, lose: (v: boolean) => (lose = v), send: (by: string, name: string, data: unknown) => void way.push({ at: tick + 1, a: { id: `${by}:1:${++seq}`, by, name, data, tick, attempt: true }, done: () => {}, lost: false }) };
}

describe('turns', () => {
  it('each move shows at once on its own screen, and on the others once it ran; whose turn it is follows', async () => {
    const { all: [a, b], run } = table(rules, ['ana', 'ben'], 3);
    expect(a!.turn).toBe('anyone');
    const sat = [a!.play({ sit: true }), b!.play({ sit: true })];
    expect(a!.state.seats).toEqual(['ana']);
    expect(b!.state.seats).toEqual(['ben']); // each sees itself, for now
    await run(4);
    expect(await Promise.all(sat.map((x) => x.outcome))).toEqual(['confirmed', 'confirmed']);
    expect([a!.state, b!.state].map((s) => s.seats)).toEqual([['ana', 'ben'], ['ana', 'ben']]);
    expect([a!.mine, b!.mine, a!.may({ card: 3 }), b!.may({ card: 3 })]).toEqual([true, false, true, false]);
    const seen: Move<Play>[] = [], mine: Move<Play>[] = [];
    b!.onMove((m) => seen.push(m));
    a!.onMove((m) => mine.push(m));
    const { id } = a!.play({ card: 3 });
    expect(a!.state.pile).toEqual([3]);
    expect([a!.mine, a!.moves]).toEqual([false, 3]);
    expect(mine).toEqual([{ id, n: 3, by: 'ana', move: { card: 3 } }]);
    expect(b!.state.pile).toEqual([]);
    await run(4);
    expect(b!.state.pile).toEqual([3]);
    expect(seen).toEqual([{ id, n: 3, by: 'ana', move: { card: 3 } }]);
    expect(mine).toHaveLength(1); // told once, though it came back
  });

  it('a move the rules refuse is not sent; a second click, or one another player got before, is a conflict and is taken back', async () => {
    const { all: [a, b, c], run } = table(rules, ['ana', 'ben', 'cai'], 2);
    const sits = [a!, b!, c!].map((x) => x.play({ sit: true }));
    expect(c!.state.seats).toEqual(['cai']);
    await run(3);
    expect(await Promise.all(sits.map((x) => x.outcome))).toEqual(['confirmed', 'confirmed', 'conflict']);
    expect(c!.state.seats).toEqual(['ana', 'ben']);
    expect(await b!.play({ card: 4 }).outcome).toBe('conflict'); // not its turn
    expect(await a!.play({ card: 0.5 }).outcome).toBe('conflict');
    const first = a!.play({ card: 4 }), again = a!.play({ card: 5 });
    expect(again.id).toBe('');
    expect(await again.outcome).toBe('conflict');
    await run(3);
    expect(await first.outcome).toBe('confirmed');
    expect(b!.state.pile).toEqual([4]);
  });

  it('a move that never got there is taken back, and can be made again', async () => {
    const { all: [a, b], run, lose } = table(rules, ['ana', 'ben']);
    a!.play({ sit: true });
    b!.play({ sit: true });
    await run(2);
    const states: number[][] = [];
    a!.onState((s) => states.push(s.pile));
    lose(true);
    const x = a!.play({ card: 2 });
    expect(a!.state.pile).toEqual([2]);
    await run(2);
    expect(await x.outcome).toBe('undone');
    expect(a!.state.pile).toEqual([]);
    expect(a!.mine).toBe(true);
    lose(false);
    a!.play({ card: 3 });
    await run(2);
    expect(b!.state.pile).toEqual([3]);
    expect(states).toEqual([[2], [], [3]]);
  });

  it('a hostile move (another shape, of another moment, one the rules break with) is refused, and the others of its tick go on', async () => {
    const { all: [a, b], run, send } = table<Pile, Play>({
      ...rules,
      valid: (t, m, by) => {
        if ('boom' in m) throw new Error('boom');
        return rules.valid!(t, m, by);
      },
    }, ['ana', 'ben']);
    a!.play({ sit: true });
    b!.play({ sit: true });
    await run(2);
    for (const d of [null, 7, {}, { n: 2 }, { n: 2, m: null }, { n: 2, m: { boom: 1 } }, { n: 1, m: { card: 5 } }, { n: 2, m: { card: 'x' } }]) send('ana', 'move', d);
    send('ana', 'other', { n: 2, m: { card: 5 } });
    send('eve', 'move', { n: 2, m: { card: 5 } });
    send('ana', 'move', { n: 2, m: { card: 6 } });
    await run(2);
    expect(b!.state.pile).toEqual([6]);
    expect(b!.moves).toBe(3);
  });

  it('what is wrong in the game\'s own `apply` is told to whoever plays it, at once', () => {
    const { all: [a] } = table<{ list: number[] }, number>({ start: () => ({ list: [] }), apply: (t, m) => (t.list.push(m), t) }, ['ana']);
    expect(() => a!.play(1)).toThrow(TypeError); // the state is frozen: `apply` gives a new one
    expect(a!.state.list).toEqual([]);
  });

  it('the time of a turn: what is left, a move in the last moment counts, and what happens when it is over', async () => {
    const { all: [a, b], run } = table(rules, ['ana', 'ben'], 4);
    a!.play({ sit: true });
    b!.play({ sit: true });
    await run(4);
    expect(a!.left).toBe(5000);
    await run(20);
    expect(b!.left).toBe(3000);
    const told: (string | null)[] = [];
    b!.onMove((m) => told.push(m.by));
    await run(29);
    expect(a!.left).toBe(100);
    a!.play({ card: 1 }); // it gets there 0.3 s after the time was up
    expect(b!.left).toBe(100);
    await run(4);
    expect(b!.state).toMatchObject({ pile: [1], passed: 0 });
    expect(b!.left).toBe(5000);
    await run(50);
    expect(b!.left).toBe(0);
    expect([b!.mine, b!.may({ card: 9 })]).toEqual([false, false]); // over: nothing is played any more
    await run(5);
    expect(a!.state).toMatchObject({ pile: [1], passed: 1, next: 0 });
    expect(a!.left).toBe(5000);
    expect(told).toEqual(['ana', null]);
  });

  it('several at once (a quiz): the time is the question\'s, not each answer\'s; `spent` says how soon each one answered', async () => {
    type Quiz = { q: number; who: string[]; points: Record<string, number> };
    const players = ['ana', 'ben', 'cai'];
    const next = (t: Quiz) => ({ ...t, q: t.q + 1, who: players });
    const { all: [a, b, c], run, send } = table<Quiz, { q: number; answer: number }>({
      start: () => ({ q: 1, who: players, points: {} }),
      turn: (t) => (t.q > 2 ? null : t.who),
      valid: (t, m) => m.q === t.q,
      apply: (t, m, by, ctx) => {
        const now = { ...t, who: t.who.filter((p) => p !== by), points: { ...t.points, [by]: (t.points[by] ?? 0) + (m.answer === 42 ? 1000 - ctx.spent / 10 : 0) } };
        return now.who.length ? now : next(now);
      },
      time: { ms: 3000, out: (t) => next(t) },
    }, players, 0);
    await run(10);
    a!.play({ q: 1, answer: 42 });
    await run(10);
    expect(b!.left).toBe(1000);
    expect([a!.mine, b!.mine]).toEqual([false, true]);
    b!.play({ q: 1, answer: 42 });
    await run(15); // Cai says nothing: the next question
    expect(c!.state.q).toBe(2);
    expect(c!.state.points).toEqual({ ana: 890, ben: 790 });
    expect(c!.left).toBe(3000);
    // One for the question before, still on its way when it changed: not one for this.
    send('cai', 'move', { n: 1, m: { q: 2, answer: 42 } });
    await run(1);
    expect(c!.state.points).toEqual({ ana: 890, ben: 790 });
    for (const p of [a!, b!, c!]) p.play({ q: 2, answer: 1 });
    await run(1);
    expect(a!.state.q).toBe(3);
    expect(a!.turn).toEqual([]);
    expect(a!.left).toBeUndefined();
    await run(100);
    expect(a!.state.q).toBe(3); // over: the clock stopped
  });

  it('dice: what its own screen shows at once is what comes out', async () => {
    const { all: [a, b], run } = table<{ rolls: number[] }, 'roll'>({ start: () => ({ rolls: [] }), apply: (t, _m, _by, ctx) => ({ rolls: [...t.rolls, 1 + Math.floor(ctx.random() * 6)] }) }, ['ana', 'ben'], 3);
    for (let i = 0; i < 30; i++) {
      a!.play('roll');
      const shown = a!.state.rolls;
      await run(4);
      expect(b!.state.rolls).toEqual(shown);
    }
    expect(new Set(a!.state.rolls).size).toBeGreaterThan(3);
  });

  it('told again (the same table): the state is the same object, and nobody is told', async () => {
    const { all: [a], run } = table(rules, ['ana']);
    a!.play({ sit: true });
    await run(2);
    let n = 0;
    a!.onState(() => n++);
    const s = a!.state;
    await run(20);
    expect(a!.state).toBe(s);
    expect(n).toBe(0);
  });
});

describe('turns as a shared thing', () => {
  it('what it gives, when it is as new, and how it wakes are asked with the table, not with what the committee keeps', () => {
    const { spec } = turns<Pile, Play>({
      ...rules,
      gives: (before, after, tick) => (after.pile.length > before.pile.length ? [{ id: `t/${tick}`, player: after.seats[0]!, add: { gold: after.pile.length } }] : []),
      fresh: (t) => t.seats.length === 0,
      sleep: { version: 3, wake: (t, ms) => (ms > 1000 ? undefined : { ...t, passed: 9 }) },
      importance: 'high', fair: 200,
    });
    const ctx = { tick: 7, dt: 0.1, owner: '', config: {}, added: new Map<string, number>(), refuse: () => {}, random: () => 0.1 };
    const t0 = spec.spawn('t', ctx);
    const act = (by: string, data: unknown): Action<unknown> => ({ id: `${by}:1:1`, by, name: 'move', data, tick: 7 });
    const t1 = spec.step(t0, [act('ana', { n: 0, m: { sit: true } }), act('ben', { n: 0, m: { sit: true } })], [], ctx);
    const t2 = spec.step(t1, [act('ana', { n: 2, m: { card: 5 } })], [], ctx);
    expect(spec.gives!(t1, t2, 7)).toEqual([{ id: 't/7', player: 'ana', add: { gold: 1 } }]);
    expect(spec.gives!(t2, t2, 8)).toEqual([]);
    expect([spec.fresh!(t0), spec.fresh!(t1)]).toEqual([true, false]);
    expect(spec.sleep).toMatchObject({ version: 3 });
    expect(spec.sleep!.wake!(t2, 500)).toMatchObject({ s: { pile: [5], passed: 9 }, n: 3, at: 0 });
    expect(spec.sleep!.wake!(t2, 5000)).toBeUndefined();
    expect(spec).toMatchObject({ importance: 'high', fair: 200 });
    // Nothing moved: the very same object, so its committee goes quiet.
    expect(spec.step(t2, [], [], { ...ctx, tick: 9 })).toBe(t2);
  });
});

describe('turns, with a committee and the network', () => {
  const table = turns(rules);

  it('four in a room: two play, the others watch; who leads goes in the middle, and the game goes on', async () => {
    const clock = { t: 1_700_000_000_000 }, { join } = setup(clock);
    const first = await join({ things: { table }, room: { create: { type: 'party', visibility: 'private' } } });
    const worlds = [first];
    for (let i = 0; i < 3; i++) worlds.push(await join({ things: { table }, room: { join: first.room!.code } }));
    await fast(worlds, clock, 1000);
    const games = worlds.map((w) => w.turns<Pile, Play>('table'));
    await fast(worlds, clock, 4000);
    // Two that are not its leader play, so that one can go.
    const lead = worlds.findIndex((w) => w.me === games[0]!.thing.leader);
    const [x, y] = [0, 1, 2, 3].filter((i) => i !== lead);
    const heard: number[][] = games.map(() => []);
    for (const [i, g] of games.entries()) g.onMove(({ move }) => void (move && 'card' in move && heard[i]!.push(move.card)));
    games[x!]!.play({ sit: true });
    await fast(worlds, clock, 500);
    games[y!]!.play({ sit: true });
    await fast(worlds, clock, 500);
    expect(games[lead]!.state.seats).toEqual([worlds[x!]!.me, worlds[y!]!.me]);
    expect(games[x!]!.play({ card: 1 }).id).not.toBe('');
    await fast(worlds, clock, 500);
    const out = games[y!]!.play({ card: 2 });
    expect(games[y!]!.state.pile).toEqual([1, 2]);
    await worlds[lead]!.leave();
    const left = worlds.filter((_, i) => i !== lead);
    await fast(left, clock, 3000);
    expect(await out.outcome).toBe('confirmed');
    games[x!]!.play({ card: 3 });
    await fast(left, clock, 1000);
    for (const [i, g] of games.entries()) if (i !== lead) expect(g.state.pile, `player ${i}`).toEqual([1, 2, 3]);
    for (const [i, cards] of heard.entries()) if (i !== lead) expect(cards, `player ${i}`).toEqual([1, 2, 3]);
    // Nobody plays: the turn passes by itself, on every screen.
    await fast(left, clock, 7000);
    for (const [i, g] of games.entries()) if (i !== lead) expect(g.state.passed).toBe(1);
    await Promise.all(left.map((w) => w.leave()));
  }, 60_000);

  it('one that is not declared, or is not of turns, says so', async () => {
    const { join } = setup();
    const w = await join();
    expect(() => w.turns('chess')).toThrow("turns chess: give its kind, or declare 'chess' in `things` with `turns`");
    await w.leave();
  });
});
