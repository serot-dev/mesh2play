<script setup>
import { withBase } from 'vitepress';
</script>

# Mesh mode

`examples/mesh/run.ts` runs the full [Proof-of-Play](/guide/mesh-mode) flow on a small sector where two players fight slimes for gold. The third tribunal member secretly adds 5000 gold at tick 137.

## Try it in your browser

Press **Run it**: it is the same code as `examples/mesh`, bundled for the browser. Nothing is installed.

<iframe :src="withBase('/demos/mesh.html')" loading="lazy" style="width:100%;height:560px;border:0;border-radius:12px;background:#0a0d14" title="Try it in your browser"></iframe>

```
1) Tribunal (private VRF sortition): node8, node1, node5
2) 400 signed player inputs accepted
3) Checkpoint votes:
   tick 50: agreed=true dissenters=—
   tick 100: agreed=true dissenters=—
   tick 150: agreed=true dissenters=node5
   tick 200: agreed=true dissenters=node5
4) Bisection: first divergent tick 138 found in 5 rounds · arbitration says node8 is right
5) node5 slashed 300 gold · can host again: false
6) Receipt of 337 gold: pending_audit → audit confirmed → final
7) Phone checks player 1's purse against the checkpoint root with 4 hashes: true
```

(Node names change on every run: keys are random.)

## The steps in code

```ts
// 1. Private sortition: each node draws its own VRF ticket
const tickets = nodes.map((n) => sortitionTicket(n.secretKey, n.publicKey, beaconValue, sectorId, epoch, rep.weight(n.publicKey)));
const tribunal = resolveSortition(tickets, beaconValue, 3, (pk) => rep.weight(pk));

// 2. Players sign every action
const env = signInput(player.secretKey, player.publicKey, seq, tick, { player: 1, hit: slimeId });
ledger.accept(env, tick);

// 3. Every 50 ticks: signed checkpoints with the snapshot's Merkle root
signCheckpoint(sk, pk, { sector, tick, state: snapshotMerkleRoot(sim.snapshot()), inputs: hashValue(inputs), prev: '' });
tallyVotes(memberIds, votes);

// 4. Dispute: find the first bad tick, replay only that one
const { tick: first } = await findDivergence(100, 150, honest, suspect);
arbitrateStep(new Sector(beaconValue), suspect.snaps[first - 1], honest.hashes[first - 1], inputs[first - 1], { a, b });

// 5. Punish
bonds.slash(cheater, 300, `lied at tick ${first}`);
rep.record(cheater, 'caught');

// 6. Valuable receipt → audit → final
evaluateReceipt(receipt, sigs, memberIds, { auditAboveValue: 300 });
judgeAudit(task, answerAudit(sk, pk, task.id, runAudit(new Sector(beaconValue), task)));

// 7. A phone verifies one entity without replaying anything
verifyMerkleProof(receipt.checkpoint, leaves[i], tree.proof(i));
```

Loot in the sector uses **sealed randomness**: `new Rng(seedFrom(beaconValue, slimeId, tick))`, so no node could have chosen or predicted a drop.

## Run it yourself

With Node 20 or newer, in a copy of the repository:

```bash
npm ci && npm run build   # once
npx tsx examples/mesh/run.ts
```
