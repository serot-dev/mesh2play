// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What if a player leaves in the middle of a 4-player match (crash, closed tab)?
 * The others freeze while they wait for its inputs, agree that it left, and go on
 * without it. Writes frames before, during and after to examples/party/frames/.
 *
 * Run: npx tsx examples/party/leave.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { hashState } from '@mesh2play/core';
import { Netplay } from '@mesh2play/verified';
import { PartySim, bot, network, render, type In, type Peer } from './party';

export function leave(shots: number[] = []) {
  const ids = ['a', 'b', 'c', 'd'];
  const net = network(ids, { a: 2, b: 3, c: 4, d: 6 });
  const dropped: { by: string; player: string; tick: number }[] = [];
  const peers: Peer[] = ids.map((id) => {
    const sim = new PartySim(ids);
    const onDrop = (player: string, tick: number) => dropped.push({ by: id, player, tick });
    return { id, sim, alive: true, play: new Netplay<In>({ links: net.links(id), me: id, players: ids, sim, emptyInput: { dx: 0, dy: 0 }, onDrop }) };
  });
  const LEAVE = 300, frames: { at: number; svg: string }[] = [];
  for (let f = 0; f < LEAVE + 400; f++) {
    net.deliver(f);
    if (f === LEAVE) {
      net.cut('d');
      peers[3]!.alive = false;
    }
    // The three that stay play on, then stand still (so their screens can be compared).
    for (const p of peers) if (p.alive) p.play.tick(f < LEAVE + 300 ? bot(p.sim.state, p.id) : { dx: 0, dy: 0 });
    if (shots.includes(f - LEAVE)) frames.push({ at: f - LEAVE, svg: render(peers, `frame ${f}: player d ${f < LEAVE ? 'is playing' : `left at frame ${LEAVE}`}`) });
  }
  const stayed = peers.slice(0, 3);
  return { peers, dropped, frames, same: new Set(stayed.map((p) => hashState({ ...p.sim.state, tick: 0 }))).size === 1 };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = leave([-30, 60, 300]);
  for (const d of r.dropped) console.log(`${d.by} drops ${d.player} at tick ${d.tick}`);
  for (const p of r.peers) console.log(`${p.id}: tick ${p.play.currentTick}, stalls ${p.play.stats.stalls}, score ${JSON.stringify(p.sim.state.score)}`);
  console.log(`same screens (a, b, c): ${r.same}`);
  mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
  for (const f of r.frames) writeFileSync(new URL(`./frames/leave-${f.at}.svg`, import.meta.url), f.svg);
}
