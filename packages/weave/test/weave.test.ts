// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it, vi } from 'vitest';
import { Netmap, Weave, describeConnections, type ClientStatus, type SendOptions, type NatInfo, type PeerLinks, type WeaveRoute } from '@mesh2play/weave';
import { SealKeys } from '../src/mesh/seal';

/**
 * A small world where we decide which pairs of players can connect directly. Messages and signals
 * arrive on the next turn of the event loop, like real ones.
 */
class World {
  readonly blocked = new Set<string>();
  /** Pairs whose direct link goes through TURN, and its round trip. */
  readonly turn = new Map<string, number>();
  /** Round trip of the other links, and of some pairs of their own. */
  rtt = 20;
  readonly rtts = new Map<string, number>();
  readonly links = new Map<string, FakeLinks>();
  readonly signals = new Map<string, Set<(m: unknown) => void>>();
  /** Every message a player's links received, to check what a bridge could see. */
  readonly seen = new Map<string, unknown[]>();
  block(a: string, b: string) {
    this.blocked.add([a, b].sort().join('|'));
  }
  canLink(a: string, b: string) {
    return !this.blocked.has([a, b].sort().join('|')) && this.links.has(a) && this.links.has(b);
  }
}

class FakeLinks {
  private readonly peers = new Set<string>();
  private readonly msgFns = new Set<(from: string, m: unknown) => void>();
  private readonly statusFns = new Set<(p: string, s: ClientStatus) => void>();
  constructor(private readonly w: World, private readonly me: string) {
    w.links.set(me, this);
  }
  get open() {
    return [...this.peers].sort();
  }
  connectAll(peers: Iterable<string>) {
    for (const p of peers) if (p !== this.me && !this.peers.has(p) && this.w.canLink(this.me, p)) this.link(p, true);
  }
  connect(p: string) {
    this.connectAll([p]);
  }
  link(p: string, first: boolean) {
    this.peers.add(p);
    if (first) this.w.links.get(p)!.link(this.me, false);
    setTimeout(() => this.statusFns.forEach((fn) => fn(p, 'open')));
  }
  send(p: string, m: unknown, _o?: SendOptions) {
    if (!this.peers.has(p)) return false;
    const copy = structuredClone(m);
    setTimeout(() => this.w.links.get(p)?.receive(this.me, copy));
    return true;
  }
  receive(from: string, m: unknown) {
    this.w.seen.set(this.me, [...(this.w.seen.get(this.me) ?? []), m]);
    this.msgFns.forEach((fn) => fn(from, m));
  }
  broadcast(m: unknown, o?: SendOptions) {
    let n = 0;
    for (const p of this.peers) if (this.send(p, m, o)) n++;
    return n;
  }
  stats(p: string) {
    if (!this.peers.has(p)) return Promise.resolve(undefined);
    const turn = this.w.turn.get([this.me, p].sort().join('|'));
    const rtt = this.w.rtts.get([this.me, p].sort().join('|')) ?? this.w.rtt;
    return Promise.resolve(turn === undefined ? { path: 'public' as const, rtt } : { path: 'turn' as const, rtt: turn });
  }
  onMessage(fn: (from: string, m: unknown) => void) {
    this.msgFns.add(fn);
    return () => this.msgFns.delete(fn);
  }
  onStatus(fn: (p: string, s: ClientStatus) => void) {
    this.statusFns.add(fn);
    return () => this.statusFns.delete(fn);
  }
  readonly full = false;
  isOpen(p: string) {
    return this.peers.has(p);
  }
  drop(p: string) {
    this.peers.delete(p);
  }
  close() {}
}

function signaler(w: World, me: string) {
  return {
    send: (m: { to: string }) => {
      const copy = { ...structuredClone(m), from: me }; // the hub vouches for the sender
      setTimeout(() => w.signals.get(m.to)?.forEach((fn) => fn(copy)));
    },
    onMessage: (fn: (m: unknown) => void) => {
      const set = w.signals.get(me) ?? new Set();
      set.add(fn);
      w.signals.set(me, set);
      return () => set.delete(fn);
    },
  };
}

/** Work of WebCrypto that has not come back yet: it runs on other threads, late on a busy machine. */
let sealing = 0;
for (const name of ['generateKey', 'exportKey', 'importKey', 'deriveKey', 'deriveBits', 'encrypt', 'decrypt'] as const) {
  const { subtle } = globalThis.crypto, does = subtle[name].bind(subtle) as (...args: unknown[]) => Promise<unknown>;
  Object.defineProperty(subtle, name, { configurable: true, value: (...args: unknown[]) => (sealing++, does(...args).finally(() => sealing--)) });
}
/** Lets what was sent arrive: some turns, counted only while nothing is being sealed or opened. */
const settle = async (ms = 30) => {
  for (let i = 0; i < 6; ) {
    await new Promise((r) => setTimeout(r, ms / 6));
    if (!sealing) i++;
  }
};

/** Players in a world, each with a Weave; the intervals are run by hand (`pump`). */
function room(ids: string[], o: { block?: [string, string][]; turn?: [string, string, number][]; rtts?: [string, string, number][]; phones?: string[]; clock?: { t: number }; bridge?: boolean; nat?: Record<string, NatInfo>; turnPolicy?: 'last' | 'direct'; members?: string[]; mesh?: [string, string][]; netmap?: boolean } = {}) {
  const w = new World();
  for (const [a, b, ms] of o.rtts ?? []) w.rtts.set([a, b].sort().join('|'), ms);
  // The room's players (the others are neighbours on the game's mesh only).
  const members = new Set(o.members ?? ids);
  const maps = new Map<string, Netmap>();
  for (const [a, b] of o.block ?? []) w.block(a, b);
  for (const [a, b, ms] of o.turn ?? []) w.turn.set([a, b].sort().join('|'), ms);
  const clock = o.clock ?? { t: 0 };
  const intervals: (() => void)[] = [];
  const got = new Map<string, [string, unknown][]>();
  const strangers = new Map<string, string[]>();
  const routes = new Map<string, WeaveRoute>();
  const weaves = new Map<string, Weave>();
  for (const id of ids) new FakeLinks(w, id);
  for (const id of ids) {
    const weave = new Weave({
      links: w.links.get(id) as unknown as PeerLinks,
      signaler: signaler(w, id),
      me: id,
      now: () => clock.t,
      failAfterMs: 20_000,
      setInterval: (fn) => (intervals.push(fn), intervals.length),
      clearInterval: () => {},
      ...(o.bridge === false ? { bridge: false } : {}),
      member: (p: string) => members.has(id) && members.has(p),
      stranger: (p) => void strangers.set(id, [...(strangers.get(id) ?? []), p]),
      ...(o.netmap ? { netmap: maps.set(id, new Netmap()).get(id)! } : {}),
      computer: !o.phones?.includes(id),
      ...(o.nat?.[id] ? { nat: o.nat[id] } : {}),
      ...(o.turnPolicy ? { turn: o.turnPolicy } : {}),
    });
    weave.onMessage((from, m) => got.set(id, [...(got.get(id) ?? []), [from, m]]));
    weave.onRoute((peer, r) => routes.set(`${id}>${peer}`, r));
    weaves.set(id, weave);
  }
  for (const id of ids) if (members.has(id)) weaves.get(id)!.connectAll([...members]);
  for (const [a, b] of o.mesh ?? []) w.links.get(a)!.connect(b);
  const pump = async () => {
    intervals.forEach((fn) => fn());
    await settle();
  };
  return { w, weaves, got, strangers, routes, pump, clock, maps, members, at: (id: string) => weaves.get(id)! };
}

describe('SealKeys', () => {
  it('only the two players open what they seal; a copy, a change or a reflection is refused', async () => {
    const a = new SealKeys('a'), b = new SealKeys('b'), c = new SealKeys('c');
    a.setPeerKey('b', await b.publicKey);
    b.setPeerKey('a', await a.publicKey);
    c.setPeerKey('a', await a.publicKey);
    const s = (await a.seal('b', 'secret'))!;
    expect(s.c).not.toContain('secret');
    expect(await c.open('a', s)).toBeNull(); // a third player cannot read it
    expect(await a.open('b', s)).toBeNull(); // sent back to its author, as if from b: refused
    expect(await b.open('a', s)).toBe('secret');
    expect(await b.open('a', s)).toBeNull(); // the same message again: refused
    const s2 = (await a.seal('b', 'again'))!;
    const flipped = { n: s2.n, c: s2.c.slice(0, -4) + (s2.c.endsWith('AAAA') ? 'BBBB' : 'AAAA') };
    expect(await b.open('a', flipped)).toBeNull(); // altered: refused
    const s3 = (await a.seal('b', 'once'))!;
    expect((await Promise.all([b.open('a', s3), b.open('a', s3)])).filter((x) => x !== null)).toEqual(['once']); // two copies at once: one
  });

  it('keeps the keys of a bounded number of players', async () => {
    const a = new SealKeys('a'), pub = await new SealKeys('b').publicKey;
    for (let i = 0; i < 4100; i++) a.setPeerKey(`p${i}`, pub);
    expect([a.has('p0'), a.has('p4099')]).toEqual([false, true]);
  });
});

describe('Weave', () => {
  it('two players who can connect go direct, and messages arrive as they would over PeerLinks', async () => {
    const r = room(['a', 'b']);
    await settle();
    expect(r.at('a').route('b')).toBe('direct');
    r.at('a').send('b', { hi: 1 });
    await settle();
    expect(r.got.get('b')).toEqual([['a', { hi: 1 }]]);
  });

  it('a pair that cannot connect goes through the third player, sealed, and the bridge cannot read it', async () => {
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']] });
    await settle();
    await r.pump(); // each one tells its neighbours whom it reaches
    expect(r.at('a').route('b')).toBe('bridge');
    expect(r.at('b').route('a')).toBe('bridge');
    expect(r.routes.get('a>b')).toBe('bridge');
    r.at('a').send('b', { secret: 'left-left-up' });
    r.at('a').send('b', { tick: 2 }, { reliable: false });
    await settle();
    expect(r.got.get('b')).toEqual([['a', { secret: 'left-left-up' }], ['a', { tick: 2 }]]);
    expect(JSON.stringify(r.w.seen.get('c'))).not.toContain('left-left-up'); // c carried it blind
    expect(r.got.get('c') ?? []).toEqual([]); // and c's game was never handed it
    // A broadcast reaches everyone, by whichever way.
    r.at('a').broadcast({ all: true });
    await settle();
    expect(r.got.get('b')!.at(-1)).toEqual(['a', { all: true }]);
    expect(r.got.get('c')!.at(-1)).toEqual(['a', { all: true }]);
    expect(r.at('a').live).toEqual(['b', 'c']);
  });

  it('tells how each player is connected, for the hub\'s staff view', async () => {
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']] });
    await settle();
    await r.pump();
    r.at('a').send('b', { hi: 1 });
    await settle();
    expect(r.at('c').carrying).toBe(1); // c carried for the pair a|b
    expect(r.at('a').peers).toEqual(['b', 'c']);
    const paths = { c: 'turn' } as Record<string, 'turn' | 'public' | 'local'>;
    const links = { path: async (p: string) => paths[p] } as unknown as PeerLinks;
    const info = await describeConnections({ weave: r.at('a'), links, role: 'host', neighbours: 4 });
    expect(info).toBe('d=p;r=host;l=0;s=0;t=1;b=1;h=0;k=0;x=0;c=0;e=4');
    expect(await describeConnections({ weave: r.at('c'), role: '<b>' })).toBe('d=p;l=2;s=0;t=0;b=0;h=0;k=0;x=0;c=1;e=0'); // a role out of format is left out
    // Its place on the Netmap, once it knows it (shared with the other players: `publicNote`).
    const map = new Netmap();
    for (let i = 0; i < 20; i++) map.observe('x', 40, { x: 0, y: 0, h: 5 }, 0.2);
    expect(await describeConnections({ weave: r.at('c'), netmap: map })).toMatch(/;g=-?\d+\.\d,-?\d+\.\d,\d+\.\d$/);
    r.clock.t += 11_000;
    expect(r.at('c').carrying).toBe(0); // only recent carrying counts
  });

  it('a reliable message a bridge loses is sent again until it is confirmed, and arrives once', async () => {
    // Found when a bridge went: what was on its way through it was lost, reliable or not.
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']] });
    await settle();
    await r.pump();
    const cLinks = r.w.links.get('c')!;
    const send = cLinks.send.bind(cLinks);
    let lost = 0;
    cLinks.send = (p, m, o) => (p === 'b' && (m as { t?: string }).t === 'm2p.w' && lost++ === 0 ? true : send(p, m, o)); // c loses the first one it carries to b
    r.at('a').send('b', { ready: true });
    await settle();
    expect(r.got.get('b') ?? []).toEqual([]);
    r.clock.t += 2000; // not confirmed after 1.5 s: sent again
    await r.pump();
    await settle();
    expect(r.got.get('b')).toEqual([['a', { ready: true }]]);
    await r.pump(); // b confirms (every 250 ms, long before the next resend)
    await settle();
    r.clock.t += 2000; // confirmed now: not sent again
    await r.pump();
    await settle();
    expect(r.got.get('b')).toEqual([['a', { ready: true }]]);
    expect(lost).toBe(2); // to b: the lost one and the one sent again, nothing more (b's confirmation goes the other way)
  });

  it('a bridge cannot pass off its own messages as another player’s', async () => {
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']] });
    await settle();
    await r.pump();
    // c forges a message "from a" to b, with a made-up seal, and one it sealed itself for b.
    const cLinks = r.w.links.get('c')!;
    cLinks.send('b', { t: 'm2p.w', from: 'a', n: 'AAAAAAAAAAAAAAAA', c: 'AAAAAAAAAAAAAAAAAAAAAAAA', r: 1 });
    const cKeys = new SealKeys('c');
    const forged = (await cKeys.seal('b', '{"x":1}')) ?? { n: 'x', c: 'y' };
    cLinks.send('b', { t: 'm2p.w', from: 'a', ...forged, r: 1 });
    await settle();
    expect(r.got.get('b') ?? []).toEqual([]);
  });

  it('a bridge passes on only what a sealed message is, and keeps nothing for players made up', async () => {
    const r = room(['a', 'b', 'c'], { block: [['a', 'c']] });
    await r.pump();
    const [toC, toB] = [vi.spyOn(r.w.links.get('b')!, 'send'), r.w.links.get('a')!];
    toC.mockClear();
    toB.send('b', { t: 'm2p.w', to: 'c', n: 'x'.repeat(1e6), c: 'x' });
    toB.send('b', { t: 'm2p.w', to: 'c', n: 'x', c: { big: 'x'.repeat(1e6) } });
    for (let i = 0; i < 50; i++) toB.send('b', { t: 'm2p.w', from: `made-up-${i}`, n: 'x', c: 'x', g: 1 });
    await settle();
    expect(toC.mock.calls.filter(([, m]) => (m as { t: string }).t === 'm2p.w')).toEqual([]);
    const inside = r.at('b') as unknown as { inbox: Map<string, unknown>; cameVia: Map<string, unknown> };
    expect([inside.inbox.size, inside.cameVia.size]).toEqual([0, 0]);
  });

  it('a player who does not bridge carries nothing', async () => {
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']], bridge: false });
    await settle();
    await r.pump();
    expect(r.at('a').route('b')).toBe('connecting');
  });

  it('with no way at all, room messages go through the hub and live play is not offered', async () => {
    const clock = { t: 0 };
    const r = room(['a', 'b'], { block: [['a', 'b']], clock });
    await settle();
    expect(r.at('a').route('b')).toBe('connecting');
    r.at('a').send('b', { ready: true }); // reliable: through the hub, even while connecting
    expect(r.at('a').send('b', { input: 1 }, { reliable: false })).toBe(false); // live play: not through the hub
    await settle(); // sealed
    await r.pump(); // the lane is flushed
    expect(r.got.get('b')).toEqual([['a', { ready: true }]]);
    clock.t = 21_000;
    await r.pump();
    expect(r.at('a').route('b')).toBe('hub');
    expect(r.routes.get('a>b')).toBe('hub');
    expect(r.at('a').open).toEqual(['b']); // in the room
    expect(r.at('a').live).toEqual([]); // but not for a race
  });

  it('what is sent through another player before the other\'s key is here goes as soon as it comes, not at the next try', async () => {
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']] });
    const held: (() => void)[] = [], real = r.w.signals.get('a')!;
    r.w.signals.set('a', new Set([(m) => void held.push(() => real.forEach((fn) => fn(m)))])); // b's key, late
    await r.pump();
    expect(r.at('a').route('b')).toBe('bridge');
    r.at('a').send('b', { ready: 1 });
    r.at('a').send('b', { ready: 2 });
    await settle();
    expect(r.got.get('b') ?? []).toEqual([]);
    held.forEach((fn) => fn());
    await settle(); // no tick runs meanwhile
    expect(r.got.get('b')).toEqual([['a', { ready: 1 }], ['a', { ready: 2 }]]);
  });

  it('the hub lane can be turned off: then a pair with no way is told so', async () => {
    const clock = { t: 0 };
    const w = new World();
    w.block('a', 'b');
    for (const id of ['a', 'b']) new FakeLinks(w, id);
    const routes: WeaveRoute[] = [];
    const weave = new Weave({ links: w.links.get('a') as unknown as PeerLinks, signaler: signaler(w, 'a'), me: 'a', hubLane: false, now: () => clock.t, setInterval: () => 0, clearInterval: () => {} });
    weave.onRoute((_p, r) => routes.push(r));
    weave.connectAll(['b']);
    clock.t = 21_000;
    weave.connectAll(['b']);
    expect(routes).toEqual(['connecting', 'none']);
  });

  it('a pair with no way in the room is introduced to a neighbour on the game\'s mesh, which carries it sealed', async () => {
    // a and b cannot link; n plays elsewhere in the game and is a's neighbour on the mesh.
    const r = room(['a', 'b', 'n'], { block: [['a', 'b']], members: ['a', 'b'], mesh: [['a', 'n']] });
    await settle();
    await r.pump();
    expect(r.at('a').route('b')).toBe('connecting');
    r.clock.t = 7000;
    await r.pump(); // 6 s with no way: a introduces b to n (through the hub), b links to it
    await settle();
    expect(r.w.links.get('b')!.open).toContain('n');
    await r.pump(); // n tells both whom it reaches
    expect(r.at('a').route('b')).toBe('bridge');
    expect(r.at('b').route('a')).toBe('bridge');
    r.at('a').send('b', { secret: 'via n' });
    await settle();
    expect(r.got.get('b')).toEqual([['a', { secret: 'via n' }]]);
    expect(JSON.stringify(r.w.seen.get('n'))).not.toContain('via n'); // sealed
    expect(r.at('n').carrying).toBe(1);
    expect(r.at('a').inUse('n')).toBe(true); // a mesh that tidies its links keeps this one
    expect(r.got.get('n')).toBeUndefined(); // the room's messages never reach a neighbour
  });

  it('room messages from a newcomer the room\'s presence has not listed yet are kept 3 s, then delivered or dropped', async () => {
    const r = room(['a', 'b', 'n', 'm'], { members: ['a', 'b'], mesh: [['a', 'n'], ['a', 'm']] });
    await settle();
    r.w.links.get('n')!.send('a', { hi: 'from a newcomer' });
    r.w.links.get('m')!.send('a', { hi: 'from a neighbour' });
    r.w.links.get('n')!.send('a', { hi: 'again' });
    await settle();
    expect(r.got.get('a')).toBeUndefined();
    expect(r.strangers.get('a')).toEqual(['n', 'm']); // told once of each: whoever keeps the list asks who is there now
    r.members.add('n'); // the room's presence lists n now
    r.members.add('a');
    r.at('a').connectAll(['b', 'n']);
    await settle();
    expect(r.got.get('a')).toEqual([['n', { hi: 'from a newcomer' }], ['n', { hi: 'again' }]]);
    r.clock.t = 4000;
    await r.pump(); // 3 s later, m is still not of the room: its message is gone
    r.members.add('m');
    r.at('a').connectAll(['b', 'n', 'm']);
    await settle();
    expect(r.got.get('a')).toEqual([['n', { hi: 'from a newcomer' }], ['n', { hi: 'again' }]]);
  });

  it('a neighbour on the mesh gets none of the room\'s messages, and what it sends as the room\'s is dropped', async () => {
    const r = room(['a', 'b', 'n'], { members: ['a', 'b'], mesh: [['a', 'n']] });
    await settle();
    expect(r.at('a').peers).toEqual(['b']);
    expect(r.at('a').broadcast({ room: 'only' })).toBe(1);
    r.w.links.get('n')!.send('a', { room: 'fake' });
    await settle();
    expect(r.got.get('b')).toEqual([['a', { room: 'only' }]]);
    expect(r.got.get('a')).toBeUndefined();
    expect(r.at('a').isMember('n')).toBe(false);
  });

  it('players who leave the room and have no live way are forgotten', async () => {
    const r = room(['a', 'b'], { block: [['a', 'b']] });
    await settle();
    const statuses: string[] = [];
    r.at('a').onStatus((p, s) => statuses.push(`${p}:${s}`));
    r.clock.t = 21_000;
    await r.pump();
    expect(statuses).toEqual(['b:open']); // reachable through the hub
    r.at('a').connectAll([]); // b is no longer in the room
    expect(statuses).toEqual(['b:open', 'b:closed']);
    expect(r.at('a').open).toEqual([]);
  });
});

describe('Weave.ping', () => {
  it('measures the round trip by whichever way reaches the player, and gives null when nothing does', async () => {
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']] });
    await settle();
    await r.pump();
    expect(await r.at('a').ping('c')).not.toBeNull(); // direct
    expect(await r.at('a').ping('b')).not.toBeNull(); // through c
    expect(r.got.get('b') ?? []).toEqual([]); // pings never reach the game
    expect(await r.at('a').ping('nobody', 50)).toBeNull();
  });
});

describe('Weave: what goes through someone else', () => {
  it('reliable messages arrive in the order they were sent, even when one is sent again', async () => {
    // Found reviewing the resends: a lost message sent again arrived after a newer one ("ready",
    // then "not ready", ended as "ready").
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']] });
    await settle();
    await r.pump();
    const cLinks = r.w.links.get('c')!;
    const send = cLinks.send.bind(cLinks);
    let n = 0;
    cLinks.send = (p, m, o) => (p === 'b' && (m as { t?: string }).t === 'm2p.w' && n++ === 0 ? true : send(p, m, o)); // the first is lost
    r.at('a').send('b', { ready: true });
    r.at('a').send('b', { ready: false });
    await settle();
    expect(r.got.get('b') ?? []).toEqual([]); // the second waits for the first
    r.clock.t += 2000;
    await r.pump();
    await settle();
    expect(r.got.get('b')).toEqual([['a', { ready: true }], ['a', { ready: false }]]);
  });

  it('a key that got no answer is sent again, so the pair can still use the hub', async () => {
    // Found reviewing the key exchange: it was sent once, and a lost one left the pair with no way.
    const clock = { t: 0 };
    const w = new World();
    w.block('a', 'b');
    const intervals: (() => void)[] = [];
    let dropped = 0;
    const make = (id: string) => {
      new FakeLinks(w, id);
      const sig = signaler(w, id);
      const lossy = { ...sig, send: (m: { to: string; data?: string }) => (id === 'a' && dropped++ === 0 ? undefined : sig.send(m)) }; // a's first key is lost
      return new Weave({ links: w.links.get(id) as unknown as PeerLinks, signaler: lossy, me: id, now: () => clock.t, setInterval: (fn) => (intervals.push(fn), 0), clearInterval: () => {} });
    };
    const a = make('a'), b = make('b');
    a.connectAll(['b']);
    await settle();
    clock.t = 21_000;
    intervals.forEach((fn) => fn());
    await settle();
    expect(a.route('b')).toBe('hub'); // keys exchanged after all
    clock.t = 42_000; // b met a only when the key came again: its own wait ends later
    expect(b.route('a')).toBe('hub');
  });

  it('a player whose own key was lost answers the other one\'s key again, so the pair still gets a way', async () => {
    // Found watching the hub's staff view: a phone showed its partner as not connected for good. Both
    // knew each other and sent their keys; the PC's was lost, and it never answered the phone's
    // repeated keys (it had sent its own once already), so the pair had no hub lane and no bridge.
    const clock = { t: 0 };
    const w = new World();
    w.block('a', 'b');
    const intervals: (() => void)[] = [];
    let dropped = 0;
    const make = (id: string) => {
      new FakeLinks(w, id);
      const sig = signaler(w, id);
      const lossy = { ...sig, send: (m: { to: string; data?: string }) => (id === 'b' && dropped++ === 0 ? undefined : sig.send(m)) }; // b's first key is lost
      return new Weave({ links: w.links.get(id) as unknown as PeerLinks, signaler: lossy, me: id, now: () => clock.t, setInterval: (fn) => (intervals.push(fn), 0), clearInterval: () => {} });
    };
    const a = make('a'), b = make('b');
    a.connectAll(['b']);
    b.connectAll(['a']);
    await settle();
    for (let i = 1; i <= 5; i++) {
      clock.t = i * 6000;
      intervals.forEach((fn) => fn());
      await settle();
    }
    expect(a.route('b')).toBe('hub');
    expect(b.route('a')).toBe('hub');
  });
});

describe('Weave: limits', () => {
  it('through the hub, an unconfirmed message waits 6 s before going again, not 1.5 s', async () => {
    const r = room(['a', 'b'], { block: [['a', 'b']] });
    await settle();
    r.clock.t = 21_000;
    await r.pump();
    const lane: unknown[] = [];
    const sig = r.w.signals.get('b')!;
    sig.add((m) => lane.push(m)); // what reaches b through the hub
    r.w.signals.set('a', new Set()); // b's confirmations are lost
    r.at('a').send('b', { ready: true });
    await settle();
    await r.pump();
    const first = lane.length;
    r.clock.t += 2000;
    await r.pump();
    expect(lane.length).toBe(first); // not yet
    r.clock.t += 5000;
    await r.pump();
    await settle();
    await r.pump();
    expect(lane.length).toBeGreaterThan(first); // now
  });

  it('a room bridge carries at most four pairs’ budget in all, whoever asks', async () => {
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'x'];
    const r = room(ids, { block: ids.filter((p) => p !== 'x' && p !== 'a').map((p) => ['a', p] as [string, string]) });
    await settle();
    await r.pump();
    const xLinks = r.w.links.get('x')!;
    let carried = 0;
    const send = xLinks.send.bind(xLinks);
    xLinks.send = (p, m, o) => ((m as { t?: string; from?: string }).t === 'm2p.w' && (m as { from?: string }).from === 'a' ? (carried++, send(p, m, o)) : send(p, m, o));
    // About 27 KB sealed each: two fit in a pair's 64 KB, so six pairs would make x carry 12.
    const big = 'x'.repeat(20_000);
    for (const p of ['b', 'c', 'd', 'e', 'f', 'g']) for (let i = 0; i < 2; i++) r.at('a').send(p, { big }, { reliable: false });
    await settle();
    await settle();
    expect(carried).toBeGreaterThanOrEqual(8); // up to four pairs' budget (256 KB)…
    expect(carried).toBeLessThan(12); // …not all of it
  });
});

describe('Weave: second review', () => {
  it('a message given up on does not hold back the ones already waiting behind it', async () => {
    // n:2 arrives and waits for n:1, which never gets through and is given up; nothing else is ever
    // sent. n:2 used to wait for good.
    const r = room(['a', 'b', 'c'], { block: [['a', 'b']] });
    await settle();
    await r.pump();
    const cLinks = r.w.links.get('c')!;
    const send = cLinks.send.bind(cLinks);
    let letOneThrough = false;
    cLinks.send = (p, m, o) => {
      const env = m as { t?: string; r?: number };
      if (p !== 'b' || env.t !== 'm2p.w' || !env.r) return send(p, m, o); // unreliable ones pass
      if (letOneThrough) {
        letOneThrough = false;
        return send(p, m, o);
      }
      return true; // reliable ones are lost: n:1 and all its copies
    };
    r.at('a').send('b', { n: 1 });
    await settle();
    letOneThrough = true;
    r.at('a').send('b', { n: 2 });
    await settle();
    expect(r.got.get('b') ?? []).toEqual([]); // n:2 waits for n:1
    for (let k = 0; k < 22; k++) {
      r.clock.t += 2000;
      await r.pump();
    }
    await settle();
    expect(r.got.get('b')).toEqual([['a', { n: 2 }]]); // n:1 given up: n:2 is delivered
  });

  it('a message that cannot be kept is not confirmed, so it is sent again', async () => {
    const r = room(['a', 'b']);
    await settle();
    const b = r.at('b') as unknown as { inOrderDeliver(f: string, i: number, base: number, m: unknown): boolean };
    expect(b.inOrderDeliver('a', 5, 1, 'x')).toBe(true); // kept, waiting for 1..4
    for (let i = 6; i < 5 + 1024; i++) b.inOrderDeliver('a', i, 1, 'x');
    expect(b.inOrderDeliver('a', 2000, 1, 'x')).toBe(false); // the buffer is full: not kept, not confirmed
  });

  it('tells neighbours whom it reaches when that changes, not every second', async () => {
    const r = room(['a', 'b', 'c']);
    await settle();
    for (let k = 0; k < 3; k++) await r.pump(); // the links' paths and round trips are known after 3 s
    const before = (r.w.seen.get('b') ?? []).filter((m) => (m as { t?: string }).t === 'm2p.w.links').length;
    for (let k = 0; k < 5; k++) await r.pump();
    const after = (r.w.seen.get('b') ?? []).filter((m) => (m as { t?: string }).t === 'm2p.w.links').length;
    expect(after).toBe(before); // nothing changed: nothing sent
  });

  it('carriers suggested by anyone but a player of the room are ignored, and at most two every 5 s', async () => {
    const r = room(['a', 'b', 'n', 'm', 'x'], { members: ['a', 'b'] });
    await settle();
    const tries: string[] = [];
    const links = r.w.links.get('b')!;
    links.connect = (p: string) => void tries.push(p);
    signaler(r.w, 'x').send({ t: 'rtc', to: 'b', ch: 'm2p.weave', data: JSON.stringify({ k: 'via', b: ['evil'] }) } as never);
    signaler(r.w, 'a').send({ t: 'rtc', to: 'b', ch: 'm2p.weave', data: JSON.stringify({ k: 'via', b: ['n', 'm', 'x'] }) } as never);
    await settle();
    signaler(r.w, 'a').send({ t: 'rtc', to: 'b', ch: 'm2p.weave', data: JSON.stringify({ k: 'via', b: ['x'] }) } as never);
    await settle();
    expect(tries).toEqual(['n', 'm']); // x is not of the room; and a third, or again within 5 s, is too many
  });
});

describe('Weave: TURN last', () => {
  const turnRoom = (o: Parameters<typeof room>[1] = {}) => room(['a', 'b', 'c'], { turn: [['a', 'c', 60]], ...o });
  /** Three seconds of ticks: the links' paths are checked and told to the neighbours. */
  const paths = async (r: ReturnType<typeof room>) => {
    for (let i = 0; i < 4; i++) await r.pump();
  };

  it('a pair whose direct link goes through TURN is carried by a computer of the room that reaches both without it', async () => {
    const r = turnRoom();
    await settle();
    expect(r.at('a').route('c')).toBe('direct'); // before the paths are known
    await paths(r);
    expect(r.at('a').route('c')).toBe('bridge');
    expect(r.at('c').route('a')).toBe('bridge');
    r.at('a').send('c', { hi: 'via b' });
    r.at('a').send('c', { tick: 1 }, { reliable: false });
    await settle();
    expect(r.got.get('c')).toEqual([['a', { hi: 'via b' }], ['a', { tick: 1 }]]);
    expect(r.at('b').carrying).toBe(1);
    expect(JSON.stringify(r.w.seen.get('b'))).not.toContain('via b'); // carried sealed
    expect(r.at('a').live).toEqual(['b', 'c']);
  });

  it('TURN stays the way when the only other player is a phone, is busy, is much slower, or the game wants direct links', async () => {
    const phone = turnRoom({ phones: ['b'] });
    await paths(phone);
    expect(phone.at('a').route('c')).toBe('direct');
    // (Each says what it is once linked.)
    expect([phone.at('a').computer('b'), phone.at('b').computer('a'), phone.at('a').computer('zz')]).toEqual([false, true, undefined]);
    const slow = turnRoom({ turn: [['a', 'c', 30]] });
    slow.w.rtt = 40; // 40 + 40 through b against 30 through TURN: more than 40 ms slower
    await paths(slow);
    expect(slow.at('a').route('c')).toBe('direct');
    const direct = turnRoom({ turnPolicy: 'direct' });
    await paths(direct);
    expect(direct.at('a').route('c')).toBe('direct');
    // b through TURN to c as well: it cannot carry without TURN.
    const both = room(['a', 'b', 'c'], { turn: [['a', 'c', 60], ['b', 'c', 60]] });
    await paths(both);
    expect(both.at('a').route('c')).toBe('direct');
  });

  it('the computer carrying a pair keeps it while it is busy or a little slower, so the way does not flip', async () => {
    const r = turnRoom();
    await paths(r);
    expect(r.at('a').route('c')).toBe('bridge');
    r.w.rtt = 55; // 110 through b against 60 through TURN: too slow for a new choice, fine to keep
    await paths(r);
    expect(r.at('a').route('c')).toBe('bridge');
    r.w.rtt = 80; // 160 against 60: back to TURN
    await paths(r);
    expect(r.at('a').route('c')).toBe('direct');
    r.w.rtt = 55; // not chosen again until it is at most 40 ms slower
    await paths(r);
    expect(r.at('a').route('c')).toBe('direct');
  });

  it('with no direct link, a bridge that reaches the other player without TURN is chosen first', async () => {
    const r = room(['a', 'b', 'c', 'd'], { block: [['a', 'd']], turn: [['b', 'd', 60]] });
    await paths(r);
    r.at('a').send('d', { hi: 1 });
    await settle();
    expect(r.got.get('d')).toEqual([['a', { hi: 1 }]]);
    expect(r.at('c').carrying).toBe(1); // c, not b (whose link to d goes through TURN)
    expect(r.at('b').carrying).toBe(0);
  });

  it('players tell their network: who reaches players on hard networks without TURN shows it', async () => {
    const hard: NatInfo = { mapping: 'hard', udp: true, ipv6: false };
    const easy: NatInfo = { mapping: 'easy', udp: true, ipv6: true };
    const r = room(['a', 'b', 'c'], { turn: [['b', 'c', 60]], nat: { a: easy, b: easy, c: hard } });
    await paths(r);
    expect(r.at('a').nat).toEqual(easy);
    expect(r.at('a').reachesHard).toBe(true); // a – c without TURN
    expect(r.at('b').reachesHard).toBe(false); // b – c only through TURN
    expect(await describeConnections({ weave: r.at('a') })).toMatch(/;m=e;6=1;v=1$/);
    expect(await describeConnections({ weave: r.at('c') })).toMatch(/;m=h$/);
  });
});

describe('Weave: detours and the Netmap', () => {
  const paths = async (r: ReturnType<typeof room>) => {
    for (let i = 0; i < 4; i++) await r.pump();
  };

  it('a direct link much slower than going through a computer linked to both takes the detour', async () => {
    // a – c direct: 150 ms; a – b – c: 20 + 20. Internet routes are often not the shortest.
    const r = room(['a', 'b', 'c'], { rtts: [['a', 'c', 150]] });
    await paths(r);
    expect(r.at('a').route('c')).toBe('bridge');
    r.at('a').send('c', { hi: 'the short way' });
    await settle();
    expect(r.got.get('c')).toEqual([['a', { hi: 'the short way' }]]);
    expect(r.at('b').carrying).toBe(1);
    // Kept while it is still shorter by 5 ms; back to the direct link when it is not.
    r.w.rtts.set('a|c', 50);
    await paths(r);
    expect(r.at('a').route('c')).toBe('bridge');
    r.w.rtts.set('a|c', 42);
    await paths(r);
    expect(r.at('a').route('c')).toBe('direct');
    // Not chosen again for a small gain (20 ms and a fifth at least).
    r.w.rtts.set('a|c', 55);
    await paths(r);
    expect(r.at('a').route('c')).toBe('direct');
  });

  it('no detour through a phone, or when the game turns detours off', async () => {
    const phone = room(['a', 'b', 'c'], { rtts: [['a', 'c', 150]], phones: ['b'] });
    await paths(phone);
    expect(phone.at('a').route('c')).toBe('direct');
  });

  it('every measured round trip moves the player\'s place on the Netmap, told to the neighbours', async () => {
    const r = room(['a', 'b', 'c'], { rtts: [['a', 'b', 30], ['a', 'c', 80], ['b', 'c', 60]], netmap: true });
    for (let i = 0; i < 40; i++) await r.pump();
    const [a, b, c] = ['a', 'b', 'c'].map((id) => r.maps.get(id)!);
    const { estimate } = await import('@mesh2play/weave');
    expect(a!.error).toBeLessThan(1);
    expect(Math.abs(estimate(a!.coord, c!.coord) - 80)).toBeLessThan(25);
    expect(Math.abs(estimate(b!.coord, c!.coord) - 60)).toBeLessThan(25);
  });
});
