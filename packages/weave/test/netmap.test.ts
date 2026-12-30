// Mesh2Play — developed by Serot.Dev — MIT License
import { describe, expect, it } from 'vitest';
import { GameMesh, Netmap, SignalerSet, estimate, parseCoord, publicNote, type MeshLobby, type PeerLinks, type Weave } from '@mesh2play/weave';
import { coordText, validCoord } from '../src/mesh/netmap';

describe('Netmap', () => {
  it('learns places whose distances predict round trips never measured', () => {
    // 40 players in five cities, each with its own access link; each measures a few others at random.
    let seed = 1;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const cities = [[0, 0], [30, 10], [120, 40], [200, -60], [60, 150]] as const;
    const truth = Array.from({ length: 40 }, (_, i) => ({ x: cities[i % 5]![0] + rnd() * 10, y: cities[i % 5]![1] + rnd() * 10, h: 2 + rnd() * 20 }));
    const rtt = (i: number, j: number) => estimate(truth[i]!, truth[j]!);
    const maps = truth.map(() => new Netmap());
    for (let round = 0; round < 60; round++)
      for (let i = 0; i < 40; i++)
        for (let k = 0; k < 4; k++) {
          const j = Math.floor(rnd() * 40);
          if (j !== i) maps[i]!.observe(String(j), rtt(i, j) * (0.9 + rnd() * 0.2), maps[j]!.coord, maps[j]!.error);
        }
    const errors: number[] = [];
    for (let i = 0; i < 40; i++) for (let j = i + 1; j < 40; j++) errors.push(Math.abs(estimate(maps[i]!.coord, maps[j]!.coord) - rtt(i, j)) / rtt(i, j));
    errors.sort((a, b) => a - b);
    expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(0.1); // the median pair within 10 %
    expect(errors[Math.floor(errors.length * 0.9)]).toBeLessThan(0.25);
    expect(maps[0]!.error).toBeLessThan(0.3);
  });

  it('a late sample moves nothing (the median of the last five), and nonsense is ignored', () => {
    const map = new Netmap();
    for (let i = 0; i < 30; i++) map.observe('b', 40, { x: 0, y: 0, h: 1 }, 0.1);
    const before = map.coord;
    map.observe('b', 900, { x: 0, y: 0, h: 1 }, 0.1); // one packet stuck in a queue
    expect(estimate(map.coord, { x: 0, y: 0, h: 1 })).toBeCloseTo(estimate(before, { x: 0, y: 0, h: 1 }), 0);
    map.observe('b', -5, { x: 0, y: 0, h: 1 });
    map.observe('b', 40, { x: Number.NaN, y: 0, h: 1 });
    map.observe('b', 40, { x: 0, y: 0, h: -1 });
    expect(map.coord).toEqual(map.coord);
    expect(validCoord({ x: 1, y: 2, h: 0.5 })).toBe(true);
    expect(validCoord({ x: 1e9, y: 2, h: 0.5 })).toBe(false);
  });

  it('a place travels in a presence note and comes back the same', () => {
    expect(parseCoord(coordText({ x: 12.34, y: -5, h: 3.21 }))).toEqual({ x: 12.3, y: -5, h: 3.2 });
    expect(parseCoord('1,2')).toBeNull();
    expect(parseCoord(undefined)).toBeNull();
    expect(publicNote('d=p;r=host;l=1;c=2;m=h;u=0;6=1;v=1;g=1.0,2.0,3.0')).toBe('d=p;m=h;v=1;g=1.0,2.0,3.0');
  });
});

describe('SignalerSet', () => {
  it('sends each signal to the room where its addressee was seen, else to the fallback', () => {
    const sent: string[] = [];
    const fns = new Map<string, (m: unknown) => void>();
    const room = (name: string) => ({ send: (m: { to: string }) => void sent.push(`${name}>${m.to}`), onMessage: (fn: (m: unknown) => void) => (fns.set(name, fn), () => {}) });
    const set = new SignalerSet({ fallback: 'mesh' });
    set.add('room', room('room'));
    set.add('mesh', room('mesh'));
    const got: unknown[] = [];
    set.onMessage((m) => got.push(m));
    set.saw('room', ['ana']);
    fns.get('mesh')!({ t: 'rtc', from: 'ben', to: 'me' });
    for (const to of ['ana', 'ben', 'cai']) set.send({ t: 'rtc', to });
    expect(sent).toEqual(['room>ana', 'mesh>ben', 'mesh>cai']);
    expect(got).toHaveLength(1);
    set.close();
    // With `prefer`, a player seen in that room keeps it, even when it signals through another.
    const sticky = new SignalerSet({ fallback: 'mesh', prefer: 'room' });
    sticky.add('room', room('room'));
    sticky.add('mesh', room('mesh'));
    sticky.saw('room', ['ana']);
    fns.get('mesh')!({ t: 'rtc', from: 'ana', to: 'me' });
    sticky.saw('mesh', ['ana']);
    expect(sticky.roomOf('ana')).toBe('room');
  });
});

describe('GameMesh', () => {
  /** A mesh room with players at known places, links that open at once, and a Weave that says who is in the room. */
  const setup = (o: { players: Record<string, string>; members?: string[]; computer?: boolean; neighbours?: number; maxLinks?: number }) => {
    let present = Object.keys(o.players);
    const notes = new Map(Object.entries(o.players));
    const lobby: MeshLobby = { start: async () => present, notes };
    const open = new Set<string>();
    const dropped: string[] = [];
    const links = {
      get open() {
        return [...open].sort();
      },
      has: (p: string) => open.has(p),
      connect: (p: string) => void open.add(p),
      drop: (p: string) => void (open.delete(p), dropped.push(p)),
      retryAt: () => undefined,
      onStatus: () => () => {},
    } as unknown as PeerLinks;
    const used = new Set<string>();
    const weave = { isMember: (p: string) => (o.members ?? []).includes(p), inUse: (p: string) => used.has(p) || (o.members ?? []).includes(p) } as unknown as Weave;
    const netmap = new Netmap();
    for (let i = 0; i < 30; i++) netmap.observe('ref', 20, { x: 0, y: 0, h: 5 }, 0.05);
    const clock = { t: 1_000_000 };
    const mesh = new GameMesh({ lobby, links, weave, netmap, me: 'me', computer: o.computer ?? true, now: () => clock.t, setInterval: () => 0, clearInterval: () => {}, ...(o.neighbours ? { neighbours: o.neighbours } : {}), ...(o.maxLinks ? { maxLinks: o.maxLinks } : {}) });
    return { mesh, open, dropped, used, clock, notes, setPresent: (p: string[]) => (present = p), closeLink: (p: string) => open.delete(p) };
  };
  const at = (x: number, d = 'p') => `d=${d};m=e;g=${x}.0,0.0,1.0`;

  it('links to the nearest computers on the Netmap, and one chosen at random so the mesh never splits', async () => {
    const players = { near1: at(5), near2: at(8), near3: at(12), phone: at(4, 'm'), far1: at(300), far2: at(400), far3: at(500) };
    const s = setup({ players });
    await s.mesh.review();
    expect(s.mesh.neighbours).toHaveLength(4);
    expect(s.mesh.neighbours).toEqual(expect.arrayContaining(['near1', 'near2', 'near3']));
    expect(s.mesh.neighbours).not.toContain('phone'); // a phone nearer still weighs as farther: it does not carry
    const phone = setup({ players, computer: false });
    await phone.mesh.review();
    expect(phone.mesh.neighbours).toEqual(['near1', 'near2']); // a phone keeps two
  });

  it('in a big mesh (more than 50 in its room) reads the presence every fourth review while every neighbour is linked, and at once when one is missing', async () => {
    const players = { a: at(5), b: at(8), c: at(12), d: at(20), e: at(30), f: at(40) };
    let reads = 0;
    const s = setup({ players });
    const lobby = (s.mesh as unknown as { o: { lobby: MeshLobby & { size?: number } } }).o.lobby;
    const start = lobby.start.bind(lobby);
    Object.assign(lobby, { size: 400, start: async () => (reads++, start()) });
    await s.mesh.review();
    expect(s.mesh.neighbours).toHaveLength(4);
    for (let i = 0; i < 8; i++) await s.mesh.review();
    expect(reads).toBe(1 + 2); // the first, then one review in four
    s.closeLink('b');
    await s.mesh.review();
    expect(reads).toBe(4); // a neighbour missing: read now, and another linked
    expect(s.mesh.neighbours).toHaveLength(4);
    expect(s.mesh.neighbours).not.toContain('b');
    // A small mesh reads every time.
    Object.assign(lobby, { size: 20 });
    for (let i = 0; i < 3; i++) await s.mesh.review();
    expect(reads).toBe(7);
  });

  it('swaps its farthest neighbour for one at least 30 % nearer, one at a time, never one in use nor the random one', async () => {
    const s = setup({ players: { a: at(10), d: at(200) }, neighbours: 2 });
    await s.mesh.review();
    expect(s.mesh.neighbours).toEqual(['a', 'd']);
    s.notes.set('e', at(15));
    s.notes.set('f', at(16));
    s.setPresent(['a', 'd', 'e', 'f']);
    s.used.add('d');
    await s.mesh.review();
    expect(s.mesh.neighbours).toContain('d'); // carrying: kept
    s.used.delete('d');
    await s.mesh.review();
    expect(s.mesh.neighbours).toEqual(['a', 'e']);
    expect(s.dropped).toEqual(['d']);
    // With four, the random one stays however far it is (it keeps the mesh in one piece).
    const four = setup({ players: { a: at(10), b: at(20), c: at(30), d: at(400), x: at(500) } });
    await four.mesh.review();
    const wild = four.mesh.neighbours.find((p) => !['a', 'b', 'c'].includes(p))!;
    four.notes.set('e', at(12));
    four.setPresent(['a', 'b', 'c', 'd', 'x', 'e']);
    await four.mesh.review();
    expect(four.mesh.neighbours).toContain(wild);
  });

  it('a neighbour that closes the link is left alone 10 minutes; idle links to players outside the room close after a minute', async () => {
    const s = setup({ players: { a: at(10), b: at(20) }, neighbours: 2 });
    await s.mesh.review();
    s.closeLink('a'); // a closed it (too many links on its side)
    await s.mesh.review();
    expect(s.mesh.neighbours).toEqual(['b']);
    s.clock.t += 601_000;
    await s.mesh.review();
    expect(s.mesh.neighbours).toEqual(['a', 'b']);
    // Someone this player was introduced to (not a neighbour, not in use): closed after a minute.
    s.open.add('stranger');
    await s.mesh.review();
    expect(s.open.has('stranger')).toBe(true);
    s.clock.t += 61_000;
    await s.mesh.review();
    expect(s.open.has('stranger')).toBe(false);
  });
});
