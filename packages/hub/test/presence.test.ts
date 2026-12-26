// Mesh2Play — developed by Serot.Dev — MIT License
/** An idle player that keeps polling stays reachable; peers are listed most recently active first. */
import { expect, it } from 'vitest';
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { generateKeyPair } from '@mesh2play/trust';

it('polling keeps an idle player present, so newcomers can still reach it', async () => {
  let t = 1_000_000;
  const hub = createHub({ secret: 'd'.repeat(40), bcryptCost: 4, ratePerMinute: 1e9, now: () => t });
  const mk = async () => {
    const c = new HubClient({ url: 'http://h', fetch: (i, init) => hub.fetch(new Request(i, init)) });
    await c.register(`p${Math.random().toString(36).slice(2)}@test.dev`, 'a-good-password');
    const k = generateKeyPair();
    await c.registerKey(k.secretKey, k.publicKey);
    return { c, key: k.publicKey };
  };
  const idle = await mk(), quiet = await mk();
  await idle.c.announce('room-1', idle.key);
  await quiet.c.announce('room-1', quiet.key); // announces once and never polls
  for (let i = 0; i < 8; i++) {
    t += 25_000; // 3.3 minutes of polling every 25 s, nothing else
    await idle.c.poll('room-1', idle.key, 0);
  }
  const late = await mk();
  const { peers } = await late.c.announce('room-1', late.key);
  expect(peers).toEqual([idle.key]); // the one that only announced is gone, the poller is not
  await late.c.signal('room-1', late.key, idle.key, 'offer'); // and it can be reached
  expect((await idle.c.poll('room-1', idle.key, 0)).messages.map((m) => m.data)).toEqual(['offer']);
  // Most recently active first.
  const other = await mk();
  await other.c.announce('room-1', other.key);
  t += 1000;
  await idle.c.poll('room-1', idle.key, 0);
  expect((await late.c.announce('room-1', late.key)).peers).toEqual([other.key, idle.key]);
});
