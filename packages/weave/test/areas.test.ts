// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { Rng } from '@mesh2play/core';
import { AREA_TAG, Areas, type Place } from '../src';
import { delaunayNeighbours } from '../src/mesh/delaunay';

/**
 * An open world on a test network: a link opens 200 ms after either side asks for it, messages
 * take 20 ms, and a player only reaches those it has a link with.
 */
class Open {
  t = 0;
  private readonly rng = new Rng(9);
  /** Share of fast (unreliable) messages lost. */
  constructor(private readonly loss = 0) {}
  readonly players = new Map<string, { areas: Areas; asks: Map<string, number>; at: Place; sight: number; links: number }>();
  private q: { at: number; from: string; to: string; msg: unknown }[] = [];

  private linked(a: string, b: string): boolean {
    const since = Math.min(this.players.get(a)?.asks.get(b) ?? Infinity, this.players.get(b)?.asks.get(a) ?? Infinity);
    return this.t - since >= 200;
  }

  add(id: string, at: Place, sight: number, contacts: () => string[] = () => [], nearest?: number, most?: number): Areas {
    const asks = new Map<string, number>();
    const areas = new Areas({
      me: id,
      contacts,
      ...(nearest !== undefined ? { nearest } : {}),
      ...(most !== undefined ? { most } : {}),
      now: () => this.t,
      links: {
        send: (to, msg, o) => {
          if (!this.players.has(to) || !this.linked(id, to)) return false;
          if (o?.reliable === false && this.rng.float() < this.loss) return true;
          this.q.push({ at: this.t + 20, from: id, to, msg: structuredClone(msg) });
          return true;
        },
        connect: (p) => void (asks.has(p) || asks.set(p, this.t)),
        release: (p) => void asks.delete(p),
      },
    });
    this.players.set(id, { areas, asks, at, sight, links: 0 });
    return areas;
  }

  remove(id: string): void {
    this.players.get(id)?.areas.leave();
    this.players.delete(id);
  }

  step(ms = 100): void {
    const end = this.t + ms;
    while (this.t < end) {
      this.t += 20;
      const due = this.q.filter((m) => m.at <= this.t);
      this.q = this.q.filter((m) => m.at > this.t);
      for (const m of due) this.players.get(m.to)?.areas.receive(m.from, m.msg);
    }
    for (const p of this.players.values()) {
      p.areas.place(p.at, p.sight);
      p.areas.tick();
    }
  }

  /** Links each player has open (asked by it or by the other side). */
  links(id: string): number {
    let n = 0;
    for (const other of this.players.keys()) if (other !== id && this.linked(id, other)) n++;
    return n;
  }
}

const d = (a: Place, b: Place) => Math.hypot(a.x - b.x, a.y - b.y);

describe('Delaunay neighbours', () => {
  it('a square and a point inside: the four corners are its neighbours', () => {
    const near = delaunayNeighbours([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }, { x: 5, y: 4 }]);
    expect([...near[4]!].sort()).toEqual([0, 1, 2, 3]);
  });

  it('players in a line, and many at the same spawn point, still get their neighbours', () => {
    const line = delaunayNeighbours([0, 1, 2, 3].map((i) => ({ x: i * 10, y: 0 })));
    expect([...line[1]!].sort()).toEqual([0, 2]);
    const spawn = delaunayNeighbours([...Array(6)].map(() => ({ x: 5, y: 5 })));
    for (const s of spawn) expect(s.size).toBeGreaterThan(0);
  });
});

describe('Areas: who is near in an open world', () => {
  it('80 players over a big map: each sees exactly those within sight, with few links', () => {
    const rng = new Rng(11);
    const w = new Open();
    const ids: string[] = [];
    for (let i = 0; i < 80; i++) {
      const id = `p${String(i).padStart(2, '0')}`;
      // Contacts: whoever came before, in the order they came: often far away from the newcomer.
      const before = [...ids];
      w.add(id, { x: rng.float() * 2000, y: rng.float() * 2000 }, 250, () => before);
      ids.push(id);
      if (i % 4 === 3) w.step();
    }
    for (let i = 0; i < 150; i++) w.step();
    let links = 0;
    for (const [id, p] of w.players) {
      const want = [...w.players].filter(([o, q]) => o !== id && d(p.at, q.at) <= 250).map(([o]) => o).sort();
      const seen = p.areas.inSight.filter((o) => d(p.at, w.players.get(o)!.at) <= 250);
      expect(seen, id).toEqual(want);
      expect(p.areas.inSight.every((o) => d(p.at, w.players.get(o)!.at) <= 275)).toBe(true);
      links += w.links(id);
    }
    expect(links / 80).toBeLessThan(14); // nobody links with the whole world
  });

  it('players walking around find each other as they come near, and lose each other as they part (10 % lost)', () => {
    const rng = new Rng(5);
    const w = new Open(0.1);
    const ids: string[] = [];
    const heading = new Map<string, number>();
    for (let i = 0; i < 40; i++) {
      const id = `w${i}`;
      // Contacts: every player of the open world, as the hub's presence lists them.
      w.add(id, { x: rng.float() * 1200, y: rng.float() * 1200 }, 200, () => ids);
      heading.set(id, rng.float() * Math.PI * 2);
      ids.push(id);
    }
    for (let i = 0; i < 60; i++) w.step();
    const since = new Map<string, number>();
    let missed = 0, checks = 0;
    for (let i = 0; i < 300; i++) {
      for (const [id, p] of w.players) {
        let a = heading.get(id)! + (rng.float() - 0.5) * 0.4;
        let x = p.at.x + Math.cos(a) * 8, y = p.at.y + Math.sin(a) * 8; // 80 units a second
        if (x < 0 || x > 1200 || y < 0 || y > 1200) {
          a += Math.PI;
          x = Math.min(1200, Math.max(0, x));
          y = Math.min(1200, Math.max(0, y));
        }
        heading.set(id, a);
        p.at = { x, y };
      }
      w.step();
      // Anyone well within sight for two seconds is seen (with a tenth of the places lost on the way).
      for (const [a, p] of w.players)
        for (const [b, q] of w.players) {
          if (a === b) continue;
          const key = `${a}>${b}`;
          if (d(p.at, q.at) > 180) {
            since.delete(key);
            continue;
          }
          if (!since.has(key)) since.set(key, w.t);
          if (w.t - since.get(key)! < 2000) continue;
          checks++;
          if (!p.areas.inSight.includes(b)) missed++;
        }
    }
    expect(checks).toBeGreaterThan(1000);
    expect(missed).toBe(0);
    let links = 0;
    for (const [id, p] of w.players) {
      expect(p.areas.inSight.every((o) => d(p.at, w.players.get(o)!.at) <= 240), id).toBe(true);
      expect(w.links(id), id).toBeLessThanOrEqual(24);
      links += w.links(id);
    }
    expect(links / 40).toBeLessThan(14);
  });

  it('whoever sees a player gets its states; those it looks at at full rate, the rest less often', () => {
    const w = new Open();
    const a = w.add('a', { x: 0, y: 0 }, 100);
    w.add('b', { x: 30, y: 0 }, 100, () => ['a']);
    const c = w.add('c', { x: 80, y: 0 }, 30, () => ['a']);
    for (let i = 0; i < 30; i++) w.step();
    expect(a.inSight).toEqual(['b', 'c']);
    expect(c.inSight).toEqual([]); // c only sees 30 away
    expect(a.audience().map((x) => x.id)).toEqual(['b']); // so a's states do not go to c
    expect(c.audience().map((x) => x.id)).toEqual(['a', 'b']);
    expect(c.audience().find((x) => x.id === 'a')?.full).toBe(true); // a looks at its 6 nearest

    const v = new Open();
    const x = v.add('x', { x: 0, y: 0 }, 100, () => [], 1);
    v.add('y', { x: 20, y: 0 }, 100, () => ['x']);
    const z = v.add('z', { x: 60, y: 0 }, 100, () => ['x']);
    for (let i = 0; i < 30; i++) v.step();
    expect(z.audience().find((q) => q.id === 'x')?.full).toBe(false); // x only looks at its nearest, y
    x.focus(['z']);
    for (let i = 0; i < 3; i++) v.step();
    expect(z.audience().find((q) => q.id === 'x')?.full).toBe(true);
  });

  it('in a crowd, each sees its nearest few (and whom it focuses), links with few, and its states go only to those that see it', () => {
    const rng = new Rng(3);
    const w = new Open();
    const ids: string[] = [];
    for (let i = 0; i < 60; i++) {
      const id = `c${String(i).padStart(2, '0')}`;
      w.add(id, { x: rng.float() * 200, y: rng.float() * 200 }, 400, () => ids, undefined, 10); // all within sight of all
      ids.push(id);
    }
    for (let i = 0; i < 80; i++) w.step();
    const byDistance = (id: string) => {
      const at = w.players.get(id)!.at;
      return ids.filter((o) => o !== id).sort((a, b) => d(at, w.players.get(a)!.at) - d(at, w.players.get(b)!.at));
    };
    const nearest = (id: string) => byDistance(id).slice(0, 10);
    let links = 0;
    for (const id of ids) {
      const a = w.players.get(id)!.areas;
      // Its 10 nearest (one seen before stays while it is no more than a tenth farther than the 10th).
      const at = w.players.get(id)!.at;
      const tenth = d(at, w.players.get(byDistance(id)[9]!)!.at);
      expect(a.inSight, id).toHaveLength(10);
      expect(a.inSight.every((o) => d(at, w.players.get(o)!.at) <= tenth * 1.1 + 1e-9), id).toBe(true);
      // Its states go to exactly the players that see it.
      expect(a.audience().map((x) => x.id), id).toEqual(ids.filter((o) => w.players.get(o)!.areas.inSight.includes(id)));
      links += w.links(id);
    }
    expect(links / 60).toBeLessThan(25); // not 59
    // Focusing someone beyond its nearest: it sees that one too.
    const far = ids.find((o) => o !== 'c00' && !nearest('c00').includes(o))!;
    w.players.get('c00')!.areas.focus([far]);
    for (let i = 0; i < 10; i++) w.step();
    expect(w.players.get('c00')!.areas.inSight).toContain(far);
    expect(w.players.get(far)!.areas.audience().some((x) => x.id === 'c00' && x.full)).toBe(true);
  });

  it('a newcomer whose first contacts never answer (pages closed, phones asleep, still listed) is in within seconds all the same, asking eight at once at most', () => {
    const w = new Open();
    const here = Array.from({ length: 6 }, (_, i) => `p${i}`), gone = Array.from({ length: 7 }, (_, i) => `gone${i}`);
    for (const [i, id] of here.entries()) w.add(id, { x: i * 10, y: 0 }, 100, () => here);
    for (let i = 0; i < 60; i++) w.step();
    const asked = new Set<string>();
    const seen = new Set<string>();
    const areas = w.add('new', { x: 25, y: 5 }, 100, () => [...gone, ...here]);
    areas.onSight((p, on) => void (on && seen.add(p)));
    let at = -1;
    const from = w.t;
    while (w.t - from < 10_000 && at < 0) {
      w.step();
      const asks = w.players.get('new')!.asks;
      expect([...asks.keys()].filter((p) => gone.includes(p)).length).toBeLessThanOrEqual(8);
      for (const p of asks.keys()) asked.add(p);
      if (seen.size === here.length) at = w.t - from;
    }
    expect(asked.has('gone6')).toBe(true);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThanOrEqual(5000);
  });

  it('a player leaving the open world is gone from the others at once', () => {
    const w = new Open();
    const a = w.add('a', { x: 0, y: 0 }, 100);
    w.add('b', { x: 30, y: 0 }, 100, () => ['a']);
    for (let i = 0; i < 20; i++) w.step();
    expect(a.inSight).toEqual(['b']);
    const why: string[] = [];
    a.onSight((p, seen, w2) => why.push(`${p}:${seen}:${w2}`));
    w.remove('b');
    w.step();
    expect(a.inSight).toEqual([]);
    expect(why).toEqual(['b:false:left']);
  });

  it('a newcomer keeps the link of the player that welcomes it, which is its neighbour from then on: it does not close and open again', () => {
    const w = new Open();
    // A line of players 50 apart, beyond each other's sight; the newcomer knows one end only, and comes next to the other.
    const ids = [...Array(6)].map((_, i) => `p${i}`);
    ids.forEach((id, i) => w.add(id, { x: i * 50, y: (i % 2) * 10 }, 30, () => (i ? [`p${i - 1}`] : [])));
    for (let i = 0; i < 100; i++) w.step();
    const released: string[] = [];
    w.add('new', { x: 290, y: 0 }, 30, () => ['p0']);
    for (const [id, p] of w.players) {
      const links = (p.areas as unknown as { o: { links: { release: (q: string) => void } } }).o.links;
      const release = links.release;
      links.release = (q) => {
        if (id === 'new' ? q !== 'p0' : q === 'new' && id !== 'p0') released.push(`${id}>${q}`);
        release(q);
      };
    }
    for (let i = 0; i < 80; i++) w.step();
    expect(w.players.get('p5')!.asks.has('new')).toBe(true);
    expect(released).toEqual([]);
  });

  it('ignores what is not its own, and bad places', () => {
    const w = new Open();
    const a = w.add('a', { x: 0, y: 0 }, 100);
    w.step();
    expect(a.receive('q', { t: 'other' })).toBe(false);
    expect(a.receive('q', { t: AREA_TAG, k: 'p', p: [NaN, 0], s: 10 })).toBe(true);
    expect(a.receive('q', { t: AREA_TAG, k: 'm', l: [['r', 1, 2, -5], ['a', 0, 0, 5], 'x'] })).toBe(true);
    expect(a.where('q')).toBeUndefined();
    expect(a.where('r')).toBeUndefined();
  });
});

describe('Areas in a crowd', () => {
  /** One player on links that only record what it sends and whom it links with. */
  function alone(t: { now: number }) {
    const sent: { to: string; msg: { k?: string; l?: unknown[][] } }[] = [];
    const asked: string[] = [];
    const areas = new Areas({ me: 'x', contacts: () => [], now: () => t.now, links: { send: (to, msg) => (sent.push({ to, msg: msg as never }), true), connect: (p) => void asked.push(p), release: () => {} } });
    areas.place({ x: 0, y: 0 }, 1000);
    return { areas, sent, asked };
  }

  it('introduces to a neighbour the players nearest to it first, and those again 2 s later (they move)', () => {
    const t = { now: 0 };
    const { areas, sent } = alone(t);
    // 60 players in a line, all within everyone's sight, heard from directly.
    for (let i = 0; i < 60; i++) areas.receive(`p${String(i).padStart(2, '0')}`, { t: AREA_TAG, k: 'p', p: [i * 10, 0], s: 1000 });
    const told = (to: string) => sent.filter((m) => m.to === to && m.msg.k === 'm').flatMap((m) => m.msg.l!.map((e) => e[0] as string));
    // A neighbour at 300: it is told of the 16 nearest to it, not of the first 16 this player heard of.
    areas.receive('n', { t: AREA_TAG, k: 'p', p: [300, 5], s: 1000 });
    const nearest = [...Array(60).keys()].sort((i, j) => Math.abs(i * 10 - 300) - Math.abs(j * 10 - 300) || i - j).slice(0, 16).map((i) => `p${String(i).padStart(2, '0')}`);
    expect(told('n').sort()).toEqual(nearest.sort());
    // 2 s later its nearest are told again; the others only after 15 s.
    sent.length = 0;
    t.now = 2100;
    for (let i = 0; i < 60; i++) areas.receive(`p${String(i).padStart(2, '0')}`, { t: AREA_TAG, k: 'p', p: [i * 10, 0], s: 1000 });
    sent.length = 0;
    areas.receive('n', { t: AREA_TAG, k: 'p', p: [300, 5], s: 1000 });
    expect(told('n').sort()).toEqual(nearest.sort());
  });

  it('learns from its neighbours where the others are now, and links with one that came near; what it heard itself wins', () => {
    const t = { now: 0 };
    const { areas, asked } = alone(t);
    areas.receive('z', { t: AREA_TAG, k: 'p', p: [900, 0], s: 1000 });
    areas.hear('y', { x: 5, y: 0 });
    areas.hear('z', { x: 3, y: 0 }); // heard from z itself just now: kept
    expect(areas.where('y')?.place).toEqual({ x: 5, y: 0 });
    expect(areas.where('z')?.place).toEqual({ x: 900, y: 0 });
    areas.tick();
    expect(asked).toContain('y');
    t.now = 1500;
    areas.hear('z', { x: 3, y: 0 }); // a second on: a neighbour's word counts
    expect(areas.where('z')?.place).toEqual({ x: 3, y: 0 });
    areas.hear('q', { x: NaN, y: 0 });
    expect(areas.where('q')).toBeUndefined();
  });
});

it('newcomers made up open a bounded number of links', () => {
  const asked = new Set<string>();
  const areas = new Areas({ me: 'a', contacts: () => [], now: () => 0, links: { send: () => false, connect: (p) => void asked.add(p), release: () => {} } });
  areas.place({ x: 0, y: 0 }, 100);
  for (let i = 0; i < 500; i++) areas.receive('liar', { t: AREA_TAG, k: 'j', p: [i, 0], s: 100, n: `made-up-${i}`, h: 0 });
  expect(asked.size).toBe(64);
});
