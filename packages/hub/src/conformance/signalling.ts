// Mesh2Play — developed by Serot.Dev — MIT License
/** Signalling, worlds, edge tickets, and how many a signalling room holds. */
import { generateKeyPair } from '@mesh2play/proof';
import { assert, expectError, type Kit } from './kit';

export async function signallingChecks({ o, check, uniq, user, judge }: Kit): Promise<void> {
  await check('signalling: announce, send, poll, no impersonation', async () => {
    const a = await user(), b = await user();
    const room = `room-${uniq()}`;
    await a.c.announce(room, a.k.publicKey);
    const seen = await b.c.announce(room, b.k.publicKey);
    assert(seen.peers.includes(a.k.publicKey), 'b sees a');
    await a.c.signal(room, a.k.publicKey, b.k.publicKey, 'offer-sdp');
    const p = await b.c.poll(room, b.k.publicKey);
    assert(p.messages.length === 1 && p.messages[0]!.data === 'offer-sdp' && p.messages[0]!.from === a.k.publicKey, 'message delivered');
    assert((await b.c.poll(room, b.k.publicKey, p.cursor)).messages.length === 0, 'cursor');
    await expectError(a.c.signal(room, b.k.publicKey, a.k.publicKey, 'spoof'), 'forbidden');
    await expectError(a.c.poll(room, b.k.publicKey), 'forbidden');
    // From outside the room, nobody can fill a player's queue (it buried the real handshake signals).
    const outsider = await user();
    await expectError(outsider.c.signal(room, outsider.k.publicKey, b.k.publicKey, 'junk'), 'forbidden');
  });

  await check('signalling: announce says how many are in the room, past the 50 it lists too', async () => {
    const room = `count-${uniq()}`;
    const a = await user(), b = await user();
    assert((await a.c.announce(room, a.k.publicKey)).n === 1, 'one');
    assert((await b.c.announce(room, b.k.publicKey)).n === 2, 'two');
    assert((await a.c.announce(room, a.k.publicKey)).n === 2, 'the same one again: two');
    // Past the 50 players it lists: still the whole count.
    const more = await Promise.all([...Array(52).keys()].map(() => user()));
    for (const u of more) await u.c.announce(room, u.k.publicKey);
    const last = await a.c.announce(room, a.k.publicKey);
    assert(last.peers.length === 50 && last.n === 54, `54 in the room (got ${last.n})`);
  });

  await check('signalling: the presence gives the public part of each note (device, network, place), never the rest', async () => {
    const a = await user(), b = await user(), c = await user();
    const room = `notes-${uniq()}`;
    await a.c.announce(room, a.k.publicKey, 'd=p;r=host;l=1;s=0;t=1;b=0;h=0;k=0;x=0;c=2;e=4;m=h;u=0;6=1;v=1;g=12.5,-3.0,4.1');
    await b.c.announce(room, b.k.publicKey);
    const seen = await c.c.announce(room, c.k.publicKey);
    assert(Array.isArray(seen.notes) && seen.notes.length === seen.peers.length, 'one note per player');
    const note = (k: string) => seen.notes![seen.peers.indexOf(k)];
    assert(note(a.k.publicKey) === 'd=p;m=h;v=1;g=12.5,-3.0,4.1', `the public part only (${note(a.k.publicKey)})`);
    assert(note(b.k.publicKey) === '', 'no note: empty');
  });

  await check('signalling: signals sent at once all arrive, while the other side polls', async () => {
    // A WebRTC handshake sends its ICE candidates at once. A hub whose ids could be committed out of
    // order let a poll move its cursor past one not yet committed, and that candidate was lost.
    const a = await user(), b = await user();
    for (let round = 0; round < 3; round++) {
      const room = `burst-${uniq()}`;
      await a.c.announce(room, a.k.publicKey);
      await b.c.announce(room, b.k.publicKey);
      const got = new Set<string>();
      let cursor = 0;
      let sending = true;
      const read = async () => {
        const p = await b.c.poll(room, b.k.publicKey, cursor);
        for (const m of p.messages) got.add(m.data);
        cursor = p.cursor;
      };
      const poller = (async () => {
        while (sending) await read();
        await read();
      })();
      await Promise.all(Array.from({ length: 40 }, (_, i) => a.c.signal(room, a.k.publicKey, b.k.publicKey, `c${i}`)));
      sending = false;
      await poller;
      assert(got.size === 40, `all 40 signals delivered (got ${got.size} in round ${round + 1})`);
    }
  });

  if (o.worlds?.length) {
    await check('worlds: list and online counts', async () => {
      const { worlds } = await o.client().worlds();
      assert(o.worlds!.every((id) => worlds.some((w) => w.id === id)), `worlds ${worlds.map((w) => w.id)}`);
      const w = worlds[0]!;
      const a = await user();
      const before = w.online;
      await a.c.announce(`${w.id}:conf-${uniq()}`.slice(0, 64), a.k.publicKey);
      const after = (await o.client().worlds()).worlds.find((x) => x.id === w.id)!;
      assert(after.online === before + 1, `online ${before} → ${after.online}`);
      // A player of the world's game (`joinWorld` with `world`): in its mesh and open world, counted once.
      const b = await user();
      const game = `conf-${uniq()}`.slice(0, 20);
      await b.c.announce(`m:${w.id}:${game}`.slice(0, 64), b.k.publicKey);
      await b.c.announce(`w:${w.id}:${game}`.slice(0, 64), b.k.publicKey);
      const both = (await o.client().worlds()).worlds.find((x) => x.id === w.id)!;
      assert(both.online === before + 2, `online with a joinWorld player ${before} → ${both.online}`);
    });
  }

  await check('edge tickets: stateless signalling auth', async () => {
    const a = await user(), b = await user();
    const t = await a.c.edgeTicket();
    assert(typeof t.ticket === 'string' && t.expires > Date.now() / 1000, 'ticket');
    const room = `edge-${uniq()}`;
    const mk = (token: string) => (o.edgeClient ? o.edgeClient(token) : Object.assign(o.client(), { token }));
    const ea = mk(t.ticket), eb = mk((await b.c.edgeTicket()).ticket);
    await ea.announce(room, a.k.publicKey);
    assert((await eb.announce(room, b.k.publicKey)).peers.includes(a.k.publicKey), 'presence via tickets');
    await eb.signal(room, b.k.publicKey, a.k.publicKey, 'hi');
    assert((await ea.poll(room, a.k.publicKey)).messages[0]?.data === 'hi', 'signal via tickets');
    await expectError(ea.signal(room, b.k.publicKey, a.k.publicKey, 'spoof'), 'forbidden');
    await expectError(mk(t.ticket.replace(/.$/, (ch) => (ch === '0' ? '1' : '0'))).poll(room, a.k.publicKey), 'unauthorized');
    await expectError(Object.assign(o.client(), { token: t.ticket }).me(), 'unauthorized');
    if (o.edgeClient) await expectError(o.edgeClient(t.ticket).me(), 'not_found');
  });

  if (o.edgeClient && o.edgeRevokes && o.adminToken) await check('edge tickets: a ban voids them at once', async () => {
    const a = await user();
    const t = await a.c.edgeTicket();
    const room = `ban-${uniq()}`;
    await o.edgeClient!(t.ticket).announce(room, a.k.publicKey);
    await o.client().adminBan(o.adminToken!, a.id, true);
    await expectError(o.edgeClient!(t.ticket).announce(room, a.k.publicKey), 'unauthorized');
  });

  await check('signalling: one poll for two rooms the player is in (`also`): the messages of both, each with its room; a room it is not in, nothing of it', async () => {
    const a = await user(), b = await user(), c = await user();
    const mesh = `m-${uniq()}`, scene = `w-${uniq()}`, other = `o-${uniq()}`;
    await a.c.announce(mesh, a.k.publicKey);
    await a.c.announce(scene, a.k.publicKey);
    await b.c.announce(scene, b.k.publicKey);
    await c.c.announce(mesh, c.k.publicKey);
    await c.c.announce(other, c.k.publicKey);
    await b.c.signal(scene, b.k.publicKey, a.k.publicKey, 'in-scene');
    await c.c.signal(mesh, c.k.publicKey, a.k.publicKey, 'in-mesh');
    const p = await a.c.poll(mesh, a.k.publicKey, 0, 0, { also: scene });
    assert(p.also === true, 'it says it polled both');
    const got = p.messages.map((m) => `${m.room}:${m.data}`).sort();
    assert(got.join() === [`${mesh}:in-mesh`, `${scene}:in-scene`].sort().join(), `both rooms: ${got.join()}`);
    assert(p.cursor === Math.max(...p.messages.map((m) => m.id)), 'one cursor for both');
    assert((await a.c.poll(mesh, a.k.publicKey, p.cursor, 0, { also: scene })).messages.length === 0, 'none twice');
    // A room this player is not in: polled as if it were not asked for.
    const q = await a.c.poll(mesh, a.k.publicKey, 0, 0, { also: other });
    assert(q.also !== true && q.messages.every((m) => m.data === 'in-mesh'), 'not a room it is in');
    // Still the scene's player: its presence kept by those polls.
    assert((await b.c.announce(scene, b.k.publicKey)).peers.includes(a.k.publicKey), 'present in the scene');
  });

  await check('signalling: long-poll answers as soon as a signal arrives', async () => {
    const a = await user(), b = await user();
    const room = `lp-${uniq()}`;
    await a.c.announce(room, a.k.publicKey);
    await b.c.announce(room, b.k.publicKey);
    const first = await a.c.poll(room, a.k.publicKey, 0, 0);
    if (!first.longPoll) return; // optional: hubs may answer at once (shared hosting)
    const t0 = Date.now();
    const held = a.c.poll(room, a.k.publicKey, first.cursor, 5);
    await new Promise((r) => setTimeout(r, 100));
    await b.c.signal(room, b.k.publicKey, a.k.publicKey, 'now');
    const r = await held;
    assert(r.messages[0]?.data === 'now' && Date.now() - t0 < 3000, `long-poll delivered in ${Date.now() - t0} ms`);
    // Held for two rooms (`also`): a signal in the other one answers it too.
    const scene = `lps-${uniq()}`;
    await a.c.announce(scene, a.k.publicKey);
    await b.c.announce(scene, b.k.publicKey);
    const t1 = Date.now();
    const both = a.c.poll(room, a.k.publicKey, r.cursor, 5, { also: scene });
    await new Promise((res) => setTimeout(res, 100));
    await b.c.signal(scene, b.k.publicKey, a.k.publicKey, 'scene-now');
    const s2 = await both;
    assert(s2.messages[0]?.data === 'scene-now' && s2.messages[0]?.room === scene && Date.now() - t1 < 3000, `long-poll of two rooms delivered in ${Date.now() - t1} ms`);
  });

  await check('signalling: an account that signalled three attacked hosts is flagged, fresh reporters are ignored', async () => {
    if (!o.adminToken) return;
    const room = `ddos-${uniq()}`;
    const attacker = await user(), bystander = await user();
    const hosts = [await judge(), await judge(), await judge()];
    for (const h of hosts) await h.c.announce(room, h.k.publicKey);
    await attacker.c.announce(room, attacker.k.publicKey);
    await bystander.c.announce(room, bystander.k.publicKey);
    for (const h of hosts) await attacker.c.signal(room, attacker.k.publicKey, h.k.publicKey, 'offer');
    await bystander.c.signal(room, bystander.k.publicKey, hosts[0]!.k.publicKey, 'offer');
    assert((await attacker.c.reportAttacked(attacker.k.publicKey)).recorded === false, 'no standing, not recorded');
    for (const h of hosts) assert((await h.c.reportAttacked(h.k.publicKey)).recorded === true, 'recorded');
    await expectError(hosts[0]!.c.reportAttacked(bystander.k.publicKey), 'forbidden');
    const { flags } = await o.client().adminFlags(o.adminToken);
    const mine = flags.filter((f) => f.kind === 'ddos_suspect');
    assert(mine.some((f) => f.account === attacker.id), 'attacker flagged');
    assert(!mine.some((f) => f.account === bystander.id), 'bystander (one contact) not flagged');
    // Many signalled the same three (a provider's network down, a popular room): nobody is pointed at.
    const crowd = `${room}-crowd`, down = [await judge(), await judge(), await judge()];
    for (const h of down) await h.c.announce(crowd, h.k.publicKey);
    const guests = await Promise.all(Array.from({ length: 6 }, () => user()));
    for (const g of guests) {
      await g.c.announce(crowd, g.k.publicKey);
      for (const h of down) await g.c.signal(crowd, g.k.publicKey, h.k.publicKey, 'offer');
    }
    for (const h of down) await h.c.reportAttacked(h.k.publicKey);
    const after = (await o.client().adminFlags(o.adminToken)).flags.filter((f) => f.kind === 'ddos_suspect');
    assert(!after.some((f) => guests.some((g) => g.id === f.account)), 'nobody pointed at when many did the same');
  });

  if (o.roomCap) await check('rooms: a game\'s mesh and its open world hold more than the 64 players of any other room', async () => {
    const game = uniq().slice(0, 40), keys = [];
    for (let i = 0; i < 22; i++) {
      const u = await user();
      keys.push([u.c, u.k.publicKey] as const);
      for (let device = 1; device < 3; device++) {
        const k = generateKeyPair();
        await u.c.registerKey(k.secretKey, k.publicKey);
        keys.push([u.c, k.publicKey] as const);
      }
    }
    for (const room of [`m:${game}`, `w:${game}`]) {
      let n = 0;
      for (const [c, k] of keys) n = (await c.announce(room, k)).n ?? 0;
      assert(n === 66, `${room} holds ${n}`);
    }
  });

  if (o.roomCap) await check('rooms: a full signalling room refuses newcomers (room_full), never those already in', async () => {
    const { prefix, max } = o.roomCap!;
    const room = `${prefix}${uniq()}`.slice(0, 64);
    const inside = [];
    for (let i = 0; i < max; i++) {
      const u = await user();
      await u.c.announce(room, u.k.publicKey);
      inside.push(u);
    }
    const late = await user();
    await expectError(late.c.announce(room, late.k.publicKey), 'room_full');
    await expectError(late.c.poll(room, late.k.publicKey, 0), 'room_full'); // polling does not get it in either
    await inside[0]!.c.announce(room, inside[0]!.k.publicKey); // those inside stay, announcing again
    await inside[0]!.c.poll(room, inside[0]!.k.publicKey, 0);
    // Other rooms are not affected.
    await late.c.announce(`free${uniq()}`.slice(0, 64), late.k.publicKey);
    // Someone leaves: the place is free at once.
    await inside[0]!.c.leave(room, inside[0]!.k.publicKey);
    await late.c.announce(room, late.k.publicKey);
  });
}
