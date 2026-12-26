// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Example: predict/rollback duel over a laggy network.
 *
 * Two bots fight. Each one sees its OWN moves instantly (no input lag), the
 * relay confirms every tick, and rollback silently fixes mispredictions.
 * At the end both screens are bit-identical to the authoritative replay.
 *
 * Run: npx tsx examples/duel/run.ts
 */
import { hashState } from '@mesh2play/core';
import { InputRelay, RollbackSession, type ConfirmedFrame } from '@mesh2play/verified';
import { DuelSim, botInput } from './game';

const LATENCY = { a: 3, b: 6 }; // one-way latency in ticks (20 Hz → 150 ms and 300 ms)
type Packet<T> = { at: number; msg: T };

const relay = new InputRelay<number>({ emptyInput: 0, lateTicks: 8 });
const players = ['a', 'b'] as const;
players.forEach((p) => relay.join(p));

const peers = players.map((id) => {
  const sim = new DuelSim();
  return {
    id,
    sim,
    session: new RollbackSession(sim, { players: [...players], local: id, emptyInput: 0, maxPrediction: 16 }),
    up: [] as Packet<{ tick: number; input: number }>[],
    down: [] as Packet<ConfirmedFrame<number>>[],
  };
});
const confirmed: ConfirmedFrame<number>[] = [];

for (let now = 0; now < 900; now++) {
  for (const p of peers) {
    const enemy = p.id === 'a' ? 'b' : 'a';
    if (now < 800) {
      const sent = p.session.addLocalInput(botInput(p.sim.state, p.id, enemy, now));
      p.up.push({ at: now + LATENCY[p.id], msg: sent });
    }
    for (const f of p.down.filter((d) => d.at <= now)) p.session.addConfirmedFrame(f.msg.tick, f.msg.inputs);
    p.down = p.down.filter((d) => d.at > now);
    if (now < 860) p.session.advance();
  }
  for (const p of peers) {
    for (const m of p.up.filter((u) => u.at <= now)) relay.submit(p.id, m.msg.tick, m.msg.input);
    p.up = p.up.filter((u) => u.at > now);
  }
  for (const frame of relay.confirmDue()) {
    confirmed.push(frame);
    for (const p of peers) p.down.push({ at: now + LATENCY[p.id], msg: frame });
  }
}
peers.forEach((p) => p.session.advance());

const ref = new DuelSim();
for (const f of confirmed.filter((f) => f.tick < peers[0]!.session.tick)) ref.step(f.inputs);

for (const p of peers) {
  const s = p.session.stats;
  console.log(
    `${p.id}: latency ${LATENCY[p.id] * 50} ms · rollbacks ${s.rollbacks} · re-simulated ticks ${s.resimulatedTicks} · stalls ${s.stalls}`,
  );
}
const same = peers.every((p) => hashState(p.sim.state) === hashState(ref.state));
console.log(`HP a=${ref.state.fighters.a!.hp} b=${ref.state.fighters.b!.hp} winner=${ref.state.winner ?? '—'}`);
console.log(`Both screens identical to the authoritative replay: ${same}`);
if (!same) process.exit(1);
