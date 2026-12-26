// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * What if a player's connection drops for a moment and comes back (a reconnect: what it sent
 * meanwhile is lost)? Writes frames before, during and after to examples/party/frames/.
 *
 * Run: npx tsx examples/party/hiccup.ts [frames offline]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { hashState } from '@mesh2play/core';
import { Netplay } from '@mesh2play/verified';
import { PartySim, bot, network, render, type In, type Peer } from './party';

export function hiccup(offline: number, shots: number[] = []) {
  const ids = ['a', 'b', 'c', 'd'];
  const net = network(ids, { a: 2, b: 3, c: 4, d: 6 });
  const dropped: string[] = [], leftBehind: string[] = [];
  const peers: Peer[] = ids.map((id) => {
    const sim = new PartySim(ids);
    return { id, sim, alive: true, play: new Netplay<In>({ links: net.links(id), me: id, players: ids, sim, emptyInput: { dx: 0, dy: 0 }, onDrop: (p) => dropped.push(`${id}:${p}`), onLeftBehind: () => leftBehind.push(id) }) };
  });
  const OFF = 200, frames: { at: number; svg: string }[] = [];
  for (let f = 0; f < OFF + offline + 400; f++) {
    net.deliver(f);
    if (f === OFF) net.cut('d');
    if (f === OFF + offline) net.restore('d');
    for (const p of peers) p.play.tick(f < OFF + offline + 300 ? bot(p.sim.state, p.id) : { dx: 0, dy: 0 });
    if (shots.includes(f - OFF)) frames.push({ at: f - OFF, svg: render(peers, `frame ${f}: d ${f < OFF ? 'online' : f < OFF + offline ? `offline since frame ${OFF}` : `back after ${offline} frames offline${peers[3]!.play.leftBehind ? ' · d knows the match went on without it (onLeftBehind) and stops' : ''}`}`) });
  }
  // Everyone stands still at the end, so screens can be compared even a tick apart (all but the tick count).
  const screen = (p: Peer) => hashState({ ...p.sim.state, tick: 0 });
  // Who is still in the match: not dropped by most of the others (a cut-off player drops everyone, alone).
  const stayed = peers.filter((p) => dropped.filter((d) => d.endsWith(`:${p.id}`)).length < (peers.length - 1) / 2);
  return { peers, dropped, leftBehind, frames, same: new Set(stayed.map(screen)).size === 1, stayed: stayed.map((p) => p.id), ticks: peers.map((p) => p.play.currentTick) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const offline = Number(process.argv[2] ?? 60);
  const r = hiccup(offline, [-20, offline / 2, offline + 120]);
  console.log(`offline ${offline} frames · dropped: ${r.dropped.join(' ') || 'nobody'} · left behind: ${r.leftBehind.join(' ') || 'nobody'} · ticks ${r.ticks.join(' ')} · same screens (${r.stayed.join(', ')}): ${r.same}`);
  mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
  for (const f of r.frames) writeFileSync(new URL(`./frames/hiccup-${f.at}.svg`, import.meta.url), f.svg);
}
