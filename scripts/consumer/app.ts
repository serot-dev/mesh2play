// Mesh2Play — developed by Serot.Dev — MIT License
import { HubClient } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { verifyAppleJws } from '@mesh2play/hub/iap';
import { Mesh2Play, MemoryStore } from 'mesh2play';
import { DeltaCodec, Replicator, ReplicaStore, Committee } from '@mesh2play/verified';
import { AOIGrid, World, defineComponent, rollDrops } from '@mesh2play/game';
import { DualTopic, SimNet } from '@mesh2play/weave';
import { Rng } from '@mesh2play/core';
import { msgpackCodec } from '@mesh2play/weave/msgpack';
import { generateKeyPair, blindAuditTask } from '@mesh2play/proof';

const hub = createHub({ secret: 'x'.repeat(40), bcryptCost: 4 });
const fetchHub = ((i: RequestInfo | URL, init?: RequestInit) => hub.fetch(new Request(i, init))) as typeof fetch;
const game = await Mesh2Play.create({ hubUrl: 'http://hub', fetch: fetchHub, store: new MemoryStore() });
await game.register('dev@example.com', 'a-good-password-123');
const rng = await game.loot('chest:1');
const drops = rollDrops([{ item: 'gold', weightBp: 10_000, min: 1, max: 5 }] as never, rng);
await game.record(1, { move: 'n' });
const sync = await game.sync();
const codec = new DeltaCodec({ x: { step: 0.25 }, hp: 'int' });
const rep = new Replicator({ maxUpdates: 8 });
const mirror = new ReplicaStore();
mirror.apply(codec.decode(codec.encode(rep.build('c', 1, [[1, { x: 1.25, hp: 9 }, 0]])!)));
const aoi = new AOIGrid({ cellSize: 16 });
aoi.set(1, 70, 10);
// A shared thing kept by a committee of one, on the simulated network.
const net = new SimNet({ seed: 1 });
const links = net.add('a');
const keeper = new Committee<{ n: number }, number>({ me: 'a', id: 'boss', links, size: 1, now: () => net.t, candidates: () => [{ id: 'a' }], spec: { spawn: () => ({ n: 0 }), step: (s, acts) => ({ n: s.n + acts.length }) } });
keeper.act({ name: 'hit', data: 1 });
net.run(500, (t) => t % 50 === 0 && keeper.tick());
const Pos = defineComponent('pos', { x: 0 });
const w = new World();
const id = w.spawn();
void Pos; void id; void DualTopic; void msgpackCodec; void HubClient; void verifyAppleJws;
void blindAuditTask({ id: 't', start: 0, inputs: [] });
console.log(JSON.stringify({ account: !!game.account, drops: Array.isArray(drops), sync: sync?.accepted, mirror: mirror.entities.get(1), near: [...aoi.within(64, 10, 16)].length, hits: keeper.state.n, key: generateKeyPair().publicKey.length, r: new Rng(1).int(1, 6) }));
