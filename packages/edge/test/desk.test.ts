// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Signalling through edge hubs, against a real hub: a room spread over several, one that goes down, a
 * stolen key, one that somebody broke into, hostile players, and the hub itself going away.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { HubClient, type EdgeRelay } from '@mesh2play/hub';
import { createHub, type HubOptions } from '@mesh2play/hub/server';
import { generateKeyPair, signValue, type KeyPair } from '@mesh2play/proof';
import { EdgeSignals, HubSignaler, type EdgeAsk } from '@mesh2play/weave';
import { Desk } from '../src/desk';

const closing: (() => void)[] = [];
afterEach(() => closing.splice(0).forEach((fn) => fn()));
const until = async (ok: () => boolean, what: string, ms = 10_000): Promise<void> => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error(`did not happen: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
};
const ROOM = 'm:arena';

async function game(edges = 1, o: Partial<HubOptions> = {}) {
  const keys = [...Array(edges)].map(() => generateKeyPair());
  const hub = createHub({ secret: 'e'.repeat(40), adminToken: 'admin-token', bcryptCost: 4, ratePerMinute: 100_000, edges: keys.map((k, i) => ({ url: `wss://e${i}.example`, key: k.publicKey })), ...o });
  const net = { down: false, asked: [] as string[] };
  const client = (who: string) =>
    new HubClient({
      url: 'http://hub', timeoutMs: 5000,
      fetch: async (u, i) => {
        net.asked.push(`${who} ${new URL(String(u)).pathname}`);
        if (net.down) throw new TypeError('fetch failed');
        return hub.fetch(new Request(u, i));
      },
    });
  const edge = async (k: KeyPair, change = (a: EdgeRelay) => a) => {
    const c = client('edge'), signIn = async () => c.signInAsEdge(k.secretKey, k.publicKey, (await c.health()).time);
    await signIn();
    const desk = new Desk({ relay: (a) => c.edgeRelay(change(a)), status: () => c.status(), signIn });
    closing.push(() => desk.close());
    return { desk, c, k };
  };
  const at = await Promise.all(keys.map((k) => edge(k)));
  let n = 0;
  const player = async (desk?: Desk, room = ROOM) => {
    const c = client('player'), k = generateKeyPair(), me = k.publicKey, got: { from: string; n: unknown }[] = [];
    await c.register(`p${++n}@example.com`, 'a-good-password-123');
    await c.registerKey(k.secretKey, me);
    /** The link closes: what was asked over it gets no answer. */
    let shut: (e: Error) => void = () => {};
    const p = {
      c, k, me, got, link: undefined as undefined | { ask(what: EdgeAsk): Promise<unknown> },
      go(to?: Desk) {
        to?.came(me);
        shut(Object.assign(new Error('closed'), { code: 'closed', status: 0 }));
        const closed = new Promise<never>((_, no) => (shut = no));
        closed.catch(() => {});
        p.link = to && { ask: (what) => Promise.race([to.answer(me, JSON.parse(JSON.stringify(what))), closed]) };
        signals.linked();
      },
      say: (to: string, n: unknown) => s.send({ t: 'rtc', to, n } as never),
    };
    const signals = new EdgeSignals({ hub: c, me, sign: (v) => signValue(k.secretKey, v), link: () => p.link, ...((x) => (x ? { pass: x } : {}))((await c.iceServers()).pass) });
    const s = new HubSignaler({ hub: signals, room, peer: me, fastPoll: 50, slowPoll: 200 });
    s.onMessage((m) => got.push(m as (typeof got)[number]));
    p.go(desk);
    closing.push(() => s.stop());
    return Object.assign(p, { s, signals, start: () => s.start() });
  };
  return { hub, net, client, edge, at, keys, player };
}
const from = (p: { got: { from: string; n: unknown }[] }, who: { me: string }) => p.got.filter((m) => m.from === who.me).map((m) => m.n);

describe('signalling through edge hubs', () => {
  it.each([['', {}], [', on a hub that cannot hold a request', { signalWaitMaxMs: 0 }]])('a room spread over three edge hubs and players with none: all see each other, and every signal comes once, in order%s', async (_, o) => {
    const { at, net, player } = await game(3, o);
    const all = await Promise.all([at[0], at[0], at[1], at[1], at[2], undefined, undefined].map((d) => player(d?.desk)));
    for (const p of all) await p.start();
    for (const p of all) {
      const others = all.filter((x) => x !== p).map((x) => x.me).sort();
      await until(() => p.s.size !== undefined, 'in');
      let seen: string[] = [];
      await until(() => (void p.start().then((x) => (seen = x.sort())), seen.length === others.length), 'sees everybody');
      expect(seen).toEqual(others);
    }
    net.asked.length = 0;
    for (let i = 0; i < 5; i++) for (const p of all) for (const x of all) if (x !== p) p.say(x.me, i);
    await until(() => all.every((p) => p.got.length >= 30), 'all of them');
    await new Promise((r) => setTimeout(r, 700)); // (one that came twice would be here by now)
    for (const p of all) for (const x of all) if (x !== p) expect(from(p, x)).toEqual([0, 1, 2, 3, 4]);
    // 150 signals sent by those with an edge hub: a few requests of the edge hubs, none of theirs.
    expect(net.asked.filter((x) => x.startsWith('edge')).length).toBeLessThan(40);
  });

  it('an edge hub goes down: its players go on with the hub itself, or with the next one, and lose no signal', async () => {
    const { at, net, player } = await game(2);
    const a = await player(at[0]!.desk), b = await player(at[0]!.desk), c = await player(at[1]!.desk);
    for (const p of [a, b, c]) await p.start();
    c.say(a.me, 'before');
    await until(() => a.got.length === 1, 'through both');
    at[0]!.desk.close();
    a.go(undefined);
    b.go(undefined);
    for (const n of [1, 2]) for (const p of [a, b]) c.say(p.me, n); // while they are with nobody
    b.go(at[1]!.desk); // b finds another at once; a does not
    await until(() => a.got.length === 3 && b.got.length === 2, 'what was said meanwhile');
    a.say(b.me, 'hi');
    await until(() => from(b, a).length === 1, 'they go on');
    expect(net.asked).toContain('player /v1/signal/poll'); // a, by itself
    a.go(at[1]!.desk);
    net.asked.length = 0;
    b.say(a.me, 'again');
    await until(() => from(a, b).length === 1, 'back');
    await new Promise((r) => setTimeout(r, 400));
    expect(from(a, c)).toEqual(['before', 1, 2]); // none twice
    expect(from(b, c)).toEqual([1, 2]);
    expect(net.asked.filter((x) => x.startsWith('player /v1/signal/poll')).length).toBeLessThan(2);
  });

  it("an edge hub's stolen key: it reads no signal, takes nobody out, and speaks for nobody", async () => {
    const { at, keys, client, player } = await game(1);
    const [a, b] = [await player(at[0]!.desk), await player()];
    await a.start();
    await b.start();
    const thief = client('thief'), run = 'f'.repeat(32);
    await thief.signInAsEdge(keys[0]!.secretKey, keys[0]!.publicKey, Date.now());
    b.say(a.me, 'secret');
    await until(() => a.got.length === 1, 'delivered');
    const ask = (x: Partial<EdgeRelay>) => thief.edgeRelay({ run, after: 0, ...x });
    expect((await ask({ leave: [{ peer: a.me, room: ROOM }, { peer: b.me, room: ROOM }] })).messages).toEqual([]);
    const pass = ((await a.c.iceServers()).pass!), [body] = pass.split('.');
    const forged = [body!, `${body}.${'0'.repeat(64)}`, a.c.token!, ''];
    const r = await ask({
      enter: forged.map((x) => ({ pass: x, peer: a.me, room: ROOM, tab: 't', info: '', after: 0 })),
      send: forged.map((x) => ({ pass: x, from: a.me, to: b.me, room: ROOM, data: '{}' })), rooms: [ROOM],
    });
    expect([...r.entered, ...r.sent]).toEqual(Array(8).fill({ error: 'unauthorized', status: 401 }));
    expect(r.messages).toEqual([]);
    expect(r.rooms[0]!.peers).toEqual(expect.arrayContaining([a.me, b.me])); // both still there
    // With a player's pass it is still nobody else, and the pass is no session.
    expect((await ask({ enter: [{ pass, peer: b.me, room: ROOM, tab: 't', info: '' }] })).entered).toEqual([{ error: 'forbidden', status: 403 }]);
    const asA = client('thief');
    asA.token = pass;
    await expect(asA.me()).rejects.toMatchObject({ status: 401 });
  });

  it('an edge hub somebody broke into cannot change a signal, nor make one up', async () => {
    const { hub, keys, edge, player } = await game(1);
    expect(hub).toBeDefined();
    const bad = await edge(keys[0]!, (r) => ({ ...r, send: r.send?.map((x) => ({ ...x, data: x.data.replace('true words', 'other words') })) }));
    const a = await player(bad.desk), b = await player();
    await a.start();
    await b.start();
    a.say(b.me, 'true words');
    a.say(b.me, 'left alone');
    // …and one of its own, as if it were a's, with what a signed for another room.
    await bad.desk.answer(a.me, { op: 'send', pass: (await a.c.iceServers()).pass, tab: 't', room: ROOM, to: b.me, data: JSON.stringify({ t: 'rtc', to: b.me, n: 'made up', sig: signValue(a.k.secretKey, { t: 'm2p.signal', room: 'm:other', to: b.me, data: JSON.stringify({ t: 'rtc', to: b.me, n: 'made up' }) }) }) });
    await until(() => b.got.length > 0, 'the true one');
    await new Promise((r) => setTimeout(r, 300));
    expect(b.got.map((m) => m.n)).toEqual(['left alone']);
  });

  it('hostile players: what is badly formed stops with them, and floods too; the others do not notice', async () => {
    const { at: [e], player } = await game(1);
    const [a, b, far] = [await player(e!.desk), await player(e!.desk), await player()];
    for (const p of [a, b, far]) await p.start();
    const pass = (await a.c.iceServers()).pass!, ask = (x: unknown) => e!.desk.answer(a.me, x).then(() => 'ok', (x: { code: string }) => x.code);
    const base = { pass, tab: 't', room: ROOM };
    const wrong = [
      null, 'x', [], {}, { ...base, op: 'other' }, { ...base, op: 'announce', info: '', since: 0 }, { ...base, op: 'announce', info: 'á', since: 0, anew: false }, { ...base, op: 'announce', info: '', since: -1, anew: false }, { ...base, pass: 'a b', op: 'status' },
      { ...base, op: 'send', to: 'me', data: '' }, { ...base, op: 'send', to: far.me, data: 'é'.repeat(9000) }, { ...base, op: 'send', to: far.me, data: '\ud800' }, { ...base, op: 'send', to: far.me, data: 'a\0' },
      { ...base, op: 'poll', rooms: [], info: '', wait: 0 }, { ...base, op: 'poll', rooms: Array(3).fill({ room: ROOM, since: 0, after: 0, anew: false }), info: '', wait: 0 }, { ...base, op: 'poll', rooms: [null], info: '', wait: 0 },
      { ...base, op: 'poll', rooms: [{ room: ROOM, since: 0, after: 0, anew: false }], info: '', wait: Number.NaN },
    ];
    for (const x of wrong) expect(await ask(x), JSON.stringify(x)?.slice(0, 80)).toBe('bad_request');
    expect(await ask({ ...base, op: 'send', room: 'm:elsewhere', to: far.me, data: '{}' })).toBe('forbidden');
    const rooms = await Promise.all([...Array(20)].map((_, i) => ask({ ...base, op: 'announce', room: `x:${i}`, info: '', since: 0, anew: false })));
    expect(rooms.filter((x) => x === 'ok').length).toBeLessThan(8);
    const flood = await Promise.all([...Array(1000)].map(() => ask({ ...base, op: 'send', to: far.me, data: '{"n":"spam"}' })));
    expect(flood.filter((x) => x !== 'rate_limited').length).toBeLessThanOrEqual(300);
    b.say(far.me, 'mine');
    await until(() => from(far, b).length === 1, 'heard all the same');
    expect(from(far, a)).toEqual([]); // (none of it was signed)
  }, 20_000);

  it('the hub goes away and comes back: those who are here go on linking, and what others said meanwhile arrives', async () => {
    const { at: [e], net, player } = await game(1);
    const [a, b, far] = [await player(e!.desk), await player(e!.desk), await player()];
    for (const p of [a, b, far]) await p.start();
    net.down = true;
    a.say(b.me, 'still');
    await until(() => from(b, a).length === 1, 'without the hub');
    await new Promise((r) => setTimeout(r, 1500));
    net.down = false;
    far.say(a.me, 'back');
    await until(() => from(a, far).length === 1, 'and with it again', 15_000);
  }, 25_000);

  it.each(['its own link gone and back', 'another edge hub meanwhile'])('a player that asked elsewhere for a while and comes back loses no signal (%s)', async (how) => {
    const { at, player } = await game(2);
    const a = await player(at[0]!.desk), far = await player();
    await a.start();
    await far.start();
    far.say(a.me, 'before');
    await until(() => a.got.length === 1, 'through its edge hub');
    a.go(how.startsWith('another') ? at[1]!.desk : undefined); // the hub hears of it from there now
    far.say(a.me, 'meanwhile');
    await until(() => a.got.length === 2, 'the other way');
    at[0]!.desk.gone(a.me);
    a.go(at[0]!.desk); // back before its place there is given up
    await new Promise((r) => setTimeout(r, 100));
    far.say(a.me, 'after');
    await until(() => a.got.length === 3, 'through its edge hub again', 5000);
    expect(from(a, far)).toEqual(['before', 'meanwhile', 'after']);
    // (Out of the room at once, wherever it was last.)
    a.s.stop();
    await until(() => (void far.start(), far.s.size === 1), 'gone');
  });

  it('signals that take more room written down than they have letters stop nobody else', async () => {
    const { at: [e], net, player } = await game(1);
    const [a, b, far] = [await player(e!.desk), await player(e!.desk), await player()];
    for (const p of [a, b, far]) await p.start();
    const pass = (await a.c.iceServers()).pass!, data = '\u0001'.repeat(16_384);
    net.asked.length = 0;
    const bad = [...Array(20)].map(() => e!.desk.answer(a.me, { op: 'send', pass, tab: a.c.tab, room: ROOM, to: far.me, data }).then(() => 'ok', (x: { code: string }) => x.code));
    b.say(far.me, 'mine');
    await until(() => from(far, b).length === 1, 'heard all the same');
    expect(await Promise.all(bad)).toEqual(Array(20).fill('ok')); // (well formed: the hub took each request)
  }, 20_000);

  it('an edge hub that the hub lists no more: its players ask the hub themselves', async () => {
    const { at, player } = await game(1);
    const { c, k, me } = await player();
    c.iceServers = async () => ({ iceServers: [], ttl: 0 }); // no edge hubs, so no pass
    at[0]!.desk.came(me);
    const signals = new EdgeSignals({ hub: c, me, sign: (v) => signValue(k.secretKey, v), link: () => ({ ask: (what) => at[0]!.desk.answer(me, what) }) });
    await expect(signals.announce(ROOM, me)).resolves.toMatchObject({ n: 1 });
    await expect(signals.poll(ROOM, me)).resolves.toMatchObject({ messages: [] });
  });

  it("a player's own trouble is told to it alone: a room that is full, maintenance", async () => {
    const { at: [e], player } = await game(1, { roomLimits: { 'm:': 2 } });
    const [a, b, c] = [await player(e!.desk), await player(e!.desk), await player(e!.desk)];
    await a.start();
    await b.start();
    await expect(c.start()).rejects.toMatchObject({ code: 'room_full', status: 409 });
    a.say(b.me, 1);
    await until(() => b.got.length === 1, 'the others go on');
    await a.c.call('POST', '/admin/status', { maintenance: true, message: 'back soon' }, { 'x-admin-token': 'admin-token' });
    await expect(c.start()).rejects.toMatchObject({ code: 'maintenance' });
    expect(await a.signals.status()).toMatchObject({ maintenance: true });
  });
});
