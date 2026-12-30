// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Code of the guides in one runnable file (each section is in a page of the docs):
 *  1. Randomness: deterministic, sealed, private sortition, public drand.
 *  2. Worlds: one world for everyone vs one world per region, server picker.
 *  3. Economy: valuable state rebuilt from the ledger of final receipts.
 *  4. Scaling: anchor hub + edge hubs with rendezvous routing.
 *  5. Shop, trading, market and a furnished house.
 *
 * Run: npx tsx examples/guides/run.ts
 */
import { Rng, seedFrom } from '@mesh2play/core';
import { HubClient, pickEdge } from '@mesh2play/hub';
import { createHub } from '@mesh2play/hub/server';
import { MemoryStore, Mesh2Play } from 'mesh2play';
import { DrandVerifier, generateKeyPair, resolveSortition, sealedRng, signBatch, sortitionTicket, type Receipt } from '@mesh2play/proof';

const secret = 'guides-secret-'.padEnd(40, 'x');
const ADMIN = 'guides-admin-token';
const home = createHub({
  secret, adminToken: ADMIN, bcryptCost: 4, ratePerMinute: 1e6,
  worlds: [
    { id: 'global', name: 'Global', region: 'global' },
    { id: 'eu1', name: 'Europe 1', region: 'eu', capacity: 2000 },
    { id: 'na1', name: 'America 1', region: 'na', capacity: 2000 },
  ],
  catalog: [
    { sku: 'plot-7', kind: 'house.plot', price: { currency: 'gold', amount: 500 }, unique: true, attrs: { street: 'Oak', size: 'small' } },
    { sku: 'sofa', kind: 'furniture.sofa', price: { currency: 'gold', amount: 40 } },
    { sku: 'lamp', kind: 'furniture.lamp', price: { currency: 'gold', amount: 15 } },
  ],
  marketFeeBp: 500, // 5% of every sale leaves the economy (a gold sink)
});
// Edge hubs per region: signalling close to the players (no database).
const edge = () => createHub({ secret, edgeOnly: true, ratePerMinute: 1e6 });
const edges = { 'https://edge-eu1.example': edge(), 'https://edge-eu2.example': edge(), 'https://edge-na1.example': edge() };
const edgesByRegion: Record<string, string[]> = {
  eu: ['https://edge-eu1.example', 'https://edge-eu2.example'],
  na: ['https://edge-na1.example'],
  global: Object.keys(edges),
};
// In-process "network": route each URL to its hub.
const net = ((input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init);
  const origin = new URL(req.url).origin;
  return (edges[origin as keyof typeof edges] ?? home).fetch(req);
}) as typeof fetch;

// ---------------------------------------------------------------- 1. Randomness
console.log('1) Randomness');
const combat = new Rng(seedFrom('match-77', 'tick', 120));
console.log('   deterministic dice (same on every device):', [1, 2, 3].map(() => combat.int(1, 6)).join(', '));
const nodes = Array.from({ length: 6 }, () => generateKeyPair());
const draw = { beacon: 'f'.repeat(64), match: 12, epoch: 1 };
const tickets = nodes.map((k) => sortitionTicket(k.secretKey, k.publicKey, draw, 100));
console.log('   three judges for match 12, drawn in private:', resolveSortition(tickets, draw, 3, () => 100).map((t) => t.node.slice(0, 6)).join(', '));
const drand = new DrandVerifier();
console.log('   drand round 1000 verified:', drand.verify({
  round: 1000,
  randomness: 'fe290beca10872ef2fb164d2aa4442de4566183ec51c56ff3cd603d930e54fdd',
  signature: 'b44679b9a59af2ec876b1a6b1ad52ea9b1615fc3982b19576350f93447cb1125e342b73a8dd2bacbe47e4b6b63ed5e39',
}) !== null);

const players = await Promise.all(['ana', 'ben', 'chen', 'dora'].map(async (name) => {
  const g = await Mesh2Play.create({ hubUrl: 'https://home.example', fetch: net, store: new MemoryStore() });
  await g.register(`${name}@example.com`, 'a-good-password');
  return { name, g, key: (await g.deviceKey()).publicKey };
}));
const ana = players[0]!;
const roll1 = (await ana.g.loot('chest:forest:17')).int(1, 100);
const roll2 = (await ana.g.loot('chest:forest:17')).int(1, 100);
console.log(`   sealed loot: first try ${roll1}, reload and retry ${roll2} → rerolling is pointless`);
void sealedRng;

// ---------------------------------------------------------------- 2. Worlds
console.log('2) Worlds');
// One world for everyone: rooms are "global:<sector>" regardless of where players live.
await players[0]!.g.hub!.announce('global:sector-1', players[0]!.key);
await players[1]!.g.hub!.announce('global:sector-1', players[1]!.key);
// One world per region: players pick "eu1" or "na1" in a server picker.
await players[2]!.g.hub!.announce('eu1:sector-1', players[2]!.key);
await players[3]!.g.hub!.announce('na1:sector-4', players[3]!.key);
for (const w of await ana.g.worlds()) console.log(`   [${w.region}] ${w.name.padEnd(10)} ${w.online} online${w.full ? ' (full)' : ''}`);

// ---------------------------------------------------------------- 3. Economy
console.log('3) Economy from the ledger');
const judges = await Promise.all([0, 1, 2].map(async (i) => {
  const c = new HubClient({ url: 'https://home.example', fetch: net });
  await c.register(`judge${i}@example.com`, 'a-good-password');
  const k = generateKeyPair();
  await c.registerKey(k.secretKey, k.publicKey);
  // Judges need standing: here the operator marks them trusted (in a live game they earn reputation).
  await c.call('POST', '/admin/trust', { key: k.publicKey, trusted: true }, { 'x-admin-token': ADMIN });
  return { c, k };
}));
const me = ana.g.account!.id;
const receipts: Receipt[] = [
  { kind: 'gold', player: me, data: { gold: 120 }, sector: 1, tick: 10, checkpoint: 'cp-a', value: 120 },
  { kind: 'item', player: me, data: { item: 'iron-sword' }, sector: 1, tick: 11, checkpoint: 'cp-a', value: 300 },
  { kind: 'gold', player: me, data: { gold: -50 }, sector: 1, tick: 12, checkpoint: 'cp-a', value: 50 },
];
await judges[0]!.c.submitBatch({
  receipts, members: judges.map((j) => j.k.publicKey),
  signatures: judges.slice(0, 2).map((j) => signBatch(j.k.secretKey, j.k.publicKey, receipts)), // 2 of 3 = quorum
});
const { state } = await ana.g.rebuild({ gold: 0, items: [] as string[] }, (s, r) =>
  r.kind === 'gold' ? { ...s, gold: s.gold + (r.data.gold as number) } : r.kind === 'item' ? { ...s, items: [...s.items, r.data.item as string] } : s,
);
console.log('   wallet rebuilt from signed receipts:', JSON.stringify(state));

// ---------------------------------------------------------------- 4. Scaling
console.log('4) Scaling with edge hubs');
// Each room goes to one edge of its world's region (rendezvous hashing).
const room = 'eu1:sector-2';
const url = pickEdge(room, edgesByRegion.eu!);
const e1 = await players[0]!.g.edge(url), e2 = await players[1]!.g.edge(pickEdge(room, edgesByRegion.eu!));
await e1.announce(room, players[0]!.key);
const seen = await e2.announce(room, players[1]!.key);
console.log(`   room ${room} → ${url}; players meet there: ${seen.peers.includes(players[0]!.key)}`);
const total = await ana.g.worlds(Object.keys(edges));
console.log('   online across home + edges:', total.map((w) => `${w.id}=${w.online}`).join(' '));

// ---------------------------------------------------------------- 5. Economy: shop, trade, market, house
console.log('5) Shop, trading, market and housing');
const ben = players[1]!;
const signedGrant = async (player: string, data: Record<string, unknown>) => {
  const r: Receipt = { kind: 'grant', player, data, sector: 1, tick: 99, checkpoint: `quest-${player}`, value: 1 };
  await judges[0]!.c.submitBatch({ receipts: [r], members: judges.map((j) => j.k.publicKey), signatures: judges.slice(0, 2).map((j) => signBatch(j.k.secretKey, j.k.publicKey, [r])) });
};
await signedGrant(me, { add: { gold: 800 } });                       // quest reward, signed by three judges
await signedGrant(ben.g.account!.id, { add: { gold: 300 }, items: [{ kind: 'weapon.axe', attrs: { dmg: 9 } }] });
const hubA = ana.g.hub!, hubB = ben.g.hub!;
const plot = await hubA.buy('plot-7');                               // unique: nobody else can ever buy it
const sofa = await hubA.buy('sofa'), lamp = await hubA.buy('lamp');
await hubA.setContents(plot.uid, 0, [{ uid: sofa.uid, x: 2, y: 3, rot: 90 }, { uid: lamp.uid, x: 4, y: 1 }]);
const visit = await hubB.contents(plot.uid);                         // ben visits ana's house
console.log(`   ana bought ${plot.uid} and placed ${visit.entries.length} pieces; ben sees them at`, visit.entries.map((p) => `${p.x},${p.y}`).join(' '));
const axe = (await hubB.assets()).items.find((i) => i.kind === 'weapon.axe')!;
const offer = await hubB.offerTrade({ to: me, give: { items: [axe.uid] }, get: { currency: { gold: 120 } } });
await hubA.acceptTrade(offer.id);                                    // atomic swap
console.log('   trade done: ana has the axe:', (await hubA.assets()).items.some((i) => i.uid === axe.uid));
const listing = await hubA.sell(axe.uid, { currency: 'gold', amount: 200 });
await hubB.buyListing(listing.id);                                   // ben buys it back on the market
const [ga, gb] = [(await hubA.assets()).balances.gold, (await hubB.assets()).balances.gold];
console.log(`   market sale with 5% fee → ana ${ga} gold, ben ${gb} gold`);
