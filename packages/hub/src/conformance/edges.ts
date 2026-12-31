// Mesh2Play — developed by Serot.Dev — MIT License
/** What an edge hub asks for its players, in one request: presence, signals, and whom it may speak for. */
import { publicKeyOf } from '@mesh2play/proof';
import type { HubClient } from '../client';
import { EDGE_RULES } from '../edges';
import type { EdgeRelay, EdgeRelayAnswer } from '../types';
import { assert, expectError, type Kit } from './kit';

export async function edgesChecks({ o, check, uniq, user }: Kit): Promise<void> {
  if (!o.edge) return;
  const secret = o.edge.secret;
  const newRun = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const edgeIn = async () => {
    const c = o.client();
    await c.signInAsEdge(secret, publicKeyOf(secret), (await c.health()).time);
    const run = newRun();
    return { c, run, ask: (x: Partial<EdgeRelay> = {}) => c.edgeRelay({ run, after: 0, ...x }) };
  };
  type User = Awaited<ReturnType<typeof user>>;
  const passOf = async (c: HubClient) => (await c.iceServers()).pass!;
  const into = async (u: User, room: string, more: { after?: number; tab?: string } = {}) => ({ pass: await passOf(u.c), peer: u.k.publicKey, room, tab: u.c.tab, info: 'd=p;x=1;v=1', ...more });
  const errorOf = (x: EdgeRelayAnswer['entered'][number] | EdgeRelayAnswer['sent'][number] | undefined) => (x && 'error' in x ? x.error : 'ok');

  await check('edge relay: players in through an edge hub and by themselves are in the same room, and signal each other', async () => {
    const e = await edgeIn(), a = await user(), b = await user(), direct = await user(), room = `er-${uniq()}`;
    await direct.c.announce(room, direct.k.publicKey);
    await direct.c.signal(room, direct.k.publicKey, direct.k.publicKey, 'self');
    const r = await e.ask({ enter: [await into(a, room), await into(b, room)], rooms: [room] });
    assert(r.entered.length === 2 && r.entered.every((x) => errorOf(x) === 'ok' && 'mail' in x && typeof x.mail === 'number'), `both in: ${JSON.stringify(r.entered)}`);
    const seen = r.rooms[0]!;
    assert(seen.n === 3 && [a, b, direct].every((u) => seen.peers.includes(u.k.publicKey)), `the three are there: ${JSON.stringify(seen)}`);
    assert(seen.notes[seen.peers.indexOf(a.k.publicKey)] === 'd=p;v=1', 'the public part of the note only');
    assert((await direct.c.announce(room, direct.k.publicKey)).peers.includes(a.k.publicKey), 'who came by itself sees them');
    // Both ways.
    await direct.c.signal(room, direct.k.publicKey, a.k.publicKey, 'to-a');
    const got = await e.ask({ send: [{ pass: await passOf(b.c), from: b.k.publicKey, to: direct.k.publicKey, room, data: 'to-direct' }] });
    assert(errorOf(got.sent[0]) === 'ok', JSON.stringify(got.sent));
    assert(got.messages.length === 1 && got.messages[0]!.to === a.k.publicKey && got.messages[0]!.from === direct.k.publicKey && got.messages[0]!.data === 'to-a' && got.messages[0]!.room === room, `one signal: ${JSON.stringify(got.messages)}`);
    assert((await direct.c.poll(room, direct.k.publicKey)).messages.some((m) => m.data === 'to-direct' && m.from === b.k.publicKey), 'it gets there');
    // One leaves: its place is free at once.
    const left = await e.ask({ leave: [{ peer: a.k.publicKey, room }], rooms: [room] });
    assert(left.rooms[0]!.n === 2 && !left.rooms[0]!.peers.includes(a.k.publicKey), 'gone at once');
  });

  await check('edge relay: a player that comes to an edge hub gets what waited for it; one that goes back to asking by itself, too', async () => {
    const e = await edgeIn(), a = await user(), b = await user(), room = `em-${uniq()}`;
    await a.c.announce(room, a.k.publicKey);
    await b.c.announce(room, b.k.publicKey);
    await b.c.signal(room, b.k.publicKey, a.k.publicKey, 'first');
    const p = await a.c.poll(room, a.k.publicKey);
    await b.c.signal(room, b.k.publicKey, a.k.publicKey, 'second');
    const [x] = (await e.ask({ enter: [await into(a, room, { after: p.cursor })] })).entered;
    assert(x && 'messages' in x && x.messages!.length === 1 && x.messages![0]!.data === 'second', `only what it had not got: ${JSON.stringify(x)}`);
    // The edge hub is gone: the player polls, and is not the edge hub's any more.
    await b.c.signal(room, b.k.publicKey, a.k.publicKey, 'third');
    assert((await a.c.poll(room, a.k.publicKey, p.cursor)).messages.map((m) => m.data).join() === 'second,third', 'it lost none');
    await b.c.signal(room, b.k.publicKey, a.k.publicKey, 'fourth');
    assert((await e.ask()).messages.length === 0, 'no more signals of it through the edge hub');
    await e.ask({ leave: [{ peer: a.k.publicKey, room }] });
    assert((await b.c.announce(room, b.k.publicKey)).peers.includes(a.k.publicKey), 'nor can the edge hub take it out');
  });

  await check('edge relay: only an edge hub, only for players that gave it their pass, and only to whoever holds its run', async () => {
    const e = await edgeIn(), a = await user(), b = await user(), room = `eh-${uniq()}`;
    const pass = await passOf(a.c), item = await into(a, room);
    await expectError(a.c.edgeRelay({ run: e.run, after: 0, enter: [item] }), 'forbidden');
    // A pass opens no session, and a session is no pass.
    await expectError(Object.assign(o.client(), { token: pass }).me(), 'unauthorized');
    await b.c.announce(room, b.k.publicKey);
    const bad = await e.ask({
      enter: [{ ...item, pass: a.c.token! }, { ...item, pass: 'x.y' }, { ...item, pass: `${pass.slice(0, -1)}${pass.endsWith('0') ? '1' : '0'}` }, { ...item, peer: b.k.publicKey }, item],
      send: [{ pass, from: b.k.publicKey, to: a.k.publicKey, room, data: 'spoof' }, { pass: '', from: b.k.publicKey, to: a.k.publicKey, room, data: 'spoof' }, { pass, from: a.k.publicKey, to: 'f'.repeat(64), room, data: 'nobody' }],
    });
    assert(bad.entered.map(errorOf).join() === 'unauthorized,unauthorized,unauthorized,forbidden,ok', `who may come in: ${JSON.stringify(bad.entered)}`);
    assert(bad.sent.map(errorOf).join() === 'forbidden,unauthorized,not_found', `who may send: ${JSON.stringify(bad.sent)}`);
    // Its key stolen: with another run, none of its players' signals, and it cannot take them out.
    const thief = await edgeIn();
    await b.c.signal(room, b.k.publicKey, a.k.publicKey, 'private');
    const stolen = await thief.ask({ leave: [{ peer: a.k.publicKey, room }], rooms: [room] });
    assert(stolen.messages.length === 0 && stolen.rooms[0]!.n === 2, 'nothing for the thief');
    assert((await e.ask()).messages[0]?.data === 'private', 'its own edge hub gets it');
    // Too much in one request, or not what is asked for: none of it is done.
    await expectError(e.ask({ enter: Array.from({ length: EDGE_RULES.enter + 1 }, () => item) }), 'bad_request');
    await expectError(e.ask({ enter: [{ ...item, room: 'a room' }] }), 'bad_request');
    await expectError(e.ask({ run: 'short' }), 'bad_request');
    await expectError(e.ask({ after: -1 }), 'bad_request');
    await expectError(e.ask({ rooms: ['x y'] }), 'bad_request');
    await expectError(e.ask({ enter: [{ ...item, after: -1 }] }), 'bad_request');
    await expectError(e.ask({ leave: null as unknown as [] }), 'bad_request');
    await expectError(e.ask({ rooms: null as unknown as [] }), 'bad_request');
  });

  await check('edge relay: the end of its sessions and a ban end a player’s pass at once', async () => {
    const e = await edgeIn(), a = await user(), room = `eb-${uniq()}`, item = await into(a, room);
    await a.c.logoutEverywhere();
    assert(errorOf((await e.ask({ enter: [item] })).entered[0]) === 'unauthorized', 'its sessions ended');
    await a.c.login(a.email, a.password);
    const again = await into(a, room);
    assert(errorOf((await e.ask({ enter: [again] })).entered[0]) === 'ok', 'a new one');
    if (!o.adminToken) return;
    await o.client().adminBan(o.adminToken, a.id, true);
    assert(['banned', 'unauthorized'].includes(errorOf((await e.ask({ enter: [again] })).entered[0])), 'banned');
  });

  if (o.adminToken) await check('edge hubs: the staff sees how each one is doing, never its run', async () => {
    const T = o.adminToken!, e = await edgeIn(), key = publicKeyOf(secret), a = await user(), b = await user(), room = `es-${uniq()}`;
    const mine = async () => (await o.client().adminEdges(T)).edges.find((x) => x.key === key)!;
    await expectError(a.c.adminEdges(), 'forbidden');
    const before = await mine(), t = Date.now();
    await e.c.announce(room, key, 'd=p;v=1');
    await e.ask({ enter: [await into(a, room), await into(b, room), await into(a, `${room}2`)] });
    const now = await mine();
    assert(now.url === o.edge!.url && now.region === o.edge!.region && now.up && now.seen! >= t - 11_000 && now.since! >= t - 1000 && now.since! <= now.seen!, `it is there: ${JSON.stringify(now)}`);
    assert(now.players === before.players + 2 && now.rooms === before.rooms + 2, `two players, two rooms: ${JSON.stringify([before, now])}`);
    assert(!JSON.stringify(await o.client().adminEdges(T)).includes(e.run), 'its run is told to nobody');
    await e.ask({ leave: [{ peer: a.k.publicKey, room }, { peer: a.k.publicKey, room: `${room}2` }, { peer: b.k.publicKey, room }] });
    await e.c.leave(room, key);
    const after = await mine();
    assert(!after.up && after.players === before.players && after.seen !== null, `gone, and when it was last here: ${JSON.stringify(after)}`);
  });

  if (o.roomCap) await check('edge relay: a full room refuses one player, not the others of the request', async () => {
    const e = await edgeIn(), room = `${o.roomCap!.prefix}${uniq()}`.slice(0, 64), us = await Promise.all(Array.from({ length: o.roomCap!.max + 1 }, () => user()));
    const free = `free${uniq()}`.slice(0, 64), last = us.at(-1)!;
    const r = await e.ask({ enter: [...(await Promise.all(us.map((u) => into(u, room)))), await into(last, free)] });
    assert(r.entered.map(errorOf).join() === [...us.slice(1).map(() => 'ok'), 'room_full', 'ok'].join(), JSON.stringify(r.entered));
  });

  await check('edge relay: an account’s tabs count the same through an edge hub', async () => {
    const e = await edgeIn(), a = await user(), room = `et-${uniq()}`;
    const r = await e.ask({ enter: await Promise.all(['t1', 't2', 't3', 't4'].map((tab) => into(a, room, { tab }))) });
    assert(r.entered.map(errorOf).join() === 'ok,ok,ok,tab_limit', JSON.stringify(r.entered));
  });

  await check('edge relay: held until a signal comes for one of its players, on hubs that can', async () => {
    const e = await edgeIn(), a = await user(), b = await user(), room = `ew-${uniq()}`;
    await b.c.announce(room, b.k.publicKey);
    const first = await e.ask({ enter: [await into(a, room)], wait: 1 });
    if (!first.longPoll) return;
    const t = Date.now(), held = e.ask({ after: first.cursor, wait: 5 });
    await new Promise((r) => setTimeout(r, 100));
    await b.c.signal(room, b.k.publicKey, a.k.publicKey, 'now');
    assert((await held).messages[0]?.data === 'now' && Date.now() - t < 3000, `answered in ${Date.now() - t} ms`);
  });
}
