// Mesh2Play — developed by Serot.Dev — MIT License
/**
 * Example: Mesh mode, powered by Proof-of-Play.
 *
 * A sector is simulated by a tribunal of player nodes chosen by PRIVATE
 * sortition (VRF). One node cheats. The full flow catches and punishes it:
 *
 *   sortition → signed inputs → signed checkpoints (Merkle roots) → vote →
 *   bisection dispute → one-tick arbitration → slashing → receipt audit →
 *   a phone checks one entity with a Merkle proof
 *
 * Run: npx tsx examples/mesh/run.ts
 */
import { Rng, seedFrom } from '@mesh2play/core';
import { World, defineComponent, type WorldSnapshot } from '@mesh2play/ecs';
import { DropTableSchema, rollDrops } from '@mesh2play/rules';
import {
  BondLedger, HashChainBeacon, InputLedger, MerkleTree, ReputationBook, answerAudit, blindAuditTask, arbitrateStep, evaluateReceipt,
  findDivergence, generateKeyPair, hashValue, judgeAudit, resolveSortition, runAudit, signCheckpoint, signInput,
  signReceipt, snapshotLeaves, snapshotMerkleRoot, sortitionTicket, tallyVotes, verifyMerkleProof,
  type ReplayableSim, type Receipt,
} from '@mesh2play/trust';

// ---------- The sector simulation (identical code on every node) ----------
const Purse = defineComponent('purse', { gold: 0, kills: 0 });
const Slime = defineComponent('slime', { hp: 3 });
const drops = DropTableSchema.parse([{ item: 'gold', chance: 9000, min: 1, max: 9 }, { item: 'crown', chance: 300 }]);
type Input = { player: number; hit: number }; // which slime to hit

class Sector implements ReplayableSim<WorldSnapshot, Input> {
  world = new World({ seed: 1 }).register(Purse, Slime);
  constructor(private beacon: string, private cheatAtTick = -1) {}
  setup() {
    for (let i = 0; i < 2; i++) this.world.add(this.world.spawn(), Purse);
    for (let i = 0; i < 6; i++) this.world.add(this.world.spawn(), Slime);
    return this;
  }
  restore(s: WorldSnapshot) { this.world.restore(s); }
  snapshot() { return this.world.snapshot(); }
  applyInputs(inputs: readonly Input[]) {
    for (const { player, hit } of inputs) {
      const slime = this.world.get(hit, Slime), purse = this.world.get(player, Purse);
      if (!slime || !purse) continue;
      if (--slime.hp > 0) continue;
      purse.kills++;
      // Sealed randomness: nobody could predict the beacon value when the fight started.
      for (const d of rollDrops(drops, new Rng(seedFrom(this.beacon, hit, this.world.tick)))) {
        if (d.item === 'gold') purse.gold += d.qty;
        if (d.item === 'crown') purse.gold += 1000;
      }
      slime.hp = 3; // respawns
    }
  }
  step() {
    if (this.world.tick === this.cheatAtTick) this.world.require(1, Purse).gold += 5000; // ← the cheat
    this.world.step();
  }
}

// ---------- 1. Core: beacon, bonds, reputation ----------
const beacon = HashChainBeacon.create(1000, 'hub-secret');
const epoch = 7, sectorId = 42, beaconValue = beacon.reveal(epoch);
const nodes = Array.from({ length: 10 }, (_, i) => ({ ...generateKeyPair(), name: `node${i}` }));
const bonds = new BondLedger(), rep = new ReputationBook();
for (const n of nodes) {
  bonds.deposit(n.publicKey, 1000);
  for (let i = 0; i < 120 + nodes.indexOf(n) * 10; i++) rep.record(n.publicKey, 'agree');
}
const nameOf = (pk: string) => nodes.find((n) => n.publicKey === pk)!.name;

// ---------- 2. Private sortition (VRF): each node draws its own ticket ----------
const tickets = nodes.map((n) => sortitionTicket(n.secretKey, n.publicKey, beaconValue, sectorId, epoch, rep.weight(n.publicKey)));
const tribunal = resolveSortition(tickets, beaconValue, 3, (pk) => rep.weight(pk));
console.log(`1) Tribunal (private VRF sortition): ${tribunal.map((t) => nameOf(t.node)).join(', ')}`);
for (const t of tribunal) bonds.lock(t.node, 300, `sector ${sectorId} epoch ${epoch}`);

// ---------- 3. Players sign their actions ----------
const players = [generateKeyPair(), generateKeyPair()];
const ledger = new InputLedger({ maxPastTicks: 1000, maxFutureTicks: 1000 });
const inputsByTick: Input[][] = [];
for (let t = 0; t < 200; t++) {
  const row: Input[] = [];
  players.forEach((p, i) => {
    const input = { player: i + 1, hit: 3 + ((t + i) % 6) };
    const env = signInput(p.secretKey, p.publicKey, t, t, input);
    if (!ledger.accept(env, t)) row.push(env.input);
  });
  inputsByTick.push(row);
}
console.log(`2) ${inputsByTick.flat().length} signed player inputs accepted`);

// ---------- 4. The tribunal simulates; the third member cheats at tick 137 ----------
const replicas = tribunal.map((t, i) => ({ node: t.node, sim: new Sector(beaconValue, i === 2 ? 137 : -1).setup(), hashes: [] as string[], snaps: [] as WorldSnapshot[] }));
const start = replicas[0]!.sim.snapshot();
for (const r of replicas) {
  r.hashes.push(hashValue(r.sim.snapshot()));
  r.snaps.push(r.sim.snapshot());
}
let verdictLine = '';
for (let t = 0; t < 200; t++) {
  for (const r of replicas) {
    r.sim.applyInputs(inputsByTick[t]!);
    r.sim.step();
    r.hashes.push(hashValue(r.sim.snapshot()));
    r.snaps.push(r.sim.snapshot());
  }
  if ((t + 1) % 50 === 0) {
    const votes = replicas.map((r) => {
      const n = nodes.find((x) => x.publicKey === r.node)!;
      const cp = { sector: sectorId, tick: t + 1, state: snapshotMerkleRoot(r.sim.snapshot()), inputs: hashValue(inputsByTick.slice(t - 49, t + 1)), prev: '' };
      return signCheckpoint(n.secretKey, n.publicKey, cp);
    });
    const v = tallyVotes(replicas.map((r) => r.node), votes);
    verdictLine += `   tick ${t + 1}: agreed=${v.agreed} dissenters=${v.dissenters.map(nameOf).join(',') || '—'}\n`;
  }
}
console.log(`3) Checkpoint votes:\n${verdictLine.trimEnd()}`);

// ---------- 5. Dispute: bisection finds the exact tick, the hub replays ONE tick ----------
const honest = replicas[0]!, cheater = replicas[2]!;
const party = (r: typeof honest) => ({ hashAt: (t: number) => r.hashes[t]! });
// Votes agreed at tick 100 and disagreed at tick 150: search only that window.
const { tick: first, rounds } = await findDivergence(100, 150, party(honest), party(cheater));
const verdict = arbitrateStep(new Sector(beaconValue), cheater.snaps[first - 1]!, honest.hashes[first - 1]!, inputsByTick[first - 1]!, {
  a: honest.hashes[first]!, b: cheater.hashes[first]!,
});
console.log(`4) Bisection: first divergent tick ${first} found in ${rounds} rounds · arbitration says ${verdict === 'a' ? nameOf(honest.node) : nameOf(cheater.node)} is right`);
const slashed = bonds.slash(cheater.node, 300, `lied at tick ${first}`);
rep.record(cheater.node, 'caught');
console.log(`5) ${nameOf(cheater.node)} slashed ${slashed} gold · can host again: ${rep.canHost(cheater.node)}`);
for (const r of replicas.slice(0, 2)) bonds.release(r.node, 300, 'honest work');

// ---------- 6. A valuable receipt waits for audit, a random auditor confirms ----------
const finalHonest = honest.sim.snapshot();
const gold = honest.sim.world.require(1, Purse).gold;
const receipt: Receipt = { kind: 'gold', player: players[0]!.publicKey, data: { gold }, sector: sectorId, tick: 200, checkpoint: snapshotMerkleRoot(finalHonest), value: gold };
const sigs = replicas.slice(0, 2).map((r) => signReceipt(nodes.find((n) => n.publicKey === r.node)!.secretKey, r.node, receipt));
const status = evaluateReceipt(receipt, sigs, replicas.map((r) => r.node), { auditAboveValue: 300 }).status;
const auditor = generateKeyPair();
const task = { id: 'opaque-1', start, inputs: inputsByTick, claimed: hashValue(finalHonest) };
// The auditor gets the BLIND task (no claimed hash): it can only answer by replaying.
const answer = answerAudit(auditor.secretKey, auditor.publicKey, task.id, runAudit(new Sector(beaconValue), blindAuditTask(task)));
const outcome = judgeAudit(task, answer);
console.log(`6) Receipt of ${gold} gold: ${status} → audit ${outcome} → ${outcome === 'confirmed' ? 'final' : 'held'}`);

// ---------- 7. A phone verifies ONE entity with a Merkle proof (no full replay) ----------
const leaves = snapshotLeaves(finalHonest);
const tree = new MerkleTree(leaves);
const idx = leaves.findIndex((l) => Array.isArray(l) && l[0] === 1);
const ok = verifyMerkleProof(receipt.checkpoint, leaves[idx], tree.proof(idx));
console.log(`7) Phone checks player 1's purse against the checkpoint root with ${tree.proof(idx).length} hashes: ${ok}`);
