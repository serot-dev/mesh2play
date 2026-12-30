---
description: "Three judges drawn in private run the same fight and find who changed the result: Proof-of-Play, step by step."
---
# Judges, step by step

Two players fight slimes for gold, and three judges drawn in private run the same fight. One of them adds 5,000 gold to a player at tick 137. `examples/judges/run.ts` shows how it is found, with the pieces of [`@mesh2play/proof`](/packages/proof).

Most games never need this: their [committees](/guide/things#shared-things-everybody-s) already check each other, and [Proof-of-Play](/guide/proof-of-play) says who signs what. It is for a game that wants its own judges among many players.

## Try it in your browser

Press **Run it**: it is the same code as `examples/judges`, bundled for the browser. Nothing is installed.

<Demo src="/demos/judges.html" code="examples/judges/run.ts" title="Judges, step by step" :height="560" />

```
1) Judges (drawn in private): node5, node8, node9
2) 400 signed player inputs accepted
3) Checkpoint votes:
   tick 50: agreed=true dissenters=—
   tick 100: agreed=true dissenters=—
   tick 150: agreed=true dissenters=node9
   tick 200: agreed=true dissenters=node9
4) They part at tick 138, found in 5 rounds · run again, that tick says node5 is right
5) node9 slashed 300 gold · may judge again: false
6) Receipt of 5295 gold: pending_audit → audit confirmed → final
7) Phone checks player 1's purse against the checkpoint root with 4 hashes: true
```

(Node names change on every run: keys are random.)

## The steps in code

```ts
// 1. The draw: each player makes its own ticket, and nobody knows who judges until they are shown
const draw = { beacon: beaconValue, match: denId, epoch };
const tickets = nodes.map((n) => sortitionTicket(n.secretKey, n.publicKey, draw, rep.weight(n.publicKey)));
const judges = resolveSortition(tickets, draw, 3, (pk) => rep.weight(pk));

// 2. Players sign every action
const env = signInput(player.secretKey, player.publicKey, seq, tick, { player: 1, hit: slimeId });
ledger.accept(env, tick);

// 3. Every 50 ticks each judge signs the Merkle root of the state
signCheckpoint(sk, pk, { sector: denId, tick, state: snapshotMerkleRoot(sim.snapshot()), inputs: hashValue(inputs), prev: '' });
tallyVotes(judgeIds, votes);

// 4. Two differ: the first tick they part at, and only that one run again
const { tick: first } = await findDivergence(100, 150, honest, suspect);
arbitrateStep(new Den(beaconValue), suspect.snaps[first - 1], honest.hashes[first - 1], inputs[first - 1], { a, b });

// 5. The one that lied loses its bond and its standing
bonds.slash(liar, 300, `lied at tick ${first}`);
rep.record(liar, 'caught');

// 6. A receipt worth a lot waits for somebody else to run it, who is not told the answer
evaluateReceipt(receipt, sigs, judgeIds, { auditAboveValue: 300 });
judgeAudit(task, answerAudit(sk, pk, task.id, runAudit(new Den(beaconValue), blindAuditTask(task))));

// 7. A phone checks one entity and runs nothing
verifyMerkleProof(receipt.checkpoint, leaves[i], tree.proof(i));
```

The den's loot uses `new Rng(seedFrom(beaconValue, slimeId, tick))`: no judge could choose or know a drop before the beacon said its number.

## Run it yourself

With Node 20 or newer, in a copy of the repository:

```bash
npm ci && npm run build   # once
npx tsx examples/judges/run.ts
```
