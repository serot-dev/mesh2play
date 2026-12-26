// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import type { WitnessDraw } from '@mesh2play/hub';
import { generateKeyPair, signValue } from '@mesh2play/proof';
import { WITNESS, Watched, Watches } from '../src/witness.js';

type Msg = Record<string, unknown>;

/** What a witness runs of a committee, moved by hand. */
function followed() {
  let state: ((s: unknown, n: number) => void) | undefined;
  return {
    leader: null as string | null, members: [] as string[], sawFrom: 0, at: 0, mismatches: 0,
    hashAt: (n: number) => `h${n}`,
    onState: (fn: typeof state) => void (state = fn),
    onGift: () => {},
    receive: () => {},
    tick: () => {},
    /** A tick of `leader` ran here. */
    ran(leader: string, n: number, s: unknown = {}) {
      this.leader = leader;
      this.members = [leader];
      this.at = n;
      state?.(s, n);
    },
  };
}

/** A hub, one player it draws, and leaders of the same thing that call it. */
function scene() {
  const hub = generateKeyPair(), wit = generateKeyPair(), clock = { t: 1_000_000 };
  const drawn = { thing: 'chest', by: [wit.publicKey], at: clock.t, until: clock.t + 1_200_000 };
  const draw: WitnessDraw = { ...drawn, sig: signValue(hub.secretKey, { t: 'm2p.witness', ...drawn }) }; // (as the hub signs it)
  const made: ReturnType<typeof followed>[] = [], leaders = new Map<string, Watched>(), said: [string, Msg][] = [];
  const watches = new Watches({
    me: wit.publicKey, secret: wit.secretKey, hubKey: hub.publicKey, now: () => clock.t, most: 4, may: () => true,
    send: (to, m) => {
      said.push([to, m]);
      leaders.get(to)?.receive(wit.publicKey, m);
    },
    open: () => {
      const c = followed();
      made.push(c);
      return { c: c as never, thing: 'chest', fresh: (s) => (s as { fresh?: boolean }).fresh === true };
    },
  });
  const leader = (name: string) => {
    const w = new Watched({
      wire: 'w', id: 'chest', place: 'g/p/m', thing: 'chest', me: name, hubKey: hub.publicKey, now: () => clock.t,
      send: (to, m) => {
        if (to === wit.publicKey) watches.asked(name, m);
        return true;
      },
      ask: () => Promise.resolve(draw),
    });
    leaders.set(name, w);
    return w;
  };
  /** Time goes by for the leaders given and the witness, which hears from `heard`. */
  const pass = async (ms: number, leads: string[], heard?: string) => {
    for (const end = clock.t + ms; clock.t < end; ) {
      clock.t += 50;
      for (const l of leads) leaders.get(l)!.tick(true, [l]);
      if (heard) watches.receive(heard, { t: WITNESS, k: 'c', i: 'w', m: {} });
      watches.tick();
      await Promise.resolve();
    }
  };
  return { wit: wit.publicKey, made, said, watches, leader, pass, last: (to: string) => said.filter(([p, m]) => p === to && m.k === 'h').at(-1)?.[1] };
}

describe('who watches a shared thing when its leader changes', () => {
  it('two committees started apart: the witness of the one that gave way goes with the other in about a second', async () => {
    const s = scene(), one = s.leader('one'), two = s.leader('two');
    await s.pass(500, ['one'], 'one');
    s.made[0]!.ran('one', 1, { fresh: true });
    await s.pass(500, ['one', 'two'], 'one');
    expect([one.has(s.wit), two.has(s.wit)]).toEqual([true, false]);
    // `one` gives way: the witness hears no more from it, and `two` keeps calling.
    await s.pass(2500, ['two']);
    expect(two.has(s.wit)).toBe(true);
    expect(s.made).toHaveLength(2); // it runs the other's from there
  });

  it('while its leader goes on, another that calls does not take it away', async () => {
    const s = scene(), one = s.leader('one'), two = s.leader('two');
    await s.pass(500, ['one'], 'one');
    s.made[0]!.ran('one', 1);
    await s.pass(5000, ['one', 'two'], 'one');
    expect([one.has(s.wit), two.has(s.wit), s.made.length]).toEqual([true, false, 1]);
  });

  it('says so at once to a new leader, and that it can sign only once it ran a tick of that leader', async () => {
    const s = scene();
    s.leader('one');
    const two = s.leader('two');
    await s.pass(500, ['one'], 'one');
    s.made[0]!.ran('one', 1, { fresh: true });
    await s.pass(100, ['one'], 'one');
    expect(s.last('one')).toMatchObject({ ok: 1 });
    // The other leads now (it said so), and no tick of it ran here yet.
    s.made[0]!.leader = 'two';
    await s.pass(100, [], 'two');
    expect(two.has(s.wit)).toBe(true);
    expect(s.last('two')).toMatchObject({ ok: 0 });
    s.made[0]!.ran('two', 2);
    await s.pass(100, [], 'two');
    expect(s.last('two')).toMatchObject({ ok: 1 });
  });
});
