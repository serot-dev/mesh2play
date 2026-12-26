# @mesh2play/trust

Proof-of-Play primitives that make a simulation run by third parties **verifiable**. Read [Mesh mode](/guide/mesh-mode) for the full protocol.

```bash
npm i @mesh2play/trust
```

Cryptography: Ed25519, SHA-256 and SHA-512 from [`@noble`](https://paulmillr.com/noble/) (audited, dependency-free, browser and Node).

## Keys and signatures

```ts
const { publicKey, secretKey } = generateKeyPair();
const sig = signValue(secretKey, { gold: 10 });   // signs the canonical JSON
verifyValue(publicKey, { gold: 10 }, sig);        // true
hashValue(snapshot);                              // SHA-256 hex
```

## VRF

ECVRF-EDWARDS25519-SHA512-TAI ([RFC 9381](https://www.rfc-editor.org/rfc/rfc9381)), verified against the RFC's official test vectors.

```ts
const { output, proof } = vrfProve(secretKey, 'any input');
vrfVerify(publicKey, 'any input', proof);   // → output, or null
```

## Private sortition

```ts
const ticket = sortitionTicket(sk, pk, beaconValue, sectorId, epoch, weight);
verifyTicket(ticket, beaconValue, weightOf);
const tribunal = resolveSortition(tickets, beaconValue, 3, weightOf); // lowest valid scores
latencyWeight(baseWeight, measuredRtt(rttsFromPlayers), 60); // favour nearby nodes (RTT measured by others)
shadowMembership(beaconValue, sectorId, 500); // should the hub secretly join? (5%)
selectTribunal(beaconValue, sectorId, candidates, { size: 3, region: 'eu', excludeAccounts }); // public variant
```

## Signed inputs

```ts
const env = signInput(secretKey, publicKey, seq, tick, { t: 'move', dir: 2 });
const ledger = new InputLedger({ maxPastTicks: 20, maxFutureTicks: 10 });
ledger.accept(env, currentTick);  // null | 'malformed' | 'bad_signature' | 'replayed' | 'too_old' | 'too_far_ahead'
```

## Sealed randomness beacon

```ts
const beacon = HashChainBeacon.create(100_000);         // hub: keeps the secret
publish(beacon.commitment);
const v = new BeaconVerifier(commitment);                // every node (a value may skip at most 100,000 epochs: maxGap)
v.accept(epoch, beacon.reveal(epoch));                   // verifies without the secret
```

## Checkpoints and Merkle proofs

```ts
const chain = new CheckpointChain(sectorId);
const cp = chain.append(tick, snapshotMerkleRoot(world.snapshot()), inputsSinceLast);
CheckpointChain.verify(chain.items);       // detects any change to the past

const leaves = snapshotLeaves(world.snapshot());   // [meta, [entityId, {component: data}], ...]
const tree = new MerkleTree(leaves);
verifyMerkleProof(tree.root, leaves[i], tree.proof(i));   // check ONE entity
```

## Votes

```ts
const vote = signCheckpoint(nodeSk, nodePk, cp);
tallyVotes(memberIds, votes);   // { agreed, winner, majority, dissenters, invalid }
```

## Receipts

```ts
const r: Receipt = { kind: 'loot', player, data: { item: 'crown' }, sector, tick, checkpoint: cpId, value: 5000 };
evaluateReceipt(r, members.map((m) => signReceipt(m.sk, m.pk, r)), memberIds, { auditAboveValue: 1000 });
// { status: 'final' | 'pending_audit' | 'rejected', signers }
```

## Audits and disputes

```ts
const computed = runAudit(new MySector(), task);                  // auditor (Web Worker)
const blind = blindAuditTask(task);                                  // what the auditor gets: no claimed hash
commitAudit(sk, pk, task.id, computed, saltHex);                   // { commit, reveal } for answers over gossip; verifyReveal(commit, reveal)
judgeAudit(task, answerAudit(sk, pk, task.id, computed));         // 'confirmed' | 'disputed' | ...
judgeAudit(canaryTask, answer, knownTruth);                       // 'auditor_failed_canary'
shouldAudit(beaconValue, chunkId, 500, value, 1000);
evasionProbability(100, 500);                                     // ≈ 0.006

const { tick } = await findDivergence(agreedTick, disputedTick, partyA, partyB); // log2(n) rounds
arbitrateStep(sim, snapshotBefore, agreedHash, inputsOfTick, { a, b });          // 'a' | 'b' | 'neither' | 'bad_snapshot'
```

## Bonds and reputation

```ts
const bonds = new BondLedger();
bonds.deposit(node, 1000); bonds.lock(node, 300, 'sector 12');
bonds.slash(node, 300, 'lied at tick 138'); bonds.release(node, 300);

const rep = new ReputationBook({ agree: 1, dissent: -20, caught: -1000, minToHost: 100, max: 10000 });
rep.record(node, 'caught'); rep.canHost(node); rep.weight(node);
```

[Full API →](/api/)

## drand beacon

Verifies League of Entropy beacons offline (scheme `bls-unchained-g1-rfc9380`, quicknet by default). Tested against a real round.

```ts
const drand = new DrandVerifier();       // or new DrandVerifier({ publicKey, genesisTime, period })
drand.verify({ round, randomness, signature }); // → randomness, or null
drand.roundAt(Date.now());
```

## Sealed loot and attempt chains

```ts
const rng = sealedRng(seedFromHub, 'boss', 7);   // same drop every time
const chain = new AttemptChain(lastCheckpoint);
chain.append(tick, action);                       // → head hash
chain.syncRequest();                              // → POST /v1/offline/sync
AttemptChain.verify(log, head);                   // tamper check
```

On Node ≥ 22.3, `verifyValue` uses native OpenSSL Ed25519 (~10× faster); everywhere it enforces strict RFC 8032 rules so browsers, Node and PHP/libsodium agree on every signature. In a game, `verifyValueLater(publicKey, value, signature)` answers the same as a promise, with the browser's own cryptography, away from the page's thread: in Chrome each check holds the page 0.001 ms instead of 0.44 ms, and answers in under 0.1 ms. A browser without Ed25519 checks as `verifyValue` does.

## Receipt batches

```ts
batchHeader(receipts);                       // { t: 'mesh2play-batch', root, count }
signBatch(sk, pk, receipts);                 // one signature for the whole batch
evaluateBatch(receipts, sigs, members, { auditAboveValue: 1000 }); // { root, statuses, signers }
new MerkleTree(receipts).proof(i);           // prove one receipt belongs to a signed batch
```

## Other helpers

| Export | What it is for |
|---|---|
| `sha256(data)`, `publicKeyOf(secretKey)` | SHA-256 in hex, and the public key of a secret key. |
| `checkpointId`, `receiptId` | Id (hash) of a checkpoint or a receipt. |
| `verifyInput`, `verifyCheckpoint`, `verifyAnswer` | Check the signature of a signed input, checkpoint or audit answer. |
| `DEFAULT_REPUTATION` | Default reputation rules: +1 agree, −20 dissent, −1000 caught, 100 to host, capped at 10 000. |
