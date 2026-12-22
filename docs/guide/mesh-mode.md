---
description: "Mesh mode and Proof-of-Play: players host the game world and cannot cheat profitably, with random tribunals, signed receipts, audits and disputes."
---
# Mesh mode & Proof-of-Play

**Mesh mode** is the most demanding form of [Anchored Mesh](/guide/anchored-mesh): a hosting mode where **player nodes** simulate sectors of the world, and **Proof-of-Play** is the protocol that makes it impossible for them to cheat profitably. A small optional **hub** (PHP on any shared hosting, or Node/edge) keeps accounts, the randomness beacon, receipts and punishments.

It is not pure P2P: it is *verified volunteer computing*, closer to optimistic rollups than to a blockchain. Consensus is local (3 nodes per sector), so it is fast; verification is asynchronous, so it adds no latency.

::: info Status
In 0.5 there are no sector hosts: each player runs its own things, and what they share is kept by a [committee](/guide/open-world#a-thing-kept-by-a-few-a-boss-the-ball-a-door) of the players there. The primitives on this page (`@mesh2play/trust`: sortition, checkpoints, votes, disputes, audits) are being moved onto committees in this release: auditors already re-run a committee's ticks and count what differs. Until then, read "sector" below as "a thing a committee keeps".
:::

::: tip Recommendation
Launch with an authoritative server and enable Mesh mode in phases once there is a community: first random auditors, then tribunals for low-value zones. The same deterministic simulation runs in both modes.
:::

## The three layers

```
            ┌─────────────────── Hub (small, cheap) ─────────────────────┐
            │ accounts · beacon · receipts · bonds · reputation · disputes│
            └───────────▲──────────────────────────────────▲─────────────┘
       receipts with    │                                  │ audit answers
       quorum           │                                  │
┌───────────────────────┴───────┐               ┌──────────┴─────────────────┐
│ Sector tribunal (3 PC nodes)  │  audit tasks  │ Random auditors (phones and │
│ simulate, sign checkpoints    │ ────────────▶ │ PCs, in the background)     │
└───────────────────────────────┘               └─────────────────────────────┘
```

## The protocol, step by step

### 1. Private sortition (VRF)

Each eligible node computes its own lottery ticket with a [VRF](/packages/trust#vrf) (RFC 9381). Nobody knows who sits on a tribunal until the tickets are revealed, so members **cannot be bribed or attacked in advance**. The lowest scores win; weight comes from reputation and latency.

```ts
const t = sortitionTicket(sk, pk, beaconValue, sectorId, epoch, myWeight);
const tribunal = resolveSortition(allTickets, beaconValue, 3, weightOf);
```

Rules on top: a node never judges the sector where its own account plays; candidates come from the same region (`latencyWeight` favours low ping).

### 2. Signed inputs

Players sign every action. A host cannot invent an action or replay an old one.

```ts
const env = signInput(playerSk, playerPk, seq++, tick, { t: 'hit', target });
ledger.accept(env, currentTick); // 'bad_signature' | 'replayed' | 'too_old' | 'too_far_ahead' | null
```

### 3. Sealed randomness

Drops and hits use `seedFrom(beaconValue, entityId, tick)`. The beacon value for an epoch is only revealed when the epoch starts, and anyone can verify it against the published commitment.

### 4. Checkpoints and votes

Every N ticks each member signs a checkpoint whose state is the **Merkle root** of the sector snapshot. Honest nodes compute exactly the same root.

```ts
const cp = { sector, tick, state: snapshotMerkleRoot(world.snapshot()), inputs: hashValue(inputs), prev };
const verdict = tallyVotes(members, votes.map((v) => signCheckpoint(sk, pk, v)));
```

Players receive state from the **fastest** member; votes are compared in parallel, so they add no latency. If a member drops, another already has the state; if all drop, the sector returns to a fallback server.

### 5. Disputes by bisection

When a member dissents, the hub does not replay minutes of game. It **bisects**: "what was your hash at tick t?" — halving the window each round — until it finds the first divergent tick (`log₂(n)` rounds). Then it replays **one tick**:

```ts
const { tick } = await findDivergence(agreedTick, disputedTick, honest, suspect);
arbitrateStep(sim, snapshotBefore, agreedHash, inputsOfTick, { a: hashA, b: hashB }); // → 'a' | 'b'
```

### 6. Receipts with finality by value

Value changes become receipts signed by the tribunal. Low value: final immediately. High value: **pending audit** and not tradable until confirmed — so a cheater cannot launder loot.

### 7. Random auditors

Random players get anonymous audit tasks and replay them in a Web Worker. They must return the **hash they computed** (not "OK"). Two more rules stop lazy or copied answers:
- **Blind tasks.** Auditors get `blindAuditTask(task)`, without the claimed result. The only way to answer correctly is to replay, and a guess simply disagrees with the honest majority.
- **Commit-reveal.** When answers travel over public gossip, each auditor publishes `commitAudit(…).commit` first and the reveal after the deadline, so nobody can copy an answer they have not seen yet. Answers sent straight to the hub are private and need no commitment.

Canary tasks with known answers catch an auditor even when it is alone. Valuable chunks are always audited.

```ts
const toAuditor = blindAuditTask(task);                                    // never send task.claimed
const { commit, reveal } = commitAudit(sk, pk, task.id, runAudit(sim, toAuditor), saltHex);
verifyReveal(commit, reveal) && judgeAudit(task, reveal);                  // the judge keeps the full task
shouldAudit(beaconValue, chunkId, 500, value, 1000); // 5% base, always above 1000
evasionProbability(100, 500);                       // ≈ 0.6% for 100 cheating attempts
```

On phones, auditors can check **a single entity** with a Merkle proof instead of a full replay.

### 8. Bonds and reputation

Hosting requires locking part of a deposit; getting caught burns it and destroys reputation. Cheating stops paying off.

## Honest limits

- **Critical mass**: with few players there are not enough nodes; start with your own.
- **Privacy (GDPR)**: direct WebRTC shows IPs; use TURN relays or explicit consent.
- **Device usage**: being a node or auditor must be opt-in, explained and preferably rewarded.
- **Massive collusion**: whoever controls many reputable nodes could win a tribunal; sortition, exclusions, audits, shadow members and slashing make it expensive.
- **Delayed detection**: a cheat is undone after it is detected, not before.

See it all working: [Mesh mode example](/examples/mesh).
