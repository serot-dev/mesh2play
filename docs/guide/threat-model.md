---
description: "Who may attack a Mesh2Play app, what each attack meets and with which test it is proved, and what is not covered."
---
# Threat model

This page lists what Mesh2Play protects, who it protects it from, and where the remaining risks are. It is the starting point for a security review. `AUDIT.md` in the repository lists every finding so far and how it was fixed.

## What is worth attacking

| Asset | Where it lives | Why it matters |
|---|---|---|
| Balances, items, entitlements | Hub database (`m2p_balances`, `m2p_items`, `m2p_entitlements`) | Real value; can be sold for money |
| Real-money orders | Hub (`m2p_orders`) and the payment providers | Fraud, chargebacks |
| Accounts and sessions | Hub (`m2p_accounts`, session tokens) | Account takeover |
| Player personal data | Hub (email, Google id) | GDPR |
| Fairness of play | The simulation on the players' devices: each its own, and committees | Cheating ruins games |
| Availability | Hub, edge hubs, the mesh | Outages, DDoS |

## Who attacks

1. **A cheating player** with a modified client: forges inputs, packets and receipts, replays and reorders messages, runs many accounts.
2. **A colluding group** that controls several reputable nodes and tries to sign for each other.
3. **A network attacker** between players or between a player and the hub: drops, delays, duplicates or forges packets.
4. **A flooder**: DDoS on the hub, spam through gossip, signalling or friend requests.
5. **A thief** with someone else's purchase receipt, session token or store transaction.
6. **A compromised or careless operator** (the game developer's own server): out of scope for what the library can prevent, but the hub keeps admin actions flagged.

## Trust boundaries

```
player device ──(HTTPS)──► hub (trusted, holds value)
      │                         ▲
      └──(WebRTC, untrusted)──► other players (trusted only together, up to a limit)
```

- **The hub is the only trusted party for value.** Nothing a client sends is a result; value changes only through receipts signed by several accounts: judges with standing, or a committee within its hourly limit; valuable ones wait for audits.
- **No player is trusted alone.** Trust comes from quorum (⌊n/2⌋+1 distinct accounts with standing), random audits, canaries and reputation that only trusted nodes can confer.
- **Payment providers are trusted only through signatures**: Stripe-Signature, HMAC for the custom webhook, Apple's certificate chain (pinned root), and Google's API over TLS with a service account.

## Defences, by attack

| Attack | Defence | Tested in |
|---|---|---|
| Forged or replayed inputs | Ed25519 signed inputs, sequence numbers, tick windows | `proof`, `verified` tests |
| Minting value with fresh accounts | Judges need standing or operator trust; never the beneficiary; distinct accounts | `attacks.test.ts` |
| Lazy or copied audits | Blind tasks, commit-reveal, votes (dissent must be outvoted), canaries | `trust.test.ts`, `attacks2.test.ts` |
| Reputation farming or tanking | Only accounts with standing give it, one opinion for each account and node; nothing said against a player takes any | `attacks2.test.ts` |
| A committee of friends that agrees on a lie | A witness drawn by the hub runs each tick far from them and signs what the thing gives; without it, a low limit an hour and a hold | `shared-follow.test.ts` (witnesses), conformance |
| An honest player taken for a cheat | What others say is a hint, never a sentence; a committee replaces a leader without a blame; only a verdict of the staff has effects, the player reads why, may appeal, and gets everything back if it was wrong | `fair.test.ts`, `justice.test.ts`, conformance |
| A banned player still in the game | A list signed by the hub, passed from player to player: nobody listens to it any more, in seconds | `bans.test.ts` |
| Double spending, overflow | Atomic `transact`, escrow, exact integer arithmetic, caps, conditional updates in SQL | conformance (all databases) |
| Front-running a receipt | Rejected receipts are not remembered; one winner in parallel submissions | conformance |
| Loot re-rolls | One sealed roll per stable box id until claimed | conformance |
| Stolen purchase receipt | Purchases must carry the buyer's account id; one order per store transaction | conformance (`iap`) |
| Forged store transactions | Apple x5c chain to the pinned root, OIDs, signature; Google verified with Google | `hub.test.ts`, conformance |
| Gossip forgery, suppression, junk | Origin signatures verified before de-duplication; strikes and bans; validating handlers | `mesh.test.ts` |
| Eclipse | Reserved outbound links | `mesh.test.ts` |
| Fake low ping | RTT timed against our own ping; median of others' measurements | `mesh.test.ts`, `trust.test.ts` |
| A false leader shown to the crowd, or a hit sent twice | The crowd follows only a leader whose mandate most of the committee before it signed; each player's total signed and counted once | `committee.test.ts`, `shared-crowd.test.ts` |
| Hostile binary packets | Bounded, stateless decoder that throws, fuzzed with 5000 random inputs (TypeScript and Rust) | `sync.test.ts`, `compat.rs` |
| Banned players on edge hubs | The anchor hub checks each player every time its edge hub asks for it (35 s at most) | conformance, `packages/edge/test` |
| An edge hub's stolen key | It opens no player's session: each player's pass, given by the anchor hub, goes with what is asked for it, and signals go to the run of the edge hub it is on | conformance, `packages/edge/test` |
| An edge hub somebody broke into | Signals are signed by whoever sends them and what it carries is sealed: it can drop them, not read what players say or put itself between two. It can vouch for what things give until its key is out of `edges` | `packages/edge/test` |
| Timing attacks, IP spoofing, huge bodies | Constant-time compares, trusted proxy headers only, body limits | `attacks.test.ts` |
| DDoS | Rate limits per IP, CDN in front of the hub, edges for signalling, per-peer budgets in the mesh | `docs/guide/security` |

## What is not covered (residual risk)

- **A committee of friends, up to its limit** (`committeeValuePerHour`). Above it somebody they did not choose has to sign ([Proof-of-Play](/guide/proof-of-play#who-may-sign-and-how-much)).
- **A majority of the judges colluding.** Audits and canaries catch it after the fact, with a probability that grows with the number of attempts. High-value results should stay provisional until audited.
- **An auditor colluding with those it audits.** Auditors are drawn at random and must have standing, which makes it expensive, not impossible.
- **Client-side cheats that do not touch shared state** (wallhacks, aimbots reading local memory). Anti-tamper on the client is the game's job.
- **Apple OCSP revocation** of signing certificates is not checked online; a revoked Apple certificate would still verify until it expires.
- **Google refunds** are not pulled automatically yet (Apple refunds arrive by notification). Check Google's voided purchases API periodically.
- **The protocol has not had an independent security audit.** See `AUDIT-SCOPE.md` for what an auditor should look at first.
