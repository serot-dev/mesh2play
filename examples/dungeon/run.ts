// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Example: three bots play the Dungeon server through the in-memory transport.
 * Each bot only knows what the server replicated to it (ReplicaStore) and
 * only sends intentions (move, target, cast, use).
 *
 * Run: npx tsx examples/dungeon/run.ts
 */
import { MemoryTransport } from '@mesh2play/weave';
import { ReplicaStore, type DeltaPacket } from '@mesh2play/verified';
import { createDungeon } from './server';

const transport = new MemoryTransport<{ name: string }>();
const events: string[] = [];
const dungeon = createDungeon({ transport, seed: 3, size: 96, wolves: 80, log: (l) => events.push(l) });

const bots = ['Aria', 'Bram', 'Cora'].map((name, i) => {
  const conn = transport.connect({ name });
  const mirror = new ReplicaStore();
  const bot = { name, conn, mirror, seed: i, me: 0, stats: { hp: 0, gold: 0, level: 1 }, packets: 0, casts: 0 };
  conn.onMessage((raw) => {
    const m = raw as { t: string } & Record<string, unknown>;
    if (m.t === 'welcome') bot.me = m.you as number;
    if (m.t === 'delta') {
      mirror.apply(m as unknown as DeltaPacket);
      bot.packets++;
    }
    if (m.t === 'me') bot.stats = m as never;
    if (m.t === 'cast_result' && !m.error) bot.casts++;
  });
  return bot;
});

const sleep = () => new Promise((r) => setTimeout(r, 0));
for (let t = 0; t < 2400; t++) {
  dungeon.tick();
  if (t % 10 === 0) {
    for (const b of bots) {
      const me = b.mirror.entities.get(b.me);
      if (!me) continue;
      // Pick the closest visible wolf, otherwise wander.
      let best = 0, dist = 99;
      for (const [id, e] of b.mirror.entities) {
        if (e.k !== 'm') continue;
        const d = Math.max(Math.abs((e.x as number) - (me.x as number)), Math.abs((e.y as number) - (me.y as number)));
        if (d < dist) [best, dist] = [id, d];
      }
      if (best && dist < 12) {
        b.conn.send({ t: 'input', dir: -1 });
        b.conn.send({ t: 'target', id: best });
        if (dist <= 1) b.conn.send({ t: 'cast', skill: 'power_strike' });
      } else b.conn.send({ t: 'input', dir: (t / 10 + b.seed * 3) % 8 | 0 });
      if ((me.hp as number) < (me.max as number) / 3) b.conn.send({ t: 'cast', skill: 'second_wind' });
    }
  }
  await sleep(); // let in-memory messages flow
}

for (const b of bots) {
  console.log(
    `${b.name}: level ${b.stats.level} · gold ${b.stats.gold} · sees ${b.mirror.entities.size} entities · ${b.packets} delta packets · ${b.casts} skills cast`,
  );
}
console.log(`Events (first 6 of ${events.length}):\n  ${events.slice(0, 6).join('\n  ')}`);
await transport.close();
