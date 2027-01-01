# Mesh2Play audit — 2026-11-25 to 2026-12-25

Audit carried out by **Serot.Dev**.

## In numbers

| | |
|---|---|
| Review passes | 265 |
| Findings recorded | **452** |
| Fixed in code (most with an automated test, the rest checked by hand; most in both hubs) | **407** |
| Reviewed with nothing to fix (no defect: angles checked and kept as tests) | 3 (#238, #240, #243) |
| Open | 0 known |
| Tests at the end | 960 TypeScript tests (also on Node 20 and 24), the 15 concept examples and the rollback duel played in real Chrome, the Node hub under Bun, Deno and workerd, two real Chrome pages over WebRTC (data, voice, a TURN relay, a hub outage), 200 players with real WebRTC on the PHP hub with MariaDB and with PostgreSQL, the PHP hub under Apache with MariaDB, behind nginx + PHP-FPM and on PHP 8.4 and 8.5, the packed npm packages in an empty project, the conformance suite on Node and on PHP with SQLite, MariaDB and PostgreSQL (every gated check included), 82 PHP suite tests per database, the four fuzzers, 11 Rust tests, the C ABI and C# binding run against the native library, 430 checked doc snippets; since publication, the CI on GitHub: Node 20, 22 and 24, and PHP 8.3, 8.4 and 8.5 each with SQLite, MariaDB 11 and PostgreSQL 16 (`en_US.UTF-8`) |


Internal review of version 0.3.0. It is **not** a substitute for an independent security audit, which is still recommended before real money is involved.

## Scope and method

- **Code read:** both hubs (TypeScript and PHP), economy, payments, trust primitives, mesh runtime (overlay, `PeerLinks`, `Netplay`, signalling), SDK and the Rust core bindings.
- **Attacks reproduced:** each suspected hole was first written as an attack in `packages/hub/test/attacks.test.ts`, confirmed against the old code, then fixed. The same attacks were added to the conformance suite, so the PHP hub is checked identically on MariaDB, PostgreSQL and SQLite.
- **Regression run:** 143 TypeScript tests, 6 Rust tests plus the C and C# bindings, the PHP conformance suite on 3 databases (with 4 concurrent workers on MariaDB and PostgreSQL), all examples, the 5,000-node mesh benchmark and the bilingual docs build.

## Summary

| Area | Before | After |
|---|---|---|
| Economy integrity | **Critical**: 3 fresh accounts could mint unlimited gold | Judges need standing, distinct accounts, never the beneficiary; value floor; trusted auditors |
| Audits | Echoing the public checkpoint confirmed anything; one auditor could count twice | Auditors need standing, count once, cannot audit their own benefit; `trustedAuditorsOnly` |
| Reputation | Farmable by repeating reports | One report per account and node |
| Atomicity | Crafting needed 2 receipts (could create without paying) | `transact` receipts, all-or-nothing |
| P2P abuse | Unbounded flooding, connection exhaustion, far-future inputs | Budgets, caps, filters, input windows |
| Extensibility | Custom server logic required a fork | Hooks, custom routes, `authenticate`, extension guide |
| Docs | No extension guide or error table; security model not explained | Both added, in English and Spanish |

## Findings fixed

| # | Severity | Area | Finding | Fix | Verified by |
|---|---|---|---|---|---|
| 1 | Critical | Hub receipts | Any 3 registered accounts (alts) could co-sign a `grant` and mint unlimited currency or items. | Judges need reputation ≥ `judgeMinReputation` (default 100) or operator trust (`POST /v1/admin/trust`). They must be distinct accounts, and the beneficiary can never judge. | attacks #1, #2; conformance "security: fresh or self-interested judges" |
| 2 | Critical | Hub receipts | `value` was self-declared, so `value: 1` skipped audits for any grant. | Value floor computed from what the receipt moves (`economyValues`); `max(declared, computed)` decides the audit. | attack #3; conformance "value floor" |
| 3 | High | Audits | Any account could confirm by echoing the receipt's public checkpoint. One account could answer several times. The beneficiary could audit their own receipt. | Auditors need standing (or must be trusted with `trustedAuditorsOnly`); each account counts once; beneficiaries and members are excluded. Docs explain that the hub cannot prove an auditor replayed the checkpoint, so operator-run auditors are recommended for valuable assets. | attacks #3, #4; conformance |
| 4 | High | Reputation | Repeating `agree` reports inflated reputation (one account → 150 points). | One opinion per (account, node); a new report replaces the old one. | attack #5; conformance |
| 5 | High | Economy | Crafting (consume + grant) in two receipts could grant the output while the payment failed. | `transact` receipt kind: remove, destroy, modify, add, items and entitle in one atomic step. | attack #8; conformance "atomic transactions" |
| 6 | Medium | Economy | A grant with an explicit uid equal to a unique shop sku pre-claimed the item. | Reserved prefixes `shop:` / `order:` / `admin:`; unique shop items use `shop:<sku>`. | attack #6; conformance |
| 7 | Medium | Economy | Consuming a furnished container left its contents locked forever. | Consuming a container with contents is refused (and flagged). | attack #7; conformance |
| 8 | Medium | TS hub | Token, edge-ticket and admin-token comparisons were not constant-time. | `safeEqual` everywhere. | code review |
| 9 | Medium | TS hub | Client IP was read from `x-forwarded-for` by default, so rate limits could be bypassed by spoofing the header. | Proxy headers only with `trustProxyHeaders`; `toNodeHandler` passes the real socket address. | code review |
| 10 | Medium | TS hub | `toNodeHandler` buffered unlimited request bodies (memory DoS). | 1 MB cap with 413. | code review |
| 11 | Medium | Mesh | A neighbour could flood gossip without limit. | Per-neighbour budget (`maxPerSecond`, default 200): excess is dropped, and persistent flooders are disconnected. | test "flooding neighbour" |
| 12 | Medium | Mesh | Any hub user could make a player open unlimited WebRTC connections. | `PeerLinks` `maxPeers` (default 16) and an `accept` filter. | test "PeerLinks refuses strangers" |
| 13 | Low | Netplay | A peer could make others store inputs for arbitrary future ticks. | Inputs outside ±120 ticks are ignored. | code review; Netplay test still converges |
| 14 | Low | Store | The Stripe webhook did not cross-check the paid amount. | `amount_total` and currency must match the order, otherwise an `order_amount_mismatch` flag is raised. | code review |
| 15 | Low | TS hub scale | Trade/listing sweeps scanned the whole history; rate-limit buckets grew without bound. | Open-set indexes; bounded buckets. | tests |
| 16 | Low | PHP scale | Market listing without a kind filter could not use an index for ordering. | Index `(status, created)`. | schema v5 (automatic migration) |
| 17 | Latency | Signalling | Handshakes polled every 1 s, so connections opened in 2–3 s. | 300 ms during handshakes (idle stays at 10 s). | quick-start example |

## Modularity assessment

New mechanics are written in the game's own code, plus existing pieces (see `docs/guide/extending.md`):

| Mechanic type | How | Needs a fork? |
|---|---|---|
| Rules, spells, AI, physics | your deterministic systems + `Registry` content | no |
| Persistent progress (quests, achievements) | custom receipt kinds + `rebuild` | no |
| Anything that spends to produce (crafting, upgrades, NPC trades) | `transact` receipts | no |
| Houses, bases, vehicles, pets, cards | items + `attrs` + `contents` + `modify` | no |
| Server-side reactions | `hooks.onReceiptFinal` / `on_receipt_final` | no |
| Custom endpoints | `hub.authenticate` + fetch composition / `extra_routes` | no |
| Custom network messages, transports, stores | `PeerLinks` messages, small interfaces | no |
| New atomic hub operations (e.g. bidding auctions) | change both hubs + conformance suite | yes (contribution) |

## Open gaps (prioritised)

1. **Privacy / GDPR (high for EU games):** there are no account-deletion or data-export endpoints yet. Add `DELETE /v1/me` (anonymise) and `GET /v1/me/export` before launching in the EU.
2. **Independent security audit and real-world load test:** both still pending. Every number in the docs comes from one machine.
3. **Auditor honesty cannot be proven by the hub:** the hub cannot check that an auditor actually replayed. Use operator-run auditors (`trustedAuditorsOnly`) for anything with real-money value; a replay-proof protocol (auditors submitting the bisection transcript) is future work.
4. **Mesh gossip is not authenticated end to end:** the `origin` field of gossip can be forged by a neighbour. Sign anything that matters with `signValue` and verify it on receipt. Built-in signed gossip is future work.
5. **App Store / Google Play receipt validation:** not built in (use the signed custom webhook).
6. **TypeScript hub persistence:** in memory only. Use the PHP hub in production, or contribute a storage adapter.
7. **Ledger archiving tool:** archiving is possible but there is no endpoint or script yet.
8. **Inventory pagination:** `GET /v1/assets` returns everything; players with tens of thousands of items need `after`/`limit`.
9. **Ban propagation to edge hubs:** bans take effect when tickets expire (15 min by default; configurable).
10. **Faster signalling:** long-polling or Server-Sent Events would cut handshakes further on hosts that support them.
11. **Native engines:** the Rust core covers determinism and trust; ECS, rules, mesh and WebRTC are not native yet.

## Documentation assessment

- **Present in English and Spanish, with matching page sets:** quick start, installation (with package sizes), concepts, 12 package pages, 12 recipes, game-type guide, extension guide, security (incl. DDoS and the new judge model), scaling, hub API with an error table, and native engines.
- **Runnable examples in CI:** quick start (real HTTP + WebRTC), recipes (randomness, worlds, economy, scaling, trading, composition), duel, dungeon, whiteboard, Mesh mode and benchmarks.
- **Known limitation:** the TypeDoc API reference is generated in English only.

## Second pass (same day): logic, arithmetic and verification rules

New red-team suite: `packages/hub/test/attacks2.test.ts`. Same method as the first pass: every attack was reproduced first, then fixed, then added to the conformance suite. Every hub now runs with 4 concurrent workers on SQLite, MariaDB and PostgreSQL.

| # | Severity | Finding | Fix |
|---|---|---|---|
| 18 | High | **Front-running:** anyone who saw a receipt could submit it first with no signatures; the hub remembered it as `rejected` forever, so the legit receipt was blocked. | Rejected receipts are not remembered. In PHP a conditional update makes sure only one of many parallel submissions finalizes (checked: 10 parallel submissions credit once). |
| 19 | High | **Hostile auditors:** one eligible auditor answering wrongly made a legit receipt `disputed` forever. | Audits are votes: final when confirmations − dissents ≥ `requiredAudits`; disputed only when dissents win by one more. `POST /v1/admin/resolve` settles disputes. |
| 20 | High | **Sybil reputation:** five fresh accounts could tank any node by −100 (or farm it). | Only accounts with standing move reputation; it is conferred outward from operator-trusted nodes. |
| 21 | High | **Loot re-rolls:** box ids were chosen by the client (e.g. including the kill tick), so renaming a box re-rolled it. | One sealed roll per stable box id until `POST /v1/loot/claim`; refusing or renaming gains nothing. Docs changed to stable ids. |
| 22 | Medium | **Overflow and rounding:** 2^52 grants pushed balances past 2^53 (precision loss in JS). Entitlement days were unbounded. The fee `amount × bp` could exceed 2^53. | ≤ 10¹² per operation, balances ≤ 2^53−1 (refused as `economy_overflow`), entitlements ≤ 100 years, exact fee formula, fee clamped to 0–10000 bp. |
| 23 | Medium | **Purchase limits:** opening several checkouts before paying bypassed `limit`. | The limit is re-checked when payment arrives; extra orders become `over_limit` (admin flag, refund). |
| 24 | Medium | **Cross-hub divergence:** integers beyond 2^53 are rounded by JS but exact in PHP, so the same receipt hashed differently (and signatures from JS clients failed in PHP). | Unsafe integers are refused in receipts by both hubs. |
| 25 | Medium | **Gossip forgery and suppression:** a neighbour could forge `origin` or pre-send a message id so the real message was dropped as a duplicate. | `MeshNode` `identity` + `requireSigned`; signatures are verified **before** de-duplication. |
| 26 | Gap closed | **GDPR:** export and erasure were missing. | `GET /v1/me/export`, `DELETE /v1/me` (re-authenticated). Personal data is erased; holdings and open offers are cancelled with refunds; sessions are revoked; a pseudonymous id remains in receipts and orders. |
| 27 | Gap closed | **Huge inventories:** `GET /v1/assets` returned everything at once. | Pagination (`after`, `limit`, `next`); exports still include every page. |

### Arithmetic and rules checked as coherent

- Quorum = ⌊members/2⌋+1 distinct valid signers. Duplicate member keys or accounts cannot fill several seats.
- Value used for the audit decision = max(declared, computed); the computation is identical in both hubs (tested).
- Escrow arithmetic in trades and refunds on cancel or expiry: balances before = after (conformance).
- Market: buyer −price, seller +price−fee, fee leaves the economy, exactly one buyer (conformance with concurrent buyers).
- Entitlements extend from max(now, current expiry); permanent stays permanent.
- `transact` validates everything before writing; nothing is created unless everything is paid.

### Remaining open gaps

Items 2–7 and 9–11 of the first pass remain. Item 4 (unsigned gossip) is now solved when `requireSigned` is enabled; it stays off by default for compatibility, so turn it on in production. Items 1 and 8 are closed.

## Third pass: real-time robustness (sectors, fights, latency)

Method: `examples/bench/stress-sectors.ts` (`npm run bench:sectors`) tries to break the sector system. Every finding below was measured before the fix, fixed, then locked in with a test. Design ideas were checked against libp2p gossipsub v1.1, Unreal Iris, Netcode for Entities, SpatialOS-style authority handoff, the time dilation of large space MMOs and GGPO.

| # | Severity | Finding | Fix | Before → after |
|---|---|---|---|---|
| 28 | High | **Handoff ping-pong**: an entity strafing on a sector border changed owner almost every tick. | Sticky ownership `ownerOf(current, x, y, margin)`; `crossing()` removed. | 603 → 0 handoffs/min |
| 29 | High | **Diverging layouts**: each node computed elastic sectors from its own (slightly different) view of positions. | The region's authority publishes `toJSON()`; others `load()` it (validated, bounded). | disagree → identical |
| 30 | High | **Boss fights cut by borders**: a fight on a quadrant line was split across 4 tribunals. | `pin()` encounter areas; cut lines move around them. | 4 sectors → 1 |
| 31 | High | **Fake low ping**: the pong carried the peer's own timestamp, so any node could claim ~0 ms and win more tribunal seats. | RTT timed against the ping actually sent; `measuredRtt()` (median of others' measurements) for weights. | 23.3% → 5.5% of seats for a far node |
| 32 | Medium | **One GC pause slowed a whole fight**: time dilation followed an average. | Median of the last 5 ticks; neighbours sharing a fight follow the slowest (`capBp`). | 45% speed → 100% |
| 33 | Medium | **Siege CPU**: every client re-diffed every visible entity. | Change detection shared per tick, deltas only for what is sent, O(n) top-K. | 17.5 → 7.6 ms/tick (55 clients × 600 entities) |
| 34 | Medium | **Junk gossip had no cost**: invalid messages were dropped but their sender stayed. | Gossipsub-style strikes: rejected messages are not forwarded; 3 strikes = disconnect + 10 min ban. | — |
| 35 | Medium | **Eclipse**: strangers knocking could take every link. | `PeerLinks({ reserveOutbound })` keeps a quarter of the slots for links you open. | — |
| 36 | Medium | **`TribunalSession.isLegitimate`** accepted any candidate, not only the current members and standbys. | Fixed. | — |
| 37 | Low | **Network round trip at the kill**: loot seeds were fetched when the boss died. | `loot()` caches the sealed seed: fetch at the pull, answered from memory at the kill. | — |

### Do sectors pay off?

Yes, for the world: cost per host depends on the players in its sector, not on the total. For a single hot spot they help only down to the interaction range. Past that point the tools are budgeted replication, a lower network rate, time dilation and a stronger host for that sector.

Measured: a 600-player siege in 64×64 tiles spreads over 15 sectors. The busiest (55 players) needs ~8 ms per tick and ~1.7 MB/s of upload (JSON, 20 Hz). Details: `docs/guide/sectors.md`.

### Still open after this pass

Same as before, plus:
- The handoff message itself (state + pending inputs) is a documented recipe, not a packaged protocol.
- Replication packets are JSON in the benchmark; a binary codec would cut upload by roughly 2–3×.

## Fourth pass: everything that was still open

Each item was built, tested, documented in English and Spanish, and checked on both hubs where it applies.

| # | Was open | Now |
|---|---|---|
| 38 | Doc examples could drift from the code | `npm run docs:check` compiles 320+ TypeScript snippets against the packages and lints the PHP ones, in CI. It found 3 real bugs: the SDK did not accept `localStorage`, `load()` had no type, and the auth guide used a variable before declaring it. All fixed. |
| 39 | Replication packets were JSON | `DeltaCodec`: stateless binary, schema fields as varints and quantized numbers. 3.5× smaller than JSON and 2.7× smaller than MessagePack on siege packets. Fuzzed with 5,000 hostile inputs. |
| 40 | The sector handoff was only a recipe | `SectorHandoff`: release, adopt, acknowledge, retries, sequence numbers, `abandon` on failover. On a network that loses 30% of packets and duplicates 20% (30 seeds), two hosts never simulate the same entity and its state survives every hop. |
| 41 | Bans reached edges only when tickets expired (≤ 15 min) | Revocation feed signed with the shared secret; edges pull it every 10 s (Node and PHP). Conformance: a banned ticket fails on the edge at once. |
| 42 | Friend-request spam was only rate-limited | ≤ 100 pending sent, ≤ 500 received, ≤ 1,000 friends. Blocking looks like an unknown account to the blocked player. |
| 43 | Signalling waited for the next poll | Long-poll (Node by default, PHP opt-in). In the load test, 100 players across 4 processes connected over WebRTC in 1.7 s. |
| 44 | The Node hub lost everything on restart | `hub.snapshot()` and `createHub({ restore })`, with an atomic save in `dev-hub.ts`. Sessions, holdings and the ledger survive exactly. |
| 45 | The ledger grew forever | Archiving (PHP `bin/archive.php`, Node `hub.archive()`): compressed NDJSON plus a Merkle root. The ids stay, so nothing is credited twice. PHP and TypeScript produce the same root (checked). |
| 46 | No App Store / Google Play validation | Apple: JWS, x5c chain to the pinned Apple Root CA G3, Apple OIDs, ES256. Google: Play Developer API with a service account, plus acknowledgement. A purchase is redeemed once and only for the account it names. Apple refund notifications are handled. Writing the test chain caught a wrong OID encoding before release. |
| 47 | An audit could not prove a replay | Blind tasks (no claimed hash is sent to auditors) and commit-reveal for answers sent over gossip. |
| 48 | Native core lacked the new pieces | `DeltaCodec` and sector ownership in Rust, the C ABI and C#. The bytes are identical to TypeScript (vectors). |
| 49 | No load test with real processes | `npm run load`: separate OS processes, real HTTP and real WebRTC. 400 players connected in 6.6 s, 286,000 packets delivered (100%), 20,116 receipts in 15 s, 0 errors, all on 2 CPU cores. |
| 50 | No material for an independent audit | `docs/guide/threat-model.md`, `AUDIT-SCOPE.md` and an updated `SECURITY.md`. |

### Still open

- **Independent security audit.** The material is ready; the audit itself needs an external team.
- **Multi-machine test with real devices and networks.** The script supports it (`--offset`); it needs real machines.
- **Google refunds.** Not pulled automatically yet; poll the voided purchases API. Apple refunds arrive by notification.
- **Apple OCSP.** Not checked online.
- **Native ports of the ECS, rules and mesh runtime.** These are part of the plan in the README.

## Fifth pass: coherence between the two hubs and production readiness

New tool: `packages/hub/test/differential.test.ts`. It sends the same random operations to the Node hub and to the PHP hub and compares every answer (ids and times normalised). Values include edge cases: negative, fractional and huge amounts, reserved uids, invalid kinds, entitlements beyond the cap, and so on. It runs in CI.

| # | Found | Fix |
|---|---|---|
| 51 | Negative save version: Node answered `bad_request`, PHP `conflict` | PHP validates it first (`bad_request`) |
| 52 | Friends listed in different orders | Both sort by account id |
| 53 | A trade offering nothing for nothing was accepted | Refused in both (`bad_request`) |
| 54 | Malformed node id: Node `400`, PHP `404` | Both `404` |
| 55 | Request size measured in characters in Node, bytes in PHP; Node did not cap save size | Both measure bytes; saves ≤ 64 KiB in both |
| 56 | **SDK:** a second account on the same device inherited the previous player's offline log and cached loot seeds | Per-account offline logs and seeds; a session played before logging in goes to the first account that logs in |
| 57 | **SDK:** a second account could not log in on the same device (the device key was already registered to the first, 409) | One device key per account |
| 58 | PHP made outbound calls in two ways (cURL for Stripe, streams elsewhere), and streams are often disabled on shared hosting | One HTTP client (cURL, streams as fallback); the installer checks for it |
| 59 | Published sector layouts did not validate pinned areas | Validated |
| 60 | Docs said PHP 8.4+, the hub accepts 8.3 | Aligned; production checklist extended |
| 61 | A VRF test passed about 1 run in 16 without testing anything: its "corruption" sometimes left the proof unchanged | Flips a bit for sure; the whole suite passes 4 runs in a row |

**Result:** routes, error codes and options match between the two hubs. On PostgreSQL, 1,800 random operations got identical answers; on MariaDB and SQLite, 1,200 each. Conformance, attack suites, native vectors, doc snippets and the load test all pass.

There is no Rust hub. The Rust crate is the native core for engines and matches the TypeScript packages byte for byte (vectors).

## Sixth pass: questions from seven angles

Method: a list of 20 questions from seven angles (developer use, hostile input, concurrency, time, lifecycle, coherence, real time), in docs/guide/qa-questions.md. Each question became a probe; each bug found became a test that stays. New suites: `concurrency.test.ts` (20-way storms), `lifecycle.test.ts`, `paths.test.ts` (hostile path and query parameters), `php-canonical.test.ts` (~62,000 random values hashed by TypeScript and PHP), `scripts/check-packages.mjs` (installs the packed packages in a fresh project and builds a browser bundle). All run in CI.

| # | Found | Fix |
|---|---|---|
| 62 | The browser bundle failed: the hub client pulled in `node:crypto` through in-app purchase checks | IAP rewritten on WebCrypto; the package check builds a browser bundle in CI |
| 63 | PHP wrote some numbers differently in canonical JSON (`1.0e-7` vs `1e-7`), so signatures did not match | PHP formats numbers exactly like JavaScript; 62,000 random values compared |
| 64 | `__proto__` keys, very deep nesting (500 in Node) and keys starting with NUL were handled differently | Both hubs refuse them with `bad_request` |
| 65 | PHP under load: crossing friend requests could leave a half link; a duplicate save, a deadlock or a lost race answered 500; one race failed a whole receipt batch | Row locks in a fixed order, automatic retries of deadlocks and lost races, `conflict` (409) when retries run out |
| 66 | No way to log out of every device or change the password | `POST /v1/auth/logout-all` and `POST /v1/auth/password` in both hubs, client and SDK |
| 67 | The two hubs accepted different email addresses | One rule, identical in both |
| 68 | **Replicator:** on an unreliable channel a lost packet lost that change for good | `acks: true` mode: packets carry every unconfirmed change; tested with 40% loss, duplicates, reordering and lost acks |
| 69 | Trade lists came in different orders | Sorted by expiry, then id |
| 70 | **Mesh:** with 20% packet loss, a node with few neighbours could miss a gossip message; malformed messages from a peer were not checked | Gossip repair (`ihave`/`iwant`): every node gets every message with 30% loss; malformed messages are dropped and count as a strike |
| 71 | Path parameters: invalid UTF-8 answered 500 in both hubs; PHP turned `+` into a space; Node accepted ids PHP refused | Same patterns in both, decoded the same way, invalid encoding is `bad_request` |
| 72 | Query numbers were read differently (`limit=0`, `12abc`, `2.5`) and string lengths were only capped in PHP | One rule in both: integers only, same limits |
| 73 | **SDK:** `rebuild()` could loop forever if a hub returned a cursor that did not advance | Stops when the cursor does not move |
| 74 | A truncated certificate in an Apple receipt raised an internal error | Refused as an invalid receipt |

**Result:** the full suite (201 tests), PHP conformance, storms, lifecycle, hostile parameters and the differential test pass on SQLite, MariaDB and PostgreSQL with no errors in the hub logs. Native vectors, doc snippets, the docs build and the packed-package check pass.

## Seventh pass: limits, decoders and the last differences between hubs

New angle: limits and resources (questions 21–23). New checks: differential fuzzing of the binary codec (30,000 valid, mutated and random packets decoded by TypeScript and Rust, in `native/test.sh`), hostile packets in both languages, linear-time framing, the rollback window, rate-limit keys compared with PHP, an upgrade test for PHP installs (in CI on the three databases), and `paths.test.ts` extended to body sizes on 38 routes and to registration inputs.

| # | Found | Fix |
|---|---|---|
| 75 | **DeltaCodec:** a peer could send NaN or Infinity, which breaks every comparison in game state | Refused when decoding and encoding, in TypeScript and Rust |
| 76 | A field called `__proto__` was silently dropped in TypeScript and kept in Rust | Refused in both |
| 77 | Ticks and ids beyond 2^53 lost precision; in Rust a crafted field key could panic (abort through the C ABI), and lengths could overflow on 32-bit targets (WebAssembly) | Refused; checked arithmetic. Both decoders now refuse exactly the same packets |
| 78 | A large `f32` value was encoded as Infinity, giving a packet nobody could decode | Refused when encoding |
| 79 | **ReplicaStore:** a malformed JSON packet with a NaN tick turned off the protection against old packets for good; a `__proto__` key changed an entity's prototype | Packets are checked; a bad one throws and changes nothing |
| 80 | **Framing:** a 64 KiB frame sent one byte at a time cost ~340 ms of CPU (quadratic copying) | Linear |
| 81 | **Rollback:** a peer could make a session store inputs for any future tick (memory) | Only ticks a real peer can be at are stored; `addRemoteInput` returns `false` otherwise |
| 82 | Rate limits counted each IPv6 address: anyone could rotate addresses inside their /64. Node's bucket cleanup could scan 100,000 entries on every request and never shrink | Limited per IPv6 /64 in both hubs (same function, compared with PHP); idle buckets dropped |
| 83 | State that grew without limit: empty rooms and inboxes (Node), admin flags and offline branches (both), rate-limit rows (PHP), login-throttle keys (both) | All bounded, with the same numbers in both hubs |
| 84 | PHP: wrong current passwords locked for a fixed minute; login and the Node hub double the lock each time | Same rule everywhere |
| 85 | Body limits differed: PHP read 256 KiB but allowed 512 KiB, allowed 512 KiB on every JSON route (Node 64 KiB), and Node had no limit on webhooks | 512 KiB for the request, 64 KiB for JSON routes, 80 KiB for saves and purchases, in both |
| 86 | Passwords: a NUL character crashed PHP registration (500); long emoji passwords got different errors; Node counted UTF-16 units, PHP characters | Same rules in both (characters for the minimum, bytes for the maximum, NUL refused) |
| 87 | PHP expired at most 100 trade offers per request, so an expired offer could still be accepted | Batches, and both hubs check expiry when an offer is used |
| 88 | PHP upgrades only created missing tables | Also adds missing columns; upgrade test in CI |
| 89 | **Docs:** 13 error codes were not documented, `unavailable` was missing from `HubErrorCode`, the `ipOf` description was wrong, five PHP options were missing from its README | Documented; new table of every option in both hubs |

**Result:** the full suite (207 tests), PHP conformance, storms, lifecycle, hostile parameters and the differential test pass on SQLite, MariaDB and PostgreSQL, with no errors in the hub logs. Native tests (including the fuzzing), doc snippets, the docs build, the packed-package check and the benchmark pass (siege replication 7.8 ms per tick).

## Eighth pass: a real game, end to end

Method: `examples/raid` plays a boss fight to the end in a realistic environment (virtual time): six players from fibre to another continent with jitter, loss, duplicates and a 4.5 s outage; a host chosen by measured latency; a warm standby; three operator judges replaying every tick; loot through the hub. Scenarios in CI (`packages/mesh/test/raid.test.ts`): no incidents, slow players mixed with fast ones, a host crash with the crashed player rejoining, a cheating client, and the same raid against the PHP hub (checked on SQLite, MariaDB and PostgreSQL).

| # | Found | Fix |
|---|---|---|
| 90 | After a reconnect or a host change, a player kept seeing entities that had disappeared meanwhile: a full resend only spawns, it never removes what the client still has | `ReplicaStore.reset(fromTick)` |
| 91 | Race: state from the new session could land before the client's reset and then never be resent; in the raid, both healers ended up seeing nobody and the raid wiped | `Replicator.welcome()` / `ready()`: nothing is sent between the two, and a late `ready` of an older session is ignored |
| 92 | After a failover, judges that had received more frames than the new host diverged from it | Documented and done in the example: every follower restores its snapshot at the new host's tick |
| 93 | A client that treated only state packets as signs of life asked to reconnect forever while waiting for its full resend | Documented: any message from the host counts |
| 94 | No group loot: each game had to code personal, shared and mixed drops, and who gets what, itself | `distributeLoot` and `lootGrants`: personal, shared or both; random, contribution-weighted, round-robin, need/greed, leader or first to pick up; split pots; minimum contribution; deterministic uids so nothing is granted twice |
| 95 | Picking a host by latency had no helper (only lottery weights) | `rankHosts()`: by the median RTT the others measured |

**Latency:** press → seen equals the round trip to the host plus the wait for the next tick plus jitter, for every connection, and does not change when slow or lossy players join (table in the mesh guide). A cheating client (20 presses per tick, absurd sequence numbers, heals aimed at the boss) acts no faster than the rules allow and changes nobody else's latency.

**Result:** victory with and without the host crash, 0 divergences between host, standby and judges, 0 ghost entities, every award on the hub exactly once (Node, and PHP on three databases). Full suite: 219 tests.

## Ninth pass: thousands of players in one place, watched frame by frame

Method: `examples/worldboss` fights a world boss with 2,000 simulated players on six kinds of connection, over elastic sectors with player hosts, operator nodes for the hot zone and one boss owner. It renders frames (SVG/PNG) of the truth next to what chosen players see, and those frames were inspected by eye. A 150-player version runs in CI (`packages/mesh/test/worldboss.test.ts`).

| # | Found | Fix |
|---|---|---|
| 96 | **Replicator:** when a session started, the host could build a packet for a tick older than the client's reset. The client ignored it, and its acknowledgement of the previous tick then confirmed it. The entities in it were never resent: in the frames, players could not see their own hero and stood still all fight | `welcome()`/`ready()` record the session's first tick; nothing older is built or acknowledged |
| 97 | After a respawn far away, a player no longer listened to the sector that owned its hero and lost it | The new owner tells the player (in the example; documented) |
| 98 | Damage was deduplicated by sector id, but sector ids come back after merges, so a new host's damage could be dropped as a duplicate | Deduplicated per host incarnation; the boss's lost HP now equals the damage dealt exactly |
| 99 | The boss owner got one message per player per tick (2,000 per tick) | Sector hosts relay the boss's state and sum their players' damage: about 5 messages per tick |
| 100 | The sector around the boss holds hundreds of players: no home connection can host it | Operator nodes host the hot zone; players host the rest |
| 101 | A player that listens to several hosts got the full budget from each one, and dense crowds churned (every newcomer is a full spawn) | `Replicator.build(…, maxUpdates)`: a budget per client, split in proportion to what each host shows; nearest heroes first, with hysteresis |
| 102 | Performance: `Replicator.ack` scanned every known entity, the diff allocated sets for each entity in every packet, and `AOIGrid` built strings on every lookup | Indexed acks, a diff without allocations, numeric cell keys |
| 104 | Spawns ignored the budget: a crowd walking into view arrived all at once (624 kbit/s per player with 2,000) | Spawns share the budget, closest first: 150–185 kbit/s with 300–600 players |
| 105 | Running the same raid twice against one PHP database gave the second group nothing: the loot id (boss + kill tick) repeated, so the hub refused the items as already granted | Loot ids include the boss instance; the recipe says so |
| 103 | Dead reckoning with velocities made positions worse under a budget: a hero that stops keeps "moving" until its update gets through | Not used. `ReplicaStore.changedAt` is available for games that want it |

**Result with 2,000 players:** victory, 0 ownership errors in about 12,000 border crossings, every hit counted once, 16 of 16 chests picked up, and every award on the hub. Latency per connection is the same as with 6 players. The frames show every player's own hero where it really is, the crowd with the same shape as the truth, the chests on the ground in the same places for everyone right after the kill, and gone for everyone once picked up.

## Tenth pass: nothing leaks, nothing hangs

Angles: what one player can learn about another (every read endpoint of both hubs, logs, the replication stream, IP addresses), how long a crash freezes the game, and a sector host crash in the world boss. New tests: `privacy.test.ts` (both hubs, in CI), relay-only WebRTC, handoff failover, and crashes in `raid.test.ts` and `worldboss.test.ts`.

| # | Found | Fix |
|---|---|---|
| 106 | Any player could read anyone's balances and memberships (`GET /v1/assets?account=`), which reveals real-money spending | Others see items only by default (`publicHoldings`: `'items'`, `'all'` or `'none'`); you always see all of your own |
| 107 | Any player could read anyone's ledger: everything they earned and bought | Only your own account and keys, plus judges and auditors (tribunals rebuild state from it); `publicLedger` opts in |
| 108 | The docs said a TURN server hides players' IPs; it does not: the browser still sends its local and public addresses as candidates, and a relay candidate carries the public address as its "related address" | `privacy: 'relay'` on `RtcPeer`/`PeerLinks`: relay-only connections, only relay candidates signalled with the related address blanked, the other side's direct candidates ignored |
| 109 | PHP logged database errors verbatim, with the values they quote (emails, tokens) | Values are blanked in the log; class, file and line kept |
| 110 | A host that did not know a player's position yet sent it heroes from anywhere (up to 23 tiles away: a maphack) | The position travels with the subscription; until then only the player's own hero is sent. Tested: nothing beyond the area of interest arrives |
| 111 | A crash froze a fight for about 3 s | Heartbeat every tick, takeover after 500 ms: a freeze of about 0.5 s (1 s for a player on another continent), no confirmed action lost |
| 112 | A sector host that crashed during a handoff could leave a hero with two owners or none | `SectorHandoff.save()`/`load()`: the standby resumes the handoffs with the same sequence numbers |
| 113 | After a takeover, players dropped the crashed stream and the heroes in it vanished until the new one refilled | The standby welcomes the watchers itself; players keep showing the frozen heroes until the new stream has them, and give it budget in proportion to what the old one showed |

**Result:** 0 private fields seen by another player on Node and on PHP (SQLite, MariaDB, PostgreSQL); in the world boss, two hosts crash at half health (126 heroes) and the fight finishes with no hero lost or doubled, damage exact, every chest and award on the hub; the players of the crashed sector feel a freeze of about 0.6–0.9 s.

## Eleventh pass: a 5 € hosting, and players' addresses at no cost

Angles: what the hub costs per player (the goal is a game with thousands of players whose hub runs on a 5 € shared hosting or a Raspberry Pi), what happens to a player who stays idle, and how to protect hosts' IP addresses without paying for relays. Measured: the PHP hub with SQLite pinned to one CPU core. New tests: `presence.test.ts` (injected clock), attacker attribution in the conformance suite (both hubs), `FloodWatch`.

| # | Found | Fix |
|---|---|---|
| 114 | A player announced once and then only polled; presence lasted 60 s, so after a minute idle nobody could connect to them (`signal/send` answered `not_found`) | Polling keeps the player present (refreshed at most every 30 s), in both hubs |
| 115 | The two hubs returned the room's peers in opposite orders (Node oldest first, PHP newest first) | Both return the most recently active first: they answer a newcomer fastest |
| 116 | Idle players polled every 10 s: 6 requests per minute each, too many for a cheap hosting | 25 s by default (2.4 per minute), 5 s for greeters (`greeter: true`: sector hosts and standbys), so newcomers still connect within seconds |
| 117 | Nothing told the operator who was flooding hosts | `POST /v1/signal/attacked`: the hub keeps who signalled whom for 10 minutes (no addresses) and flags an account that signalled three hosts reported as attacked, by three accounts with standing (fresh accounts cannot frame anyone) |
| 118 | A flooded host kept hosting until it fell | `FloodWatch`: most peers losing half their packets for two seconds in a row trips it (one peer on bad wifi never does), and the host hands over to its standby |

**Result:** the PHP hub with SQLite on one core answers about 614 idle polls/s and 295 saves/s. 2,000 players in 40 sectors need about 110 requests per second, a quarter of that core, so they fit on a 5 € hosting; a Raspberry Pi should be in the same range (not measured). Docs: [Hub › On a 5 € hosting](docs/guide/hub.md), [Security › Players' IP addresses at no cost](docs/guide/security.md).

## Twelfth pass: rooms with friends, and players on both sides of a border

Angles: what belongs in the library and what the game developer should build (the library gained room invites; UI, matchmaking and game rules stay with the game), whether players close to each other always see each other when a sector border runs between them, and whether the state added in the eleventh pass can grow forever. New: a `near` metric in the world boss (every hero within 6 tiles of a sampled player, checked against what that player sees) asserted in CI, and invites in the conformance suite (both hubs).

| # | Found | Fix |
|---|---|---|
| 119 | Each host chose which heroes to send a player by a count tied to that host's share of the player's budget. A small neighbouring stream got a tiny circle, so a player saw far heroes of its own sector and missed close ones across the border: 10% of the heroes within 6 tiles were missing at 400 players, 15% across borders | The player picks one vision radius and sends it to every host it listens to (smaller in a dense crowd, counting each hero once). Missing now: 0.75% at 400 players, 1.4% at 150, from a sector that has just split, for a moment |
| 120 | Node router: a route whose parameter name had no pattern (`:from`) silently matched nothing, so `DELETE /v1/invites/…` answered `not_found` | The hub refuses to start with an unknown route parameter |
| 121 | Who-signalled-whom (attacker attribution) was only cleaned when a host reported an attack, so it grew forever on a quiet server, in both hubs | Cleaned with the other signalling state (Node every minute, PHP on 1% of signals) |

**Result:** players within 6 tiles see each other 99% of the time on either side of a border, at the same bandwidth (about 160 kbit/s at 400 players). Room invites work the same in both hubs: friends only, one per friend, 10 minutes, hidden at once by a block. New recipe: Rooms with friends.

## Thirteenth pass: frames before, during and after

Angle: watch moments as the players see them, not only as numbers. `examples/worldboss/moments.ts` runs the fight once, finds moments (two players walking towards each other over a sector border; a death and its respawn), and replays them, deterministically, with frames 1 s before, during and after. Both moments are in the docs.

| # | Found | Fix |
|---|---|---|
| 122 | Frames right after the sectors were re-cut (4 → 13) showed a player missing 37 of the heroes around it for about 1.2 s. Two causes: a retired sector handed all its heroes over before its players had subscribed to the new sectors, and a new sector's stream got the minimum budget because it was still empty | A player splits its budget by where the heroes it sees stand, not by what each stream already sent, and a retired sector keeps sending the heroes it handed over (frozen) for 1 s; the new host's copy wins as soon as it arrives. Heroes within 6 tiles missing: 1.4% → 0.02% with 150 players, 0.75% → 0.6% with 400 |
| 123 | Frames rendered with a transparent background, so the titles were unreadable outside a dark viewer | The frame has its own background |

**Checked in the frames, and correct:** both players see each other before, during and after crossing; everyone sees the same area attacks and chests; a respawned player far from everyone sees only the boss and its attacks (nothing beyond its area of interest arrives) until it walks back in. Measured too: a player's own hero is shown about 0.16 tiles from the truth on average (the host's copy, one round trip old); a real game predicts it with `Reconciler`.

## Fourteenth pass: a small party game, and "what if a player goes away?"

Angle: instead of the big fight, a tiny 4-player game built for the question (`examples/party`: move, grab your coin, over `Netplay` with latency and loss), with every screen rendered side by side before, during and after. Questions: what if a player leaves for good? What if its connection drops for a moment and comes back? What if one player tries to kick another?

| # | Found | Fix |
|---|---|---|
| 124 | A player who left (crash, closed tab) froze the match for everyone, for good: every screen waits for its inputs | `Netplay` drops a player after `dropAfter` frames without news (default 180, 3 s at 60 Hz): the others vote, agree on the tick it left at (the lowest last input any of them has, + 1), and play on with it standing still; `onDrop(player, tick)` tells the game. `RollbackSession.retire(player, tick)` does the bookkeeping |
| 125 | After a 1 s outage that lost what was in flight (a reconnect), the match froze for good: the missing inputs were never sent again, and the player was not silent, so nobody dropped it | A stalled peer asks for the missing inputs (`need`), and the owner sends them again from its last 240 inputs. Tested with 0.5–2.8 s offline: nobody dropped, every screen ends identical |
| 126 | With votes, one peer could have kicked anyone at once | A vote counts only on a screen where that player has been silent for at least half of `dropAfter` |

**Seen in the frames:** with 100 ms one way, a far player's screen shows the others a few units off for a moment (prediction), and they converge; the three that stay end with identical screens; the dropped player stands still everywhere. Also run, and fine: `duel`, `dungeon`, `quick-start`, `mesh`, `whiteboard`, `recipes`.

## Fifteenth pass: drops of every kind, with a cheating client

Angle: the three kinds of drop a game designer asks for — individual (each player rolls their own and only that player sees it), general (one roll for the monster, everyone sees it), and reserved (only the killing blow may pick it up) — tried in a small game with four clients, one of them modified to cheat (`examples/loot`), with every screen rendered.

| # | Found | Fix |
|---|---|---|
| 127 | No rule for "only the killing blow" or "only the top contributor", and no way to leave loot on the ground reserved for someone | `assign: 'last-hit'` (with `lastHit`) and `'top'`; `onGround: true` puts every item in `result.ground` with its `owner`, personal ones also `private` |
| 128 | Keeping personal drops hidden from other players was entirely up to each game | `canSee(drop, player)` says what may be sent to each client, `canPickUp` and `pickUpError` what the authority accepts, `pickedUp` turns it into an award for `lootGrants` |
| 130 | Assignment rules were a fixed list: a game could not say "the relic goes to whoever used the key" or "a badge only for players in a team" | `assign` also takes your own deterministic function (eligible players with your fields, a seeded `rng`; `undefined` leaves it free), and `personal` a function giving each player its own table or none. A rule that names a player who is not eligible is refused |
| 129 | In the example's first version, the authority answered "reserved" for someone else's private drop and "not on the ground" for a uid that did not exist. Item uids can be guessed, so a cheater learned who had got a gem | `pickUpError` answers `not_found` for both. Tested: every guess at another player's private uid gets the same answer as a uid that does not exist |

**Result:** each screen shows only its own private drops and the chest reserved for the killing blow; no private drop reached anyone but its owner; the cheater took only its own gold (chest from afar: refused; guessed uids: `not_found`; twice: `not_found`). Over 2,000 kills a 50% chance gave a personal drop to 50% of the players and a shared drop in 50% of the kills (within ±3%).

## Sixteenth pass: extending without changing the library

Angle: everything a game needs that is not in the library must fit around it, never inside it. Checked: every package declares what it imports (nothing missing, nothing unused, all free of side effects); custom receipt kinds are kept final in both hubs without touching holdings; transports, simulations and loot rules are plain interfaces and functions. Questions: what if a game needs its own server endpoint? What if a game's simulation is not deterministic after all?

| # | Found | Fix |
|---|---|---|
| 131 | The Node hub had no way to add your own endpoints (the PHP hub has `extra_routes`), so a game on Node had to wrap the hub and re-implement sign-in checks | `extraRoutes`: your handlers under `/v1`, with `ctx.account()` (401/403 as everywhere), `ctx.params`, `ctx.body()` (the hub's limits) and `ctx.fail()` |
| 132 | The PHP hub put `extra_routes` in the middle of its own routes, so a game endpoint could shadow `/ledger`, `/receipts/batch` or the edge routes | Your endpoints go after every built-in one, in both hubs; tested that one cannot replace `/me` |
| 133 | A simulation that was not deterministic (a local setting, the clock, floats) made the screens drift apart in silence | `Netplay` compares a hash of the settled state every 60 ticks (`checkEvery`) and calls `onDesync(tick, player)`; `RollbackSession.settledState(t)` gives that state. Tested: quiet when every screen agrees; each side is told when one simulation drifts |

## Seventeenth pass: an MMORPG across sector borders

Angle: a fight that straddles a border, the most common situation in a sector-based MMORPG. A player owned by one host hits a monster owned by the next host (it sees it as a ghost) while the monster walks on through a third sector. Also re-checked: market/trade/housing locks (an item in escrow, placed or furnished cannot be sold) and loot uids, both already covered by the conformance suite.

| # | Found | Fix |
|---|---|---|
| 134 | Nothing in the library carried an action to the host that owns its target. Each game had to write it, and the easy versions lose hits (a lost packet, or the monster changed hands on the way) or apply them twice (a retry that follows the monster to its new owner) | `RemoteActions` (`@mesh2play/world`): retries until answered, forwards to whoever the target was handed to, applies each action once on the owner, and the memory of applied actions travels with the entity in its handoff (`carry`/`adopt`). Tested with a monster walking through three sectors, hit every 2 ticks, 30% of packets lost and 20% duplicated: every hit lands exactly once within 3 s. Without forwarding, half the hits were lost; without the memory, 362 hits landed for 150 sent |
| 136 | `Netplay` detected a desync (pass 16) but the screens stayed apart | They fix themselves: once every player's hash for a check is in, the largest group of equal states is right (ties: the lowest player id); a screen outside it asks that group for its state and rolls forward with the inputs it already has (`RollbackSession.resync`, `history`). Tested: the drifted screen resyncs and every screen ends identical; with the resync switched off the test fails |
| 135 | In the first version of `RemoteActions`, a host could send an action claiming to come from another host | The first hop must come from its origin, and the action's uid must be the origin's own |

## Eighteenth pass: what any online game needs (matchmaking and chat)

Angle: compare the library with what large MMOs, action RPGs, isometric MMORPGs, open-world sessions, co-op RPGs and block worlds need, and with game backends (Nakama, Epic Online Services) and P2P libraries (Trystero, PeerJS). Missing for "any online game": matchmaking, chat, parties, a persistent shared world, 3D/voxel helpers, and voice. This pass adds the first two; the others follow.

| # | Found | Fix |
|---|---|---|
| 137 | No matchmaking: only rooms and invites | `POST`/`GET`/`DELETE /v1/match` in both hubs (`findMatch`, `matchStatus`, `cancelMatch`): one ticket per account, same queue and size, close in skill with a window that widens while waiting, blocks respected, tickets not polled for 30 s leave the queue |
| 138 | In the first version, the oldest ticket was the only one tried: one player nobody was close to held up everyone behind it | Every waiting ticket is tried, oldest first, and as many matches form as possible. Conformance: two players meet past a "loner" |
| 139 | In the first version of the conformance check, two players queued in the same millisecond made the test assume an order the hubs do not promise | The check asserts what is promised: a blocked pair never meets, and one of them meets the third player |
| 140 | No chat | `Chat` (`@mesh2play/mesh`): say on a channel, whisper to one player, mute; every receiver drops lines too long, floods (5, then 20 per minute), control and direction characters (no fake "SYSTEM:" lines, no reversed text), blocked senders and whatever the game's filter refuses. The sender is the connection's, never the message's |

**Result:** matchmaking passes the same conformance checks on Node and on PHP (SQLite, MariaDB, PostgreSQL); on PHP a ticket that two requests try to match at once is matched once (the second retries). New recipes: Matchmaking, Chat.

## Nineteenth pass: parties, messages, a world that stays, blocks and voice

Angle: the rest of what any online game needs (pass 18), built with the same rules: both hubs alike, conformance and concurrency tests on Node and on PHP (SQLite, MariaDB, PostgreSQL), simple pieces the game composes.

| # | Found | Fix |
|---|---|---|
| 141 | No parties | `/v1/party` in both hubs: a leader, invites (10 min, blocks respected), join, leave, kick, hand over the lead; the party has its own room and queues as one ticket (`findMatch(…, { party: true })`); any change takes its ticket out of the queue |
| 142 | No messages for players who are offline, no guild chat | `/v1/messages`: to friends or to your guild, cleaned like `Chat`, 30 a minute, 200 per box for 30 days; in the data export, erased with the account and with an empty guild |
| 143 | Nothing kept a shared world between sessions | `/v1/shared/:space/:key`: values with versions (no lost writes), `player:<id>` spaces only their owner writes, the rest only accounts with standing; listed in byte order in both hubs (keys are stored hex-encoded in PHP, so MySQL's case-insensitive collation cannot merge `A` and `a`) |
| 144 | Nothing for block worlds | `VoxelWorld` (chunks of 16³, changed chunks, compact encoding that refuses malformed chunks), `chunkKey`, `chunksAround`. `examples/voxels`: a later player loads exactly what was built; writes without the right are refused |
| 145 | No voice | `VoiceChat` (`@mesh2play/net`): WebRTC audio between players who joined each other (a call nobody joined is ignored), no crossed calls whoever joins first, mute, `privacy: 'relay'`, `proximityVolume`. Its signalling is the data connection's, now shared (`Negotiator`) and kept apart by channel |
| 146 | The client encoded `:` in path segments (`player%3A…`), and both hubs match the raw path: every shared-data call answered `not_found` | Path segments keep `:` |
| 147 | On MariaDB, 20 players joining a party with one free place: 3 got in. The transaction read the party before locking it, so it counted members from an older snapshot | The party is locked before anything is read. 20 joiners → exactly 1, on the three databases; 20 players queueing for matches of 4 → exactly 5 matches, nobody in two |

## Twentieth pass: every kind of chat, and 3D

Angle: two questions. Does a game get the chat it needs (global, guild or clan, party), whatever kind of game it is? And does the library work for any 3D game, not only block worlds?

| # | Found | Fix |
|---|---|---|
| 148 | Chat had channels between connected players and messages to friends and guilds, but no global or trade channel, and no party chat for members not connected to you | `/v1/messages` also takes `party` and `channel`: the hub offers the public channels you configure (`chatChannels` / `chat_channels`, default `['global']`), a reader asks for the ones it shows (`?channels=global,trade`), and lines from players it blocked are left out. Party messages go with the party when it ends. Same rules and checks in both hubs |
| 149 | The area of interest was 2D only: a player on the ground received the planes flying 900 m above it | `AOIGrid({ layerHeight })`: height counts in `set`, `near`, `within`, `anyNear` and `diff` (last argument); without it nothing changes. `examples/sky` shows both views |
| 150 | `InterpolationBuffer` smoothed x and y only, and turning across 0° went the long way round | `push(t, x, y, z)` and `sample()` with z; `lerpAngle` |
| 151 | Nothing said how to build a 3D game with the library | Guide [3D games](docs/guide/3d.md): what each piece does in 3D, which physics model fits (host-simulated with engine physics, or rollback with fixed-point rules), bandwidth |

## Twenty-first pass: are the hubs, the client and the library one?

Angles: every route in both hubs and in the client; the same random operations on both hubs, now with messages, parties, matchmaking and shared data; data export and erasure; what survives a restart of the Node hub; what one piece of the library does with another's messages; and the reference pages of every package.

| # | Found | Fix |
|---|---|---|
| 152 | A player's own spaces (`player:<id>`) were neither in its data export nor erased with its account, in both hubs | Exported (in order, the same in both hubs) and erased; conformance checks both |
| 153 | `PeerLinks` took a voice signal from a stranger for a knock and opened a data connection to them | It ignores signals that belong to another connection (`ch`) |
| 154 | The Node hub never cleaned expired party invites, finished matchmaking tickets or messages past 30 days unless someone touched them | Cleaned with the rest of the expiring state, every minute; the PHP hub clears expired party invites now and then |
| 155 | The client had no `adminTrust` (the docs and tests used a raw call) | `adminTrust(adminToken, key, trusted)` |
| 157 | The hub guide still said an idle player costs about 7 requests per minute (before pass 11), and nothing said what an open chat or a matchmaking search costs | 2.4 per minute; the capacity table adds the chat (+6 per minute at one read every 10 s) and the search (+20 per minute while searching) |
| 156 | The reference pages of the packages did not mention the pieces added since pass 13 | `mesh` (Chat, Netplay's drop and resync), `net` (VoiceChat, FloodWatch, Negotiator), `world` (RemoteActions, VoxelWorld, 3D layers), `client` (z, `lerpAngle`), `hub` (social and world services), `rules` (ground loot, own rules), `sync` (`retire`, `resync`…) |

**Checked and coherent:** both hubs serve exactly the same routes, and every client method calls one of them. The differential test (same random operations on Node and PHP, compared answer by answer) now covers messages with every target and odd texts, parties, matchmaking, shared data with versions, standing and limits: no difference on SQLite, MariaDB or PostgreSQL over 20 scenarios × 60 operations; changing one limit in one hub makes it fail, so it does compare. A Node hub restored from a snapshot keeps shared data and messages, and message ids keep growing.

## Twenty-second pass: trying to break it

Angle: act as an attacker against every piece added since pass 18, on the three databases, and see what gives.

| # | Found | Fix |
|---|---|---|
| 158 | Shared data: a player could write 100,000 values of 64 KB into its own spaces (6.4 GB) and fill a small host's disk | A player's own spaces hold 1,000 keys and 4 MiB in all, in both hubs (the PHP hub stores each value's size; the quota is checked with the account locked) |
| 159 | PHP: 40 messages sent at once by one account all counted the same "messages in the last minute" before any was written: 31 got through instead of 30 (PostgreSQL) | The sender is locked before counting; storm test: exactly 30 pass and 10 are refused on SQLite, MariaDB and PostgreSQL |
| 160 | `Netplay`: while a screen was resyncing, any peer could hand it a made-up state, not only the peer it had asked | Only the state asked for, from the peer asked, is taken |
| 161 | `Netplay`: a peer asking for my inputs or my state in a loop made me send up to 240 inputs, or my whole state, every time | Inputs again at most every 10 frames per peer; a state once per peer and tick |
| 162 | `VoiceChat`: a flood of "ready" messages from a joined player made us renegotiate the call every time | At most one new offer per player every 2 s |

## Twenty-third pass: a chat that does not weigh

Angle: with thousands of players, a chat window reading the hub every 10 s was the biggest cost after signalling. Does chat raise in-game latency, and how low can its load go?

| # | Found | Fix |
|---|---|---|
| 163 | Chat cannot slow the game (the game is P2P, chat is separate HTTP), but every open or forgotten chat window read the hub every 10 s: +6 requests per player per minute, more than an idle player costs | `ChatInbox` (`@mesh2play/mesh`): closed, it makes no requests; open, it polls every 3 s while people talk and backs off to 30 s when quiet. Private messages still arrive through a `mail` hint in the signalling poll (both hubs, only with `mail=1`, never on an edge), which `HubSignaler.onMail` passes on |
| 164 | First version of the hint ran two extra queries on every PHP poll, for every player | One query, and only when the client asks for it (`mailHints: true`); conformance checks it is absent otherwise |
| 165 | `ChatInbox`: a hint it could never catch up with (the newest line came from a blocked sender, which the hub leaves out) made it fetch again on every signalling poll, forever | A hint is acted on once per new value; test: 50 polls with the same hint, 1 request |
| 166 | `ChatInbox`: with the hub down, an open chat kept retrying at its current pace | Errors back off like a quiet channel (up to 30 s); test: hub down for 3 min, at most 9 requests |

## Twenty-fourth pass: odd requests and races

Angle: fuzz both hubs with odd query strings (4,368 per hub), odd bodies (805) and odd tokens (17), and print any 5xx or any answer that differs; then fire "is it free?" requests at once (one email, one guild name, one founder).

| # | Found | Fix |
|---|---|---|
| 167 | Node: **10 sign-ups at once with one email made 10 accounts** (the check ran before the slow password hash, the account was stored after it) | The email is checked again after hashing; storm test: 1 account, 9 `email_taken` |
| 168 | PHP: guilds founded at once with one name, or two by one founder, answered 500 (the database's unique index caught it, nothing turned it into an answer) | Any unique-index violation that reaches the top is a lost race: 409 `conflict`; storm tests on the three databases |
| 169 | Query strings read differently: PHP turned `after[]=1` into an array (400) and `a.b` into `a_b`, and took the last of repeated names; Node took the first and names literally | The PHP hub parses the query like `URLSearchParams`: literal names, first one wins |
| 170 | Bodies read differently: Node turned invalid UTF-8 into U+FFFD and accepted half characters (`"\ud800"`), PHP refused both; PHP refused a leading byte-order mark, Node skipped it | Both refuse invalid UTF-8 and lone surrogates, both skip a byte-order mark |
| 171 | Node accepted a session token with a trailing dot (`payload.sig.`); PHP did not | A token is exactly two parts in both |

## Twenty-fifth pass: characters, and text the same everywhere

Angle: add several characters per account (a cap of 3 by default, `maxCharacters`/`max_characters`), then attack names from every side: case, accents, alphabets, spaces, races.

| # | Found | Fix |
|---|---|---|
| 172 | **MariaDB/MySQL compared text with the server's default collation**: "José" and "Jose", or "Σσ" and "σς", were one guild name there and two everywhere else; room names, queues and channels differed only in case were the same too | Every table is `utf8mb4_bin` (byte by byte, like SQLite, PostgreSQL and Node); existing tables are converted once on upgrade (schema 16) |
| 173 | PHP accepted the guild name `"  a"` (its 3-byte minimum was checked before trimming); Node refused it | One name rule in both: 3–24 characters after trimming, counted as code points |
| 174 | Node trimmed names of any Unicode space and counted their length in UTF-16 units; PHP trims only ASCII spaces and counts code points | Node trims and counts as PHP does |
| 175 | Node lowered emails with `toLowerCase`, which turns the Kelvin sign "K" into "k"; PHP lowers only A–Z | Only A–Z are lowered in both |
| 176 | Node stored a save sent without `data` as missing; PHP as `null` | `null` in both |
| 177 | Conformance and differential tests read the global channel from id 0: once the PHP database held more than a page of old lines, they compared the wrong page | They page to the end |

## Twenty-sixth pass: when things around the hub fail

Angle: what happens on an upgrade with many workers, when the hub or a proxy in front of it fails, and when an attacker fills the hub's memory or disk slowly.

| # | Found | Fix |
|---|---|---|
| 178 | PHP: on an upgrade every worker (and every server behind a load balancer) ran the migration at the same time; on MySQL schema 16 rewrites every table | The migration takes a database lock (`GET_LOCK` on MySQL, an advisory lock on PostgreSQL): one runs it, the others wait and find nothing left to do. Upgrade notes in the docs |
| 179 | `HubClient`: twenty calls failing at once with an expired session made twenty token refreshes | One refresh shared by all; a call that sees a new token already retries with it |
| 180 | `HubClient`: a wrong password (401 `invalid_credentials`) also triggered a token refresh | Only `unauthorized` (an expired or revoked session) does |
| 181 | `HubClient`: a proxy's HTML error page (502, 504) threw a `SyntaxError` instead of a `HubError`, so games checking `instanceof HubError` broke | `HubError` `unavailable` (5xx), `unknown` (4xx) or `bad_response` (2xx that is not JSON) |
| 182 | `HubSignaler`: with the hub down, a player that had just signalled kept polling every 300 ms, and every player came back in the same second when it recovered | Failures back off 1, 2, 4… s up to the idle pace, with jitter |
| 183 | Login brake (both hubs): keys with two failures were never forgotten, so trying each random email twice grew it without end (memory in Node, a table in PHP) | Every key never locked, and locks that ended a day ago, are forgotten when it grows past 100,000; keys locked now stay |

## Twenty-seventh pass: thousands in one spot

Angle: give a hot spot that cannot be split by area as many hosts as its crowd needs (`CrowdShards`), then run 3,150 players around one boss with hosts arriving and leaving, and count every action that crosses hosts.

| # | Found | Fix |
|---|---|---|
| 184 | `RemoteActions`: the owner remembered only the last 256 actions per entity. A boss hit by thousands of players forgot them fast, so a late retry (its ack lost) was applied again: **632 hits counted twice** in the crowd run | It remembers every action a sender may still retry (twice `giveUpTicks`), however many there are; test: 3,000 hits, then a retry of the first, applied once |
| 185 | `RemoteActions` made mid-game stamped the actions sent before its first `tick()` with time 0: at its first tick they were "hundreds of ticks old" and gave up (**109 lost** in the crowd run) | Actions sent before the first tick are timed from it |
| 186 | First version of `CrowdShards` used plain rendezvous hashing over hosts: a replacement host took players from every other host | Slots: a replacement takes the leaver's slot, so only its players move |
| 187 | Docs said a pinned area past ~150 players needs a stronger host, and the comparison said one huge shard is out of reach | `CrowdShards` and the measured run (3,150 players, busiest host 411 KB/s, against 8.5 MB/s for one host), with the limit measured too (about 4,000 per spot on a home upload) |

## Twenty-eighth pass: breaking it piece by piece

Angle: two new fuzzers. `examples/fuzz/library.ts` feeds hostile values, and real messages with fields swapped for hostile ones, into everything that reads data from peers (3,000 rounds each: no crash, hang or bad value got through). `examples/fuzz/edges.ts` runs each piece with its smallest, largest and oddest settings. Then the rules were read for names every JavaScript object already has.

| # | Found | Fix |
|---|---|---|
| 188 | `RollbackSession` with an `inputDelay` **froze for good after `maxPrediction` frames**: the first delayed ticks were never confirmed (`Netplay` seeded them itself; direct users were stuck) | The session records those ticks as empty for everybody; `Netplay` no longer needs its own loop |
| 189 | `AOIGrid.within()`/`near()` walked every cell of the range: with 1-tile cells, a 10-million-tile range **froze the game**; past ±32,768 cells the keys wrapped, so an entity 65,536 cells away counted as "near" | A range with more cells than items scans the items; every hit is checked against its real cell |
| 190 | `unequipToInventory(inv, eq, 'toString')` put a JavaScript function into the bag; a stat named `constructor` became text; a skill called `valueOf` looked already learned | Own keys only (`Object.hasOwn`); `"__proto__"` is refused as an item or skill id |
| 191 | `World.restore()` wiped the world, then failed on a bad row (unknown component, id past `nextId`, bad random state), leaving it half empty | Everything is checked first; `Rng.setState` refuses non-integers and the all-zero state (which returns 0 forever) |
| 192 | `TimeDilation`: one NaN cost made the speed NaN for good; `window: 0` gave NaN | Broken costs are ignored, the window is at least 1, `budgetMs` must be positive |
| 193 | `CrowdShards.update(10⁹, …)` took seconds (it counted shards one by one) | The count is computed |
| 194 | `InterpolationBuffer` took NaN positions, and every later frame was NaN | Non-finite samples are ignored |

## Twenty-ninth pass: very few players

Angle: 1 to 6 players, all in one sector, two by two, and each in their own (`examples/few`): the mode of each sector, who validates it, whether the game runs, and what happens when judges leave.

| # | Found | Fix |
|---|---|---|
| 195 | The game ran at full speed in every case and no sector was judged by its own players. But when two of a tribunal's three judges left, the sector kept "tribunal, quorum 2" for 5 more seconds with one judge: nothing could be co-signed meanwhile | Going down is immediate when fewer hosts are left than the current quorum |
| 196 | With two players in two sectors, each was the other's only judge: two friends, or one person with two accounts, could sign value for each other, checked only by the 30% audit | `mixed` with a single host keeps results provisional (and the attempt chain) until the hub confirms them |

## Thirtieth pass: gaps a game would hit in its first week

Angle: use the SDK as a game does, day after day, and look for what is missing rather than what is broken.

| # | Found | Fix |
|---|---|---|
| 197 | Sessions lasted 7 days from login and could not be renewed: a player who played every day was logged out on day 7, in the middle of playing | `POST /v1/auth/renew` in both hubs (conformance-checked; `logout-all` still ends renewed sessions). The SDK renews at every start and once a day while open; a session unused for 7 days still expires |
| 198 | A game that started without network stayed offline for good: nothing ever retried the saved session | `game.reconnect()` (also called by `game.sync()`); tested with the network down, then back |

## Thirty-first pass: real life breaks things

Angle: what players really do: two tabs of the same game, a phone that sleeps in the middle of a match.

| # | Found | Fix |
|---|---|---|
| 199 | **An honest player with two tabs open was flagged as cheating** (`offline_branch`): each tab kept its own copy of the offline log, they overwrote each other, and the second sync looked like a replayed session | The SDK reads the log from the store before every write and sync, and only one tab records at a time (a lock in the store that lapses 15 s after the tab's last action); the other tab gets a clear error. The hub still flags a real replay (a restored backup) |
| 200 | A player whose phone slept in a match dropped everyone else on its own, then played on alone forever, never told the match went on without it | `Netplay` `onLeftBehind()`: a player that dropped all the others and then hears from one of them knows it was the one who left; it fires once and that `Netplay` stops. Frames in the netplay recipe |

## Thirty-second pass: honest players, devices, and the economy

Angle: what an honest player does that could look like cheating; device and tab limits; and the economy under random play, checked by invariants instead of examples.

| # | Found | Fix |
|---|---|---|
| 201 | **An honest player who cleared the browser's data, or played on a second device, was flagged** (`offline_branch`): every new offline log started from the same "genesis" | A new log starts from its own unique point; a restored backup still brings back its old one and is still caught |
| 202 | **A lost answer to a sync flagged the player**: they played on, synced again, and the longer log looked like a second session | The sync can prove it continues the last one (the entries since; the hub recomputes the hashes, both hubs) |
| 203 | **Clearing the browser's data six times locked the player out** (`too_many_keys` on login) | A sixth device key retires the oldest (it stays the account's: old receipts, nobody else can claim it); the SDK registers a retired key again when its device comes back |
| 204 | No limit on how many devices or tabs one account plays from at once | `maxDevices` / `max_devices` (default 3) and `maxTabsPerDevice` / `max_tabs_per_device` (default 3), checked when joining a room and kept by polls; `device_limit` / `tab_limit`; `HubSignaler` `onLimit` |
| 205 | The market showed the oldest 200 open listings and no more: past 200, **a new listing was invisible to everybody** (unless filtered by kind) | Pages in both hubs (`?after=` / `next`) |
| 206 | PHP's `$` in its patterns also accepted a trailing newline (`"room\n"`), where Node refused it | Every PHP pattern ends with `D` (strictly at the end) |
| 207 | Node kept an erased account's offline session heads (PHP deleted them) | Deleted with the account |
| 208 | `crypto.randomUUID` (used for tab ids) exists only on HTTPS pages: a game served over plain HTTP on a LAN would crash | `getRandomValues`, which works everywhere |

An invariant test (`packages/hub/test/economy-invariants.test.ts`) now runs 300 random grants, trades, listings, purchases, cancellations and shop buys among three players, then erases one in the middle of open offers. After every step: no gold made or lost (counting escrow, the market fee and the shop), every item exactly once, every lock pointing to an open trade or listing. It passes on Node and on PHP with SQLite, MariaDB and PostgreSQL, and catches a 2-gold fee error in 54 steps. Flags were reviewed one by one: none bans by itself.


## Thirty-third pass: what a game needs from the store and from genres

Angle: a developer building a racing game, a Kahoot-style quiz or an RPG with mounts and pets, and comparing Mesh2Play with Nakama, Colyseus, Photon, PlayFab, SpacetimeDB and Trystero.

| # | Found | Fix |
|---|---|---|
| 209 | The shop and the market had no categories: a store with weapons, potions and mounts showed everything in one list | Categories are the start of the kind (`weapon` matches `weapon` and `weapon.*`, never `weaponry`); `category` and `currency` on both, `minPrice` / `maxPrice` on the market, in both hubs. PHP compares with `SUBSTR`, not `LIKE`, because `_` is a wildcard there and a valid kind character |
| 210 | Nothing said how to build mounts, pets or skills, or how to extend the store | Mounts, pets and skills and "Make it yours" in Trading |
| 211 | Racing, sports and quiz games had no row saying which pieces to use | New rows in [Which pieces for which game](docs/guide/game-types.md) |
| 212 | A developer could not see at a glance why this library and not another | "In 30 seconds" and a table against the usual alternatives, with where they are ahead, in Why and the README |
| 213 | A host-authoritative shooter with more than ~8 players had no lag compensation: a hit on the shooter's screen could miss on the host | `History` in `@mesh2play/sync`: the host checks a shot against the world the shooter saw, with the rewind capped (`maxRewind`) so an old tick cannot be claimed; a clamped claim is a number for a warning, never a flag |
| 214 | MMOs with instanced rooms, shooters and crafting had no row in the guides, and the comparison left out classic client-server | Rows in [Which pieces for which game](docs/guide/game-types.md); a client-server column and "Your game, your mechanics" in Why |
| 215 | RPG rules stopped at stats, combat, skills and effects: no quests, world events, passive skills, consumables, damage types with resistances or PvP zones | `QuestBook`, `EventCalendar`, `SkillBook` `passive`, `useItem`, `damageType` + `resist`, `canHarm` (safe / pve / pvp / arena, wars, duels, flags, low-level protection), all pure and optional; recipe Quests, events, items and PvP |
| 216 | `attack` read stats with `att[name]`: a stat named like an object built-in (`constructor`) read a function | Own keys only |
| 217 | Equipment had one slot per item: no second ring, and a two-handed weapon could be worn with a shield | `slots` (other slots it may go into) and `blocks` (slots it keeps empty); `equipFromInventory(…, to)`; all or nothing when the bag is full |
| 218 | Effects had tags but no immunity, and nothing said which actions a stun or a silence stops | `apply(…, { immune })` and `prevents` / `prevents(list, 'cast')` |
| 219 | Crafting was left to the game, and a recipe whose result did not fit could eat the materials | `craft` (all or nothing, tools, level, success chance) and `craftable` |
| 220 | Staff were one shared admin token: no roles, no maintenance, no way to tell players anything, no mute, no temporary ban, no record of who did what | Roles with permissions (`staffRoles` / `staff_roles`), staff use their own session; a moderator cannot act on other staff; `/admin/status` (maintenance with a message and an allow-list, a notice for everyone, the newest client version), public `GET /v1/status`, `st` in polls and `/health`; `/admin/mute`, `/admin/kick`, `until` on bans, `/admin/log`; edge hubs follow the home hub. Both hubs, schema 18, with a conformance check on every database |
| 221 | An erased account kept its roles and could have a temporary ban end, making the erased account usable again | Erasure clears roles and ends any temporary ban for good (both hubs) |
| 222 | Nothing told a running game about a new version, and two builds with different rules could share a match | `HubSignaler` `onStatus`, `needsUpdate`, and [Running the game](docs/guide/operations.md) (version in room names) |
| 223 | The item pieces still leaned on RPGs: equipping needed a bag, a wearer had to have a level and a class, a consumable had to heal someone, and nothing checked a loadout a peer announced | `Wearer` fields optional; `equipItem` (no bag) and `checkLoadout` (slots, blocks, required slots, ownership); `useItem` without a target and from one slot; `Inventory.compact`. A kart racer (parts with stats chosen once, two item slots) is now a test and a docs example built from the same pieces |
| 224 | More RPG assumptions: skills required a class, a level and a resource, quests a level, misses always compared `acc` with `agi`; bags were always fixed and had no place for the game's own rule; nothing marked quest or unique items; the hub had no cap on items per account | `Learner`/`Caster` fields optional, `canLearn`, `canCast`, quest `canAccept` (all `'requirement'`); `AttackKind.hit`/`dodge`; `InventoryOptions` (`maxSlots` to grow, `accept` for weight or unique items), `sum`, `list`, `sort`; item `tags`; hub `maxItems` (100,000 by default, purchases and trades only; earned, granted and paid items are never refused), both hubs. A table of what each piece lets you shape opens [Adding new mechanics](docs/guide/extending.md) |
| 225 | The "auction house" only sold at fixed prices; there was one market for everyone; any currency could be earned by a receipt and moved between players, so premium currency could be minted by a cheating tribunal or traded; separate currencies could not convert; nothing helped show money | Auctions (bids held in escrow, refunds when outbid, buyout, end with the highest bid or back to the seller, no cancelling with bids, bids under the item cap), several markets with their own currencies, fee and auctions, a seller's note; currency rules `earnable` / `tradeable`; fixed-rate `exchange`; public `GET /v1/economy`; `formatMoney` / `parseMoney` (denominations or decimals). Both hubs (schema 19), conformance checks on every database, and a storm of 20 simultaneous bids |
| 226 | The new economy still fixed its own numbers (bid step, auction length, note length) and had no place for the game's own rules; chat limits were constants | Per-market `bidStepBp`, `auctionMinMs`, `auctionMaxMs`, `noteMax`; `economyPolicy` / `economy_policy`, asked before every purchase, listing, bid, trade and exchange (your code becomes the error); `chatLimits` / `chat_limits`. Both hubs, in the conformance suite on every database |
| 227 | With MariaDB, a receipt submitted by several judges at once could answer one of them with a `null` status (and log a PHP warning): after losing the race, the hub re-read the row with a plain `SELECT`, which under repeatable read does not see a row another transaction committed after this one's first read | A current read (`FOR UPDATE`) on MariaDB and PostgreSQL; the conformance suite now checks every parallel copy gets the real status |
| 228 | `npm audit`: 4 moderate advisories, all from the API-docs generator (`typedoc` → `minimatch` 10, a denial of service on crafted globs) | Not in any published package or in the hubs: only `npm run docs:api` uses it, on our own files. **Fixed after the 200th pass:** `typedoc` (still on `minimatch` 10 in its latest version) now gets `minimatch` 11 through an npm override and a 15-line adapter (`scripts/minimatch-for-typedoc`) that gives back the `matchOne()` it calls; `npm audit` reports 0 vulnerabilities, `npm ci` works from clean, and the generated API docs are byte-identical |
| 229 | Node hub: every economy request looked at every open auction, and every chat message counted the sender's messages across every box in the hub | Auctions are only looked at once the earliest one is due; send times are kept per sender |
| 230 | Stale docs: the admin rows still said "admin token" only, and the PHP README had none of the options added in passes 33–34 | Rows name the staff permission; the README lists `max_items`, `staff_roles`, `currencies`, `exchange`, `markets`, `economy_policy` and `chat_limits` |
| 231 | Deprecated: the error code `too_many_keys` was still declared and documented, though since the key-retirement fix a sixth device retires the oldest key and nothing returns it | Removed from `HubErrorCode` and the error table |
| 232 | With a bag that has its own rule (a weight limit), equipping an item whose swap the bag refused made the old item vanish | All or nothing: if anything taken off does not fit, bag and equipment stay as they were; a swap still lands in the same slot (`put(stack, at)`) |
| 233 | Fuzzing the new routes: a bid or an exchange without a numeric `amount` was 400 on Node and 404 on PHP | PHP checks the body first, like Node; 1,035 odd bodies per hub, 0 differences |
| 234 | Staff: with a custom role allowed to give roles, its holder could give themselves or others `admin`; a GM could put the server in maintenance with an allow-list that left the admins outside | Nobody hands out a role with permissions they do not have, and only full admins change other staff; full admins always get in. Both hubs, conformance check on every database |
| 235 | PHP hub: every signed-in request read the maintenance status from the database | With APCu it is read from memory, refreshed every 2 s (and at once after a change on that server) |
| 236 | `formatMoney` with a smallest unit larger than 1 hid the remainder; the SDK guide said nothing about maintenance and new versions; the economy flags list missed `economy_overflow` and `economy_not_earnable` | It refuses such a format; docs updated |
| 237 | `cargo clippy` on the native core: two warnings | Fixed without changing results (the random generator is bit-identical) |
| 238 | New angles with no bug found: 20 buyouts of one auction while the seller cancels, 20 exchanges of the same money, an auction surviving a restart, route and error-code parity between the hubs, unused or unlisted dependencies, PHP and Rust deprecations | Kept as tests |
| 239 | `knip` over the whole repository: nothing dead in the packages (the unused class members it lists are public API for games; the flagged dev dependencies are loaded dynamically by tests); `DEFAULT_STAFF_ROLES` and `HubStatus` were useful but not exported | Exported, so a game extends the default roles (`{ ...DEFAULT_STAFF_ROLES, lead: [...] }`) |
| 240 | Every SQL string the PHP hub builds checked for interpolation | Only integers, fixed column names and placeholder lists: nothing to fix |
| 241 | Trade offers and listings had no cap per account: currency-only offers lock nothing, so one account could open thousands (spam, a growing table, a slower market) | `maxOpenTrades` (50) and `maxOpenListings` (500) per account, `limit_reached`, both hubs; new indexes (schema 20) |
| 242 | A mistake in exchange rates (silver→gold 100:1 and gold→silver 1:101) would let anyone make money from nothing by going round in circles | Both hubs refuse to start with rates where any circle ends with more than it started with |
| 243 | Email probes (case, spaces, accents, trailing dot, `+tag`) | Both hubs answer the same and refuse non-ASCII look-alikes: nothing to fix |
| 244 | `hub.fetch` (Bun, Deno, workers) read a whole chunked body before refusing it as too large | It reads in pieces and stops at 512 KiB (the Node adapter already did) |
| 245 | `NaN` passed by a game bug: `ExpTable.gain` saved `NaN` experience, `QuestBook.record` left the quest stuck forever, and `History.record` with a `NaN` tick never pruned | All ignore what is not a number |
| 246 | Auctions showed who was leading to everyone, though the hub can be set to show nothing of other players | The leader's account is shown only to that bidder and the seller (others see the bid), both hubs, in the conformance suite |
| 247 | Closed trades and listings were kept for ever: a Node hub running for years kept every sale in memory and in its snapshot | Dropped 30 days after they close, both hubs |
| 248 | The offline log is rewritten whole on every `record()`; a very long session without syncing could hit the browser's storage quota | **Fixed after the 200th pass:** the log is stored in pieces of 64 entries, so a `record()` rewrites one piece however long the session (20,000 records: 0.15 ms each at the end); a store that refuses a write sets `game.storageFailed`, warns once, keeps the entries in memory and writes them again on the next `record()`; logs stored whole by older versions are still read; tests |

A conformance check ("market and shop: categories, currency and price filters") runs on Node and on PHP with SQLite, MariaDB and PostgreSQL.

## Thirty-fifth pass: part by part

Every package read again on its own, looking for inputs it does not expect.

| # | Part | Found | Fix |
|---|---|---|---|
| 249 | core · `Rng.int` | A range wider than 2^32 looped for ever; `NaN` or a fraction returned something that was not an integer | Whole numbers and at most 2^32 values, as in the native core (otherwise a `RangeError`) |
| 250 | core · `canonicalJson` | A hole or `undefined` in an array gave `[,1]` (not JSON) or threw | They become `null`, as `JSON.stringify` does |
| 251 | core · `FixedLoop` | One `NaN` elapsed time stopped the loop for good; a tick rate of 0 never ticked | `NaN` is ignored; the tick rate must be positive |
| 252 | ecs · `World.snapshot` | An entity spawned but without components vanished after a restore | Kept in the snapshot (`bare`; left out when there are none, so other snapshots hash the same) |
| 253 | world · `findPath` | Ordered by distance walked only (Dijkstra), so with the default node limit a path longer than about 35 open tiles was never found; coordinates past ±32767 shared keys | A* (walked + estimate), stale heap entries skipped; out-of-range coordinates return no path. A 300-tile path is found |
| 254 | world · `FixedPhysics` | A fast body jumped through a thin wall; two big bodies could overlap unseen; pushing bodies apart could put one inside a wall | Moves in half-tile steps; the cell grows with the largest body; a push into a wall is skipped |
| 255 | sync · `InputRelay`, `RollbackSession` | A player id like `constructor` was refused and `__proto__` changed the object's prototype | Plain maps without a prototype |
| 256 | net · `TokenBucket` | A clock set back drained the bucket (an honest client blocked); a `NaN` cost made every later check pass | Time never runs backwards for the bucket; a cost that is not a number ≥ 0 is refused |
| 257 | hub · edge hubs | Edge hubs did not answer `/status`, so players connected only to an edge never heard about maintenance or a new version | Edges answer `/status` with the home hub's (both hubs, conformance check) |
| 258 | auth · `clearCookie` | Always cleared `Path=/`; a session cookie set on another path was never cleared at logout | Takes the cookie's path |
| 259 | auth · `AuthService` | `changePassword` gave unlimited guesses at the current password to someone holding a stolen session; non-ASCII emails were accepted (the hubs refuse them) | Throttled like a login; ASCII emails only |
| 260 | trust · `AttemptChain` | An action that could not be hashed (a `NaN` damage, a function) was stored with the head left behind, so the saved offline log could never be loaded again; a `NaN` tick was accepted | Hashed before it is stored; ticks are whole numbers ≥ 0 |
| 261 | core · `Rng.int`, trust · `selectTribunal` | The #249 fix threw on a fraction, which would crash a fight using a stat like 1.5; a tribunal pool with fractional weights or a total past 2^32 would have thrown too | Fractions are rounded down (only `NaN`/`Infinity` and ranges past 2^32 throw); tribunal weights are whole, and a huge pool draws with a fraction of the total |
| 262 | hub · leaderboards | Every board kept the highest score, so lap and time-trial times (lowest wins) could not be ranked; the Node hub kept board names longer than 64 bytes that the PHP hub dropped | `lowerIsBetter` / `lower_is_better` (names or `prefix*`); 64-byte names in both; conformance check on every database |
| 263 | net · `MessageRouter` | Strikes never faded: an honest client open for hours, with an occasional burst or stale message, collected them and was disconnected | Strikes count within a minute |
| 264 | mesh · `MeshNode` | Same for neighbours: a relay that now and then passed on someone else's invalid gossip was banned in the end | Strikes fade after 10 minutes; a real flood is still banned at once |

Read and with nothing to fix: `MerkleTree`, `tallyVotes`, `InterpolationBuffer`, the mesh rate limits, the hub's shared-data quotas, `EventBus`, `isqrt`, `TileMap`, `AOIGrid`, `VoxelWorld`, `BondLedger`, `applyModifiers`, `SessionTokens`, `LoginThrottle`, `i18n`, the hubs' SQL and body limits.

## Thirty-sixth to fortieth passes: the SDK, matchmaking, the PHP transactions, the native core and the docs

| # | Part | Found | Fix |
|---|---|---|---|
| 265 | sdk · `loot()` offline | An offline chest was logged at tick `chain.length`, behind the game's own ticks after a `record()`, so opening a chest offline in the middle of a fight threw "ticks must not go back" | Logged at the last recorded tick (`AttemptChain.lastTick`) |
| 266 | sdk · stored device key | A damaged key entry in storage was sent to the hub as is | Only a well-formed key is used; anything else counts as no key |
| 267 | native · `Rng::int`, `m2p_rng_int` | `max - min` overflowed `i64` for extreme bounds: a panic in debug builds and a wrong range check in release builds | Computed in `i128`; a clear panic in Rust and an error over FFI |
| 268 | docs | The README still said "130+ tests"; the extending guide still gave auctions as an example of what the hubs lack | 350+; another example |

Read and with nothing to fix: the SDK session, key and sync logic; matchmaking, parties in queues and blocks; the PHP hub's balance, item-cap and auction checks (each write is conditional inside its transaction); the Rust delta codec and the other FFI functions.

## Forty-first to sixtieth passes: races, trust boundaries, the edges of each part

Twenty passes, one angle each: routes in both hubs, PHP transactions, limits, the test harness, shared data, sign-in, client addresses, the installer, archiving, snapshots, the network layer, timing, erasure, signalling, market arithmetic, receipts, the native core, the C# binding, the client and the API docs.

| # | Part | Found | Fix |
|---|---|---|---|
| 269 | hub-php · guilds | Joining was not in a transaction and leaving read the members before it: two last members leaving at once left an empty guild holding its name for ever, and a player joining while the last one left became a member of a deleted guild (their data export answered 404 from then on) | Both under a lock on the guild, reading inside the transaction |
| 270 | hub-php · parties | Leaving read the party without a lock (an empty party could stay behind); a kick could take a player out of the *new* party they had just joined; handing over the lead could go to a member who had just left | Locking reads only (a first fix with plain reads still failed on MariaDB, whose snapshot predates the lock: the new storm test caught it); a kick only acts on that party; the lead is checked under the lock |
| 271 | both hubs · guilds | No limit on members: `/me/export` and `GET /guilds/:id` list them all | `guildMaxMembers` / `guild_max_members` (500 by default, 0 = no limit), `limit_reached`; conformance check |
| 272 | tests · PHP conformance | `php.test.ts` never passed `money`, `leadRole` or `lowerBoards`, and the CI hub had no currencies, markets, policy, staff roles or lap boards: those checks were skipped against PHP. The economy-invariant and edge suites did not run against PHP in CI | `M2P_PHP_MONEY`, `M2P_PHP_STAFF`, `M2P_PHP_LOWER`, `M2P_PHP_GUILD_CAP`; `hub-php/tests/test-extras.php` adds the same options as the Node test hub; CI runs them all |
| 273 | both hubs · shared data | Any account with standing (reputation ≥ `judgeMinReputation`) could overwrite another player's own `player:<id>` space (their house, their base), and the quota was counted on the writer | A `player:` space is its owner's and trusted servers' only; the quota is the owner's whoever writes |
| 274 | hub (Node) · client address | Outside `toNodeHandler` (Bun, Deno, Workers) the hub believed an `x-m2p-remote-addr` header anyone can send: a new rate limit per request. Without an address every client shared one limit, silently | The address goes out of band (`withClientIp`); one warning when there is none; docs for Bun, Deno and Workers (`trustProxyHeaders`). The snippet checker now accepts runtime globals |
| 275 | both hubs · proxies | With `x-forwarded-for` trusted, the *first* address was used: the one the client writes itself | The last one, the address your proxy added |
| 276 | hub-php · installer | The form token check passed with no cookie and no field (`'' === ''`) | A 32-character token is required (tested by hand against a running installer) |
| 277 | hub-php · `bin/archive.php` | Write errors were ignored: on a full disk the file came out short and the rows were still deleted from the database | Every write and the close are checked, and the file is read back and its hashes compared before the database is touched (tested on a full 20 KB disk) |
| 278 | hub (Node) · snapshots | A player's own data shaped like the snapshot's tags (a save `{"$map": …}`) came back from a restore as a Map | Tag-like keys get one more `$` when saved and lose it when restored |
| 279 | net · `FrameReader` | After an oversized frame, a caller that caught the error and kept feeding it buffered the rest without limit | The stream stays refused and nothing more is kept |
| 280 | net · WebSocket server | A client gone while it was being authenticated still turned up as a connection (a phantom player for up to 30 s) | Dropped if it closed meanwhile |
| 281 | both hubs · sign-in | The dummy hash for unknown emails always had cost 12: on a hub set to another cost, the time told which emails had an account | The dummy has the configured cost |
| 282 | both hubs · `DELETE /me` | The password check that confirms erasing the account had no brake: a stolen session could guess the password there without limit | The same brake as a password change (`locked`); conformance check |
| 283 | hub (Node) · auctions | The next minimum bid multiplied bid × step in floating point: past 2^53 it was one too high now and then, where PHP's integers were right | The exact split already used for fees |
| 284 | trust · receipts | `quorum: 0` (or negative) accepted receipts with no valid signature | At least one valid signature, always |
| 285 | native · sectors and handles | A zero or NaN grid size panicked inside the C API (aborting the game); null handles crashed; `SectorGrid` in TypeScript gave NaN for a NaN position where Rust gave 0 | Checked sizes (-1 and an error over FFI, `RangeError` in TypeScript), null checks, NaN → 0 in both |
| 286 | C# binding | Setting `State` with fewer than 4 numbers made the native side read past the array; a disposed object passed a null handle; `DeltaCodec` leaked without a finalizer; `Int` returned a silent value for a range past 2^32 | Checked in C#, `ObjectDisposedException`, a finalizer; compiled and run against the native library |
| 287 | hub · `HubClient` | No timeout: a hub that never answered (a dead mobile network) left the call hanging for ever | `timeoutMs` (30 s; long polls get their wait on top), `HubError('timeout')` |
| 288 | API docs | 24 doc comments sat on the wrong symbol: `createHub`, `Mesh2Play`, `RtcPeer`, `HubError`, `Economy` and others had no description or example in the generated docs | Moved, and `npm run docs:check` now refuses a doc comment attached to nothing |

Read and with nothing to fix: the route lists of both hubs (99 routes, identical), staff permissions and who may act on whom, sign-up and Google sign-in, chat limits and blocks, matchmaking, signalling and the flood reports, connection tickets, exchange arithmetic (overflow refused in both hubs), Merkle proofs, the input relay, the WebTransport handshake, the PHP front controller and `.htaccess` files.

## Sixty-first to eightieth passes: payments, tokens, timing, the client and the libraries

Twenty more angles: Google sign-in, Stripe webhooks, order fulfilment, loot and offline sync, saves and characters, both rate limiters, inventory, money and crafting rules, the chat inbox and signaller, WebRTC and voice, client input, the docs in both languages, the ECS, edge revocations, the examples, pathfinding, auction timing, response headers, App Store verification and the replicator.

| # | Part | Found | Fix |
|---|---|---|---|
| 289 | both hubs · Google sign-in | PHP ignored `email_verified: "true"` (a string, which Node accepted) and stored the email without checking it; Node lowered it with JavaScript's rules instead of the one email rule of both hubs | The same rule in both: true or "true", trimmed, A–Z lowered, valid or none |
| 290 | both hubs · Stripe refunds | `charge.refunded` arrives for partial refunds too: a €1 goodwill refund marked the whole order refunded | Only a full refund (`refunded: true`) refunds the order; a partial one raises `order_partial_refund`; conformance check |
| 291 | both hubs · rate limits | A clock set back (NTP) drained the bucket and locked an honest client out for as long; in PHP without APCu, parallel requests from one address read the same bucket and got through together | Elapsed time never negative in either hub; PHP reads and writes the bucket in one locked transaction (80 parallel requests against a limit of 20: exactly 20 through) |
| 292 | rules · `formatMoney` | -0.5 printed "-0.00"; NaN printed "NaN" | No minus sign on zero; NaN and Infinity throw |
| 293 | net · WebRTC | One malformed candidate sent before the offer stopped the loop that applies them, and the answer was never sent: the connection never opened. Candidates before the offer were kept without limit | Each candidate on its own; at most 64 kept |
| 294 | client · `VirtualJoystick` | Switching app or tab mid-drag may never deliver `pointerup`: the character kept walking | Released on `blur`, as the keyboard already was |
| 295 | docs · README | A stray code fence turned everything after "Quick start" into code on GitHub; the Spanish README lacked the example and the layout | Fixed; both READMEs have the same sections |
| 296 | both hubs · edge revocations | Each pull asked for revocations since the last *attempt*: after an outage of the home hub longer than a minute, the bans made during it never reached the edge (their tickets kept working until they expired) | From the last answer that arrived, by the home hub's own clock; test with a five-minute outage |
| 297 | rules · crafting | A NaN or negative amount in a recipe was silently dropped: `needs: { iron: NaN }` crafted for free | Every amount is checked: `invalid` |
| 298 | both hubs · auctions | A bid could land after the end of an auction that was not settled yet (PHP: the sweep and the bid are separate queries) | Refused past `ends` (`expired`); PHP's compare-and-swap includes `ends > now` |
| 299 | both hubs · headers | Node did not send `X-Content-Type-Options: nosniff` (PHP did); PHP announced its version in `X-Powered-By` | The same headers in both; `X-Powered-By` removed |
| 300 | hub (Node) · Stripe webhook | An empty webhook secret or a body that is not JSON answered 500 | 401 and 400 |

Read and with nothing to fix: order fulfilment (one grant per order under concurrent webhooks), loot seeds and claims, offline-session branches, saves and character names, inventories and stacking, the chat inbox cursors, `HubSignaler` back-off and stop, voice proximity, interpolation, ECS snapshots, pathfinding limits, dev-hub snapshot permissions, App Store certificate checks, replica packets (`__proto__` refused), EN/ES documentation (same headings and tables in every page), relative links in the root documents.

## Eighty-first to hundredth passes: the economy's corners, moderation signals, the trust library

Twenty angles: the API table against the 99 routes, error codes, trades and blocks, multi-step economy receipts, the shop, containers, reports, offline-session flags, ledger and holdings visibility, friends, rollback inputs, drand, bonds, tribunal sortition, i18n, the AOI grid, database migrations, every kind of admin flag, snapshot restore and peer-to-peer netplay.

| # | Part | Found | Fix |
|---|---|---|---|
| 301 | hub · error codes | `economy_overflow` was typed as an HTTP error but is only an admin flag; `internal`, `not_installed`, `php_8.3_required` and the client's `timeout` were answered but not in the type or the docs | Type and both error tables complete; `npm run docs:check` now fails if a hub answers a code that is not typed and documented in both languages |
| 302 | both hubs · trades | A player you blocked could still send you trade offers (asking you for 1 gold cost them nothing: up to 50 open at once) | Blocked either way looks like an unknown account (`not_found`); conformance check |
| 303 | hub (Node) · economy receipts | A `transact` or `consume` receipt listing one item twice threw halfway through: the currencies were taken and the first item destroyed, the rest never applied (PHP was right) | A uid listed twice counts once; conformance check (all or nothing) |
| 304 | both hubs · reports | Every `dissent` report raised an admin flag, from accounts without standing and on every repeat: a few fresh accounts could fill the flag list and push out the real flags | A flag only for a dissent that counts (standing) and is new; conformance check |
| 305 | both hubs · offline sync | Resending the same diverging session raised an `offline_branch` flag every time (the same flag-flooding) | Once per new branch; conformance check |
| 306 | trust · `BondLedger` | Deposits past 2^53 − 1 in total were rounded silently | `RangeError` |
| 307 | trust · `selectTribunal` | A node listed twice, or two keys of one account, could take two seats: the hub refuses such a tribunal (one account per seat), so it never reached quorum | One seat per node and per account |
| 308 | client · i18n | `<html lang>` was set only after a language change, not at start | Set at start |
| 309 | mesh · `Netplay` | Inputs from other players went into the game's `step` unchecked: a buggy or hostile peer could feed it anything | `isInput` option: an input that fails is ignored, as if it had not arrived; documented |

Read and with nothing to fix: the API table (every route documented), the shop and unique items, container depth and locks, ledger and holdings visibility, friend limits, rollback and replica input bounds, drand verification, the AOI grid (NaN and wide radii), the remaining admin-flag kinds (only judges, webhooks or staff raise them). The migration test now also drops and re-adds columns, on SQLite, PostgreSQL and MariaDB.

## Hundred-and-first to hundred-and-twentieth passes: other methods

Reading code finds less and less, so these twenty passes used other tools: the Node-vs-PHP differential with 150 seeds (12 before) on the three databases, the concurrency storms five times on each database and the whole suite three times (looking for flaky races), a coverage map and a review of every block no test reached, stricter TypeScript (`noUncheckedIndexedAccess`, unused code), type-aware lint (floating promises, misused promises), the benchmark, the multi-process load test against Node and PHP + MariaDB, the library fuzzer with 50,000 rounds per entry point, `npm audit` and Clippy's pedantic lints on the native core.

| # | Part | Found | Fix |
|---|---|---|---|
| 310 | tests · differential | Past about 12 seeds it reported false differences on a long-lived PHP database: a unique plot bought in an earlier run, and listings from earlier runs filling the first page of the market | Both hubs start from the same shop, and the market is read page by page: 150 seeds × 40 operations agree on SQLite, PostgreSQL and MariaDB |
| 311 | core · integer math | `applyBp` and `lerpBp` multiplied in floating point (off by one past 2^53, as #283); `ipow` with a negative exponent returned 1; `isqrt(NaN)` returned NaN | Exact split past 2^53, also for negative values; `RangeError` for what has no whole answer |
| 312 | mesh · `PeerLinks` | A link that never opened (a knock with no handshake after it) kept its slot for good: a dozen of them and nobody else could connect | `openTimeoutMs` (20 s): the slot is freed; documented under eclipse attacks |
| 313 | TypeScript | With `noUncheckedIndexedAccess` and the unused-code checks, the sources were already clean except an unused field (`RtcPeer` kept its whole options object) | The flags are on for good, so new code is held to them |
| 314 | load test | From one machine it silently failed (100 players share one address, the hub refused most sign-ups) and printed 0 players with no reason | It says why and how to run it (`RATE=1000000 BCRYPT_COST=8`); the docs say so too, and that sign-ins cost one bcrypt each on the Node hub's single thread |
| 315 | hub (Node) · Google sign-in | The route had no test at all, and could not have one (the verifier always fetched Google's keys) | `verifyGoogle` option; a test for new and returning users, no merge with an email account, the email rule, bans and maintenance |
| 316 | rules · events | A NaN start or end made an event that silently never happened | Refused when defined |
| 317 | world · `TileMap` | A position inside a tile (2.5, 3.7) read `data[2.5]`: the middle of a floor counted as a wall | The tile the position is in |

Run and with nothing to fix: the storms (75 runs), the whole suite (3 × 381 tests), type-aware lint, the library fuzzer (50,000 rounds, 0 problems), the load test (Node: 100/100 players, 115,400/115,400 packets, 0 errors; PHP + MariaDB: 100/100, 100,000/100,000, 0 errors), the benchmark, `npm audit` (0 vulnerabilities in what ships; the dev-only advisory is #228), Clippy's casts in the delta codec (all bounded and fuzzed against TypeScript). Coverage also showed that erasing a seller or a bidder in an auction was untested in both hubs: now a conformance check (it was right).

## Hundred-and-twenty-first to hundred-and-fortieth passes: crashes, leaks, mutations

More methods: every PHP suite run again with all warnings and deprecations on (`error_reporting=-1`) and the logs read; unhandled promise rejections looked for in every test run; a soak test of the Node hub (12 rounds of 2,000 mixed requests, an hour of clock between rounds); every regular expression checked for catastrophic backtracking; mutation testing by hand (14 safety checks removed one at a time in Node, 8 in PHP, to see whether a test notices); raw, malformed HTTP sent straight to the Node server; and every fire-and-forget promise in the libraries.

| # | Part | Found | Fix |
|---|---|---|---|
| 318 | hub-php · Stripe webhook | A signed body that is not JSON answered `received` (Node: 400 since #300) | 400 in both |
| 319 | both hubs · names | Latin, Greek and Cyrillic could be mixed in one character or guild name: "Аdmin" with a Cyrillic А passed for "Admin" (or a GM's name) | Not mixed in one name (with CJK, Arabic… they still combine); conformance check; documented |
| 320 | tests · auctions | Mutation testing: removing the "enough money to bid" check in Node broke no test (PHP holds a second check in the transaction) | A conformance check now bids with too little money in both hubs |
| 321 | hub (Node) · `toNodeHandler` | **One request stopped the whole Node hub**: a Host header with a space, a `TRACE` request, or a body cut off half-way threw outside any handler, and an unhandled rejection ends the process | Nothing a client sends can throw out of it: 400 for what cannot be parsed, the path read without the Host header; a test sends each one over a raw socket |
| 322 | examples · `mini-server.ts` | The same in the example people copy: a body that is not JSON stopped the server | Caught; the body read too |
| 323 | net · WebSocket and WebTransport clients | `close()` during the wait before a reconnect: it reconnected anyway (and WebTransport could come back to life if closed while connecting) | Checked when the timer fires and after the handshake |
| 324 | docs · hub options | `verifyGoogle`, `hooks`, `now` and `fetch` were missing from the options table | Documented in both languages; `npm run docs:check` now fails if any `createHub` option is missing |
| 325 | examples, docs · Node server timeouts | Node waits 5 minutes for a request by default: a client sending one byte at a time held up to 512 KiB per connection all that time | The dev and edge servers give a request 30 s (headers 10 s); documented |
| 326 | sdk · Web Storage | A `localStorage` that throws (full, disabled, some private windows) made the login fail although the hub had accepted it | Reads and writes that throw are skipped: the game goes on and forgets on reload |
| 327 | sdk · `AssetLoader` | A cache that throws when saving (full) counted as a failed download: the next mirror was tried, and the file failed on all of them | Cache errors never fail a load |
| 328 | net, mesh, hub · fire-and-forget promises | `Negotiator.offer()` on a connection closed meanwhile, a failing status handler in `HubSignaler`, and a body reader's `cancel()` could each be an unhandled rejection (in Node: the process stops) | Each one caught |

Run and with nothing to fix: the PHP logs at `error_reporting=-1` after every suite and fuzzer on the three databases (0 warnings, notices or deprecations); the test runs (no unhandled rejection); the soak test (heap flat at 21 MB over 24,000 requests and 12 hours of clock; kept as `examples/bench/soak.ts`); the regular expressions (the email rule answers in under 0.2 ms on hostile input); 21 of the 22 mutations were caught by a test, and the last one by PHP's second check; the router and message validation.

## Hundred-and-forty-first to hundred-and-sixtieth passes: the real joints

The last round showed that the worst bug sat where no test reached: the real server. This round tests the real joints: the whole conformance suite through a real Node HTTP server and a real edge hub over sockets; malformed HTTP sent raw to both hubs; the `ws` library with oversized messages; **two real Chrome pages** (headless Chrome, found on this machine) that sign up with the SDK, meet through the hub and talk over WebRTC, against the Node hub and the PHP hub, on a secure and on a plain-HTTP origin, and in a voice call with fake microphones; page reloads (session, device key, loot seed and save survive); and the PHP hub deployed **under Apache 2.4 with mod_php and the shipped `.htaccess`**, as on shared hosting, with the conformance and hostile-input suites run through it.

| # | Part | Found | Fix |
|---|---|---|---|
| 329 | both hubs · HEAD | `HEAD /v1/health` answered 404: load balancers and uptime monitors would mark the hub down | HEAD is answered as GET; conformance check |
| 330 | net · `WsServerTransport` | The `ws` library buffers a whole message before we see its size, up to its own `maxPayload`: 100 MiB by default. A server made without `maxPayload` let any client make it hold 100 MiB per message | Our limit is set on the `ws` server (it reads it per connection); a real-`ws` test sends 1 MiB and is closed with 1009 |
| 331 | hub · `HubClient` behind Apache | Apache answers an encoded slash or broken percent-encoding with its own HTML 404/400 before PHP runs; `HubClient` called that `unknown` | A non-JSON 4xx is read by its status (`not_found`, `bad_request`, `too_large`, …); the hostile-path suite allows the web server's own refusals; documented |
| 332 | hub-php · beacon file | The beacon's hash chain (every future beacon value) was written world-readable, and the installer put `data_dir` next to `config.php` instead of in the never-served `data/` | Written owner-only (0600) and renamed into place, older files tightened; the installer picks `data/` |
| 333 | hub-php · SQLite file | PDO creates the database with the process umask (often world-readable): other accounts on a shared host could read the password hashes | Made owner-only by `migrate()` (schema 21, so existing installs get it on upgrade) |
| 334 | docs · voice | Nothing said that browsers give the microphone only to HTTPS pages | Said, with what was tested (everything else works on plain HTTP) |

Run and with nothing to fix: the conformance suite through real sockets (with an edge hub pulling bans over HTTP); 413 for bodies past 512 KiB with and without a length, chunked or not, on both hubs; preflight requests; `Expect: 100-continue`; the demo page in Chrome (no console error); two Chrome pages connected and exchanging messages through the Node hub, through the PHP hub + PostgreSQL, and from a plain-HTTP origin (no `crypto.subtle` there); a voice call between two Chrome pages; three reloads keeping the same account, one device key, the same sealed loot seed and the save; under Apache, `config.php`, `data/`, `src/`, `.htaccess` and encoded variants answer 403, the files the hub writes are not served, the conformance suite, the hostile-input suites and the storms pass, and no PHP warning is logged. New: `npm run e2e:browser` (in CI) and `examples/browser/e2e/`.

## Hundred-and-sixty-first to hundred-and-eightieth passes: before a real game

The last round before a real game: what players and installers meet that no unit test does. A connection through a **TURN relay only** (coturn, `privacy: 'relay'`, checked in Chrome's own statistics); **the hub going down mid-game** and coming back; touch controls under mobile emulation; the whole suite on **Node 20** (the oldest version we support, in CI); the PHP hub under **Apache with MariaDB**; a leaderboard with 50,000 players; and the packages **as npm would ship them**, installed into an empty project and type-checked as a browser game and as a server would.

| # | Part | Found | Fix |
|---|---|---|---|
| 335 | net · `WebSocketClient` on Node 20 | Node 20 has no global `WebSocket`: the client threw a bare `ReferenceError`, and the tests that use it would have failed CI's Node 20 job | A clear error that says to pass `WebSocketImpl` (`ws`); the tests pass one; documented in both languages |
| 336 | hub (Node) · leaderboards | Each read sorted the whole board: 16 ms of the only thread for a board of 50,000 players, so a few reads a second slowed every request | The best 100 are kept until the board's next score, found in one pass without a full sort: 0.9 ms; a test checks order, ties, lowest-wins boards and refresh after a new score |
| 337 | net · published types | The types named `node:http` and `Buffer`: a browser game importing `net`, `mesh` or `sdk` did not type-check without `@types/node` | The `ws` server side is typed by shape (`UpgradeRequest`, `Uint8Array`); checked by installing the packed packages into an empty project. That a server project needs the `DOM` lib for the WebRTC types is documented |
| 338 | packages · npm tarballs | The packages shipped without the MIT `LICENSE` file (the licence asks for it to go with every copy) and without `engines` | Each tarball now carries `LICENSE` (copied on pack) and `engines: node >=20` |
| 339 | tests · concurrency | The App Store storm failed against a hub with no App Store configured (as most real installs) | It is skipped when the hub does not offer that provider |

Run and with nothing to fix: two Chrome pages connected through TURN only (both ends `relay`); the hub stopped for 8 seconds mid-game, the players kept exchanging messages, and once it was back a newcomer reached both; the touch joystick under mobile emulation; the whole suite, the examples and the build on Node 20; the conformance suite, the hostile-input suites and the storms under Apache + MariaDB with no PHP warning; the PHP leaderboard (one indexed query); the 12 packed packages installed into an empty project (they import and run). New: `npm run e2e:browser` also runs the hub outage, and a TURN relay when `TURN` is set.

## Hundred-and-eighty-first to two-hundredth passes: other hosts, other versions, other games

Where a real install differs from ours: **PHP 8.4 and 8.5** (run through PHP compiled to WebAssembly, with the pure-PHP `sodium_compat` in place of the sodium extension, and the whole conformance suite with every gated check through it), **Node 24**, a host with `open_basedir`, disabled functions and a 32 MB memory limit, **the web installer** under Apache on a fresh copy, the SQLite files' permissions, **two games sharing one origin** (as on itch.io), and what account erasure leaves in public places.

| # | Part | Found | Fix |
|---|---|---|---|
| 340 | both hubs · account erasure | An erased account's scores stayed on the public leaderboards, while the docs said its id was kept only in receipts and orders | Scores under the account id or any of its keys are deleted with it; conformance check; docs in both languages |
| 341 | hub-php · PHP 8.5 | `curl_close()` is deprecated in PHP 8.5: a deprecation logged on every outbound request (Stripe, App Store, Google Play, Google login, edges). CI tested 8.3 and 8.4 only, and never looked at the PHP log | Removed (it does nothing since 8.0); `$http_response_header` read through its 8.4 replacement when there is one; CI runs 8.5 too and **fails if the PHP log has any warning, notice or deprecation** |
| 342 | hub-php · web installer | It accepted any SQLite path: a `.php` file, or one inside `public/`, would be served (a `.db` there downloaded with every password hash; a `.php` one run). Whoever reached a freshly uploaded hub's installer first could then put PHP code into it through a display name and run it on the hosting account | Only a `.db`/`.sqlite` file in an existing folder outside `public/`; the docs say to install right after uploading, and what to do if someone else did |
| 343 | hub-php · SQLite `-wal`/`-shm` | The connection that runs `migrate()` opens them before the file is made owner-only: they kept the umask (world-readable, with recent writes in them) while connections stayed open | Made owner-only too (schema 22, so existing installs get it) |
| 344 | sdk · several games on one origin | Every game used the `m2p` prefix by default: two games on one origin (itch.io serves every HTML game from one) logged each other out, and one could send the other's offline log to its own hub, where an honest player's run would fail verification | The first game keeps `m2p`; a game with another hub there gets `m2p@<hub host>` and says so in the console; `namespace` still chooses; test and docs |
| 345 | tests · browser e2e, hub outage | Failed now and then: the poll in flight when the hub stops is reset (not refused) and was counted as a page error | Both are expected during the outage; three runs in a row pass |

Run and with nothing to fix: the conformance suite with every gated check on PHP 8.4 and 8.5 (Stripe, App Store and Google Play through the mocks) and 80 of the 82 suite tests (the two others are concurrency storms that time out because that test server runs one request at a time); the migration test on 8.4 and 8.5; the whole TypeScript suite and the examples on Node 24 with no deprecation warning (Node 24 added to CI); the PHP hub under `open_basedir`, with `exec`, `putenv`, `set_time_limit` and `ignore_user_abort` disabled, and with `memory_limit=32M` (conformance, hostile inputs, the body fuzzer); the web installer under Apache (requirement checks, CSRF, `config.php` and `data/hub.db` owner-only and answered 403); scores beyond ±(2^53−1) are refused by both hubs alike.

## Two-hundred-and-first to two-hundred-and-twentieth passes: the temporary fixes, the front servers, the small machines

The two dependency overrides, now written down with when they can go; the PHP hub behind **nginx + PHP-FPM** (as on a VPS or a Raspberry Pi); what a 32-bit PHP would do; `toNodeHandler` as a general adapter; and the packed packages type-checked as a browser game **without `@types/node`**, which `npm run check:packages` did not do.

| # | Part | Found | Fix |
|---|---|---|---|
| 346 | hub · published types | `@mesh2play/hub`'s types imported `node:http` (for `toNodeHandler`): a browser game importing `HubClient`, or the SDK, did not type-check without `@types/node`. `check:packages` installed `@types/node`, so it never saw it | `toNodeHandler` is typed by shape (`NodeRequestLike`, `NodeResponseLike`; Node's own objects still fit); `check:packages` now also type-checks the browser app with the DOM lib only |
| 347 | hub · `toNodeHandler` | Two `Set-Cookie` headers from a handler (a game's own route with a session and a CSRF cookie) were joined into one broken header | Each one sent on its own; a test over a real socket |
| 348 | hub-php · 32-bit PHP | Nothing refused a 32-bit PHP (Raspberry Pi OS 32-bit, some old hosts): times in milliseconds and balances up to 2^53 overflow into floats there, so sessions, money and limits would go wrong without an error | The hub answers 500 `php_64bit_required` and the installer lists the requirement; documented in both languages |
| 349 | tests, docs · nginx | The header fuzzer counted nginx's own 400 page for a header over 8 KiB as a difference between the hubs | Read as the front server's refusal (as Apache's in the path suite); a tested nginx + PHP-FPM server block is in the hub guide |
| 350 | build · dependency overrides | The `vitepress` → `vite` 6 override had no recorded reason (vite 5's `esbuild` lets any website read the dev server, GHSA-67mh-4wv8-2f99), and nothing would say when either override could go | `scripts/check-overrides.mjs` (in `npm run docs:check`) lists each override with its reason and fails, with the removal steps, as soon as one is no longer needed or a new one has no entry; the `typedoc` adapter has a README in both languages and a header saying how to remove it; CONTRIBUTING and the contributing guide explain it |

Run and with nothing to fix: the whole conformance suite with every gated check, the 82 suite tests, the four fuzzers and the storms through nginx + PHP-FPM, with no PHP warning; the PHP hub under Apache again after the changes; a Node hub with 20,000 accounts and saves (a 12.6 MB snapshot in 163 ms, restored in 0.8 s, 190 MB of heap); no local-time arithmetic in either hub (all UTC); `npm audit`: 0. Not possible here: an ARM64 build of the native core (the Rust target cannot be downloaded in this environment); the JavaScript and PHP code has nothing architecture-specific.

## Two-hundred-and-twenty-first to two-hundred-and-fortieth passes: players' names, other runtimes, clocks

Names typed in the world's scripts, compared across both hubs; the Node hub under **Bun**, **Deno** and **workerd** (Cloudflare Workers, run locally with Miniflare); and **clocks that are wrong**: an edge hub 10 minutes ahead or behind the home hub (the PHP edge under `faketime`), a clock set back, and a player who moves the device's clock.

| # | Part | Found | Fix |
|---|---|---|---|
| 351 | both hubs · names | A name could hold only letters, digits, spaces, `_` and `-`, without combining marks: **Hindi, Bengali, Tamil and Arabic names were refused** (निखिल, ঋত্বিক, தமிழ், محمّد), and so was "José" typed with a separate accent | Up to 3 marks per letter (more is "Zalgo" text drawn over the screen), none after a Latin, Greek or Cyrillic letter (a look-alike second "José"); `HubClient` sends names in NFC; conformance check, same rule in PHP |
| 352 | docs · names | The characters recipe said names were unique "ignoring A–Z case": both hubs ignore case in every alphabet ("élène" after "ÉLÈNE"), as compared here between them on nine tricky pairs | Said as it is, in both languages |
| 353 | docs · Cloudflare Workers | The docs said `export default { fetch: hub.fetch }`. Cloudflare runs a Worker in many isolates and stops them when it likes: each would have its own accounts and rooms, and forget them | `examples/server/cloudflare-worker.ts`: the hub in one Durable Object that saves a snapshot to its storage (in pieces, in one transaction) 5 s after a change; tested in workerd: the conformance suite passes and an account made before a restart logs in after it; the docs say why |
| 354 | both hubs · edge clock | An edge whose clock was more than 60 s off the home hub's (a small machine without NTP) had every revocation request refused: it silently stopped hearing of bans and erasures | The edge signs with the home hub's time, learnt from `/v1/health` after a refusal, and logs how far off it is; the home hub keeps revocations 5 minutes past the ticket lifetime; tested 10 minutes ahead and behind on both hubs |
| 355 | both hubs · clock set back | An edge whose clock went back waited for it to catch up before polling again; the PHP edge kept a maintenance status it had copied, and missed bans, for as long as the clock had moved | A negative interval counts as "due"; tests |
| 356 | sdk · player's clock | The one-tab lock on the offline log is written until now + 15 s: after the player set the device's clock back an hour, the game said for an hour that another tab was playing | A lock ending more than 15 s ahead is stale; test |

Run and with nothing to fix: the Node hub under Bun 1.4 and Deno 2.9 (the conformance suite, the hostile-input suites, the storms and the three fuzzers) and in workerd; case folding of names compared between the hubs (Greek final sigma, Cherokee, dz digraphs, dotted İ); `npm audit`: 0. Not possible here: Firefox and Safari (no build can be downloaded in this environment), so the browser tests run in Chrome only.

## Two-hundred-and-forty-first to two-hundred-and-sixtieth passes: the last angles

The angles left open: text written right to left and the invisible characters other scripts need; accessibility; **bad networks** (50% and 80% loss, a second without any packet every five seconds, half-second latency spikes) under the rollback netcode; and **many players at once**: 200 players with real WebRTC and real HTTP against the PHP hub on MariaDB and on PostgreSQL, all from one address as a school or a mobile carrier would be.

| # | Part | Found | Fix |
|---|---|---|---|
| 357 | both hubs · chat | The text cleaner replaced the zero-width joiner and non-joiner and the left/right marks with spaces: **Persian words, Indic conjuncts and emoji families (👨‍👩‍👧) came out broken**; a byte-order mark got through | Those four kept (they cannot reorder text the way the overrides can, which are still removed), U+FEFF removed; conformance check |
| 358 | client · right-to-left languages | `createI18n` set `<html lang>` but not `<html dir>`: Arabic, Hebrew, Persian and Urdu pages stayed left to right | `dir` follows the language; test |
| 359 | client · screen readers | `translateDom` translated text and placeholders but not `aria-label`, `title` or `alt`, so an icon button was read in the original language; the joystick drawing was announced | `data-i18n-aria-label`, `-title`, `-alt`; the joystick is `aria-hidden`; tests and docs |
| 360 | sync · rollback netcode | **While a screen waited for a slow peer (a stall), it replaced the input it had already sent for that tick**: it then simulated the new one while the peer kept the first, and the screens drifted apart under jitter. The desync check hid it by fixing them every second | The first input for a tick stands; a new test plays 900 ticks under 50% and 80% loss, a train tunnel and latency spikes and expects **no desync at all** (it fails without the fix) |
| 361 | both hubs · rate limit | 120 requests a minute **per address** for everything: players behind one address (a home, a school, a mobile carrier's shared address) shared one limit and were refused | Signed in, the limit is per account (the token's signature is checked first), with a ceiling of 64 times it per address; anonymous requests (sign-up, login, health) and forged tokens stay per address; same in both hubs, checked on SQLite, MariaDB and PostgreSQL |
| 362 | hub-php · PostgreSQL under load | **With 200 players the PostgreSQL hub stopped answering** (even `/health`; 0 of 200 connected): every request locked the same rate-limit row across several round trips and waited for a disk flush, and every signal and announce deleted expired rows by scanning the whole table | One conditional UPDATE per bucket (atomic, locked for one statement); state that is worthless after a crash (rate, presence, seats, signals) commits without waiting for the disk on PostgreSQL (`SET LOCAL synchronous_commit`), money never; cleanups now and then, with indexes (schema 23), and reads skip expired rows. **200 of 200 players connected, 100% of packets delivered, 0 errors** |
| 363 | hub-php · long-poll | With `signal_wait_max` on, waiting polls could take every PHP worker | At most `signal_wait_slots` wait at once (default 2, set it a few below your workers); the others answer at once and the client polls at its normal pace |

Run and with nothing to fix: names in Arabic and Hebrew (right to left) and the bidirectional overrides in chat (still removed); the rollback netcode under 50% and 80% loss, a train tunnel and latency spikes after the fix; 200 players on the PHP hub with MariaDB (connected in 8 s, 100% delivered, 0 errors) and with PostgreSQL after the fix; the Node hub again under Bun, Deno and workerd. Not possible here: Firefox and Safari, an ARM build of the native core, real mobile networks.

## Where this review ends

Two hundred and sixty passes, 363 findings, 360 fixed in code (with the last pass below: 261, 365 and 362) and 3 reviewed with nothing to fix; none known open. The last rounds found their bugs where the code meets the world: other PHP and Node versions, other web servers, other runtimes, other scripts, clocks that are wrong, bad networks, many players on one address. That is also where what is left lies, and a review here cannot reach it: a real deployment on real hosting with real players on real devices and networks (Firefox, Safari, phones), and an **independent security audit before real money is involved**.

## The last pass: everything once more

What was still within reach: every source for leftovers (`TODO`, `any`, `@ts-ignore`: none), the licences of everything a game installs, the one tool that had no test (`bin/archive.php`), the pages that show secrets, and the whole matrix once more.

| # | Part | Found | Fix |
|---|---|---|---|
| 364 | hub-php · `bin/archive.php` | The archiver, which moves receipts out of the database, had no automated test anywhere, and the file it writes (every receipt and player id of the period) was readable by other accounts on the machine | `hub-php/tests/archive.php`, run in CI on the three databases: the ledger rows leave, the ids stay, the file is owner-only (now) and reads back to the printed Merkle root, a second run has nothing to do, the hub's archive log is left as it was |
| 365 | hub-php · installer | The installer page, which shows the admin token once, could be shown inside another site's frame and kept by a cache | `X-Frame-Options: DENY`, a `Content-Security-Policy` with `frame-ancestors 'none'`, and `Cache-Control: no-store` on both pages |

Run and with nothing to fix: an archive of 12,204 real receipts from the test runs, whose Merkle root the TypeScript `MerkleTree` computes the same; an archived receipt submitted again is not credited twice; the conformance and suites pass on the archived database; licences: MIT, BSD-3-Clause (`bcryptjs`) and Apache-2.0 only, all compatible with the MIT licence; the whole matrix (404 TypeScript tests, conformance on three databases, the suites, the fuzzers, Chrome three times in a row, Node 20, `npm audit`: 0).

**No serious problem was found in this last pass. The reviews are closed.**

## After publication: the first runs on GitHub

The repository went public and its CI ran on GitHub's machines for the first time: Node 20, 22 and 24; PHP 8.3, 8.4 and 8.5, each with SQLite, MariaDB 11 and PostgreSQL 16 from the official images. Their defaults differ from the machine the earlier passes ran on, and that is where these were found.

| # | Part | Found | Fix |
|---|---|---|---|
| 366 | hub-php · PostgreSQL locale | **On a PostgreSQL database with a linguistic locale (`en_US.UTF-8`, the default of the official image and of many hosts), shared-data listings came back empty and the per-space key limit was never reached**: that locale ignores punctuation and case when comparing, so the range `k < '<space>;'` matched nothing. Earlier passes ran on a `C.UTF-8` database, which compares byte by byte; #172 fixed the same class of problem on MySQL only | Text columns use `COLLATE "C"` on PostgreSQL (byte by byte, as MySQL with `utf8mb4_bin`, SQLite and the Node hub); existing installs converted on upgrade (schema 24); reproduced on an `en_US.UTF-8` database (fails before, passes after) and the upgrade of an old install checked (126 columns converted) |
| 367 | hub-php · MariaDB 11.6+ | A row changed by a parallel request answered `500`: MariaDB 11.6 turns `innodb_snapshot_isolation` on by default and reports it as error 1020, which the hub did not retry | Retried like a deadlock |
| 368 | hub-php · PHP 8.5 with MySQL | `PDO::MYSQL_ATTR_FOUND_ROWS` is deprecated in PHP 8.5: a deprecation notice on every request, in every host's error log | `Pdo\Mysql::ATTR_FOUND_ROWS` where it exists, the old name on PHP 8.3; CI checks that no warning is logged |
| 369 | CI | The documentation coverage check ran before the build it reads; one failing combination cancelled the others and hid their results; setup-php enabled Xdebug, whose startup warning failed the log check; actions still on Node 20 | Build first, `fail-fast: false`, `coverage: none`, actions on Node 24 |

Caught by the CI before any release: a helper added for #368 left a doc comment without its function (`check-doc-comments`), fixed the same night. Not possible here, as before: Firefox, Safari, phones and real hosting with real players.

## Testing the examples by hand

The concept examples were played by hand on a desktop browser, and what felt wrong was traced to the example or to the library. The CI found two more.

| # | Part | Found | Fix |
|---|---|---|---|
| 370 | sync, mesh · rollback | **With lag, the other player ran past the point where it stopped by the whole lag, then jumped back.** Rollback predicts a missing input by repeating the last one, and `Netplay` could not change that | `Netplay` takes `predict`, and `predict` gets `ahead` (ticks since that player's last real input): guess for a few ticks, then assume a stop. Measured at 200 ms in Chrome: 44 px past the stop with the default, 12 px guessing for 0.1 s, 0 assuming a stop or drawing from the settled state; tests for each |
| 371 | client · `InterpolationBuffer` | When the next position was late or lost, the entity froze until another arrived: a visible stutter on a bad network | `extrapolateMs`: keep moving at the last speed for a bounded time (default 0, so nothing changes unless asked). With 60% packet loss in Chrome: up to 7 frozen frames in a row without it, none with it |
| 372 | examples · host replies | A reply sent as a link opened was lost when the other side was not listening yet: one player's bag stayed empty, 2 runs in 3 | The screen that needs the state asks for it, and again every second until it comes; the pattern is explained on the example's page |
| 373 | examples · input and chat | Arrow keys moved one step per press and paused for key repeat; two keys did not combine. A player muted by others was not told | Keys tracked while held, diagonals; three filtered lines mute the sender for a minute on that screen and tell them (manual mutes stay silent) |
| 374 | docs | With a long title the demo buttons wrapped under it; the world boss page called the dashed squares sector borders (they are areas of interest) and did not explain why a hero shows on one screen only | Title cut with "…", buttons kept right; text corrected, each panel draws its own area of interest |
| 375 | auth · test | "Rejects tampered tokens" failed 1 run in 256: it changed the last base64 character, whose low bits are padding, so sometimes the bytes did not change | The test changes a real character of each part of the token |

| 376 | net · WebRTC | **A message sent the moment a link turned open could be lost** (seen on CI, then 2 runs in ~45 locally): the timeline the browser test now prints showed both sides opening within milliseconds, and the first messages of the side that opened first never reaching the other | Both sides must be open: each announces it on its reliable channel and waits to hear the other before `open`; a peer of 0.3.0, which never announces, is taken as open after 1.5 s. Tests: sending at the instant of `open` in both directions, and an older peer; the browser test passed 30 runs in a row after it |
| 377 | examples · rollback duel | Found testing by hand: the duel did not feel smooth next to the other demos. It drew the 20 Hz rules as they were (a visible step every 50 ms), each frame replayed the whole match to show the confirmed state (slower every minute), corrections jumped, and it opened at 200 ms one-way, a bad intercontinental link | Drawn between the last two ticks at the screen's rate, corrections glide, the reference advances only by new ticks; the slider is 0–300 ms, starts at 40 ms and names each range (same country, continent, another continent); Spanish on the Spanish pages. Checked in Chrome: the fighter moves on every frame |
| 378 | tests · browser outage | The outage test failed once on CI (Node 20) with every check passing: the poll in flight when the hub stopped ended as `ERR_EMPTY_RESPONSE`, which was not on the list of expected errors (only refused and reset were) | Closed connection and empty response are expected too while the hub is down; any other error still fails the test |
| 379 | sync · `InputRelay` | **After one late tick the relay stayed behind for good**: `confirmNext()` moves the clock and confirms at most one tick per call, so once it had waited `lateTicks` for a missing tick it never caught up, and every later confirmation came that much later (found adding a small input delay to the duel: the first ticks are never sent, and the mixed mode guessed longer than plain rollback) | `confirmDue()` confirms every ready tick in order once per server tick; `confirmNext()` deprecated. Tests: the backlog clears at once with `confirmDue`, and `confirmNext` stays behind. In Chrome at 40 ms the mixed mode now replays fewer ticks than plain rollback |
| 380 | examples · rollback duel | Felt choppier than the rollback concept example: rules at 20 ticks per second (each wrong guess cost 50 ms steps), only rollback or delay-only to compare | Rules at 60 Hz (`DuelSim(hz)`, the headless match unchanged at 20); a mixed mode with an input delay that follows the latency (at most 3 ticks), as fighting games do; ticks follow the clock instead of a timer |
| 381 | examples · pointer input | Found testing by hand: moving with the mouse did not work well. In rollback and the duel a click did almost nothing (the button had to stay down) and the square zigzagged; the move example walked in an "L" (both axes at once, then one) and faster on diagonals; a cancelled gesture (`pointercancel`, lost capture) was not handled, so the character could keep walking | One shared helper for the examples (`examples/shared/pointer.ts`): click to walk there, hold and drag to steer, cancelled gestures end the drag; straight lines at the same speed in every direction where movement is free, the closest of 8 directions (no zigzag) where the input is a direction. Checked in Chrome: a click walks the player to the point in the rollback example and in the duel |
| 382 | examples · rollback duel | The human player could not get away from the bot (same speed), and red was drawn as guessed, with corrections | `DuelSim(hz, fast)`: blue 25% faster, part of the rules on every screen; the opponent is drawn by default only from the confirmed state, holding its last real position while a correction is pending; the relay is told that the first delayed ticks are empty instead of waiting for them. New Chrome check of the duel page: blue walks 3 tiles a second, red never jumps more than 3 px a frame in the real view in any netcode, both languages |
| 383 | examples · click to walk | Found testing by hand: in the rollback example the square trembled around the point clicked and did not stop centred on it. The direction was worked out from where the square was, but with rollback an input counts 2 ticks later (input delay), so 2 more steps were already on their way: it ran past, turned back, and so on; it also stopped up to a whole step (4 px) away. The duel had the same problem in its mixed mode. The duel check let it through because its measurement counted the health bar as part of the circle, so it allowed 12 px | `StepPlanner` in the examples' shared helper: plans from where the inputs already sent will put the character, stops within half a step. Measured in Chrome over 6 clicks: within 2 px, still once there. Checks tightened: Ana within 5 px and still, blue within 4 px measured without its health bar |
| 384 | sdk · `claimLoot` across devices | Found building the fair-loot example: a roll taken on Ana's phone was still shown on her computer, and taking it there failed with `conflict` forever; the computer kept the old seed in memory and never asked the hub again until reloaded | `claimLoot` forgets the remembered roll on `conflict` and rethrows, so the game grants nothing and the next `loot()` gets the current roll. Test: two devices, one account (fails without the fix) |
| 385 | sdk · offline log lock | Found building the offline example: closing the game and opening it again within 15 s, offline, was refused as "another tab": the closed instance still held the log's lock | Released on `pagehide` (closing or reloading the page) and by the new `game.close()`; a crash still waits the 15 s. Test: the second instance is refused while the first is open, and records at once after `close()` |
| 386 | hub · shared time | Found building the world-events example: every device read events from its own clock, which players set wrong (to skip a wait), so two screens showed different events and nothing in the library gave a clock they could agree on | `HubClock`: the hub's time from `/health` (both hubs), the fastest of a few answers, moved by the monotonic clock so changing the date does nothing. Tests with a fake and a real hub; the example's check sets one device 12 s off and both still agree |
| 387 | docs · demo language | Found testing by hand: on the English pages the demos were in Spanish for a Spanish browser. The page passed `?lang=es` on Spanish pages but nothing on English ones, and the demos then followed the browser's language. Also from that review: the note under one-player demos spoke of "both players", the offline demo did not explain its steps or the trick, and the Proof-of-Play messages read like a person talking | `Demo` always passes `?lang=en` or `?lang=es`; the kit writes the note from the number of players; the offline demo is a guided list (what to do, what should happen, ticked when done) with the online/offline state in the panel's header; the Proof-of-Play race lasts 10 s and its messages are system notices. The checks follow the new texts and check that the guide ticks all seven steps |
| 388 | net · `proximityVolume` and the voice example | Found testing by hand: the voice did not sound real with distance. The fade was a straight line in amplitude, which the ear hears as loud most of the way and a sudden drop at the end; there was no direction; the outer circle was almost the size of the map; the gain jumped every frame; and the meter showed amplitude, not loudness | `proximityVolume` fades as real sound does by default (`'inverse'`: about -6 dB per doubling of the distance, silent at `far`), `'linear'` kept; the example pans by side, uses circles that fit the map, glides with `setTargetAtTime` and shows dB. Tests: the curve's values and that it never rises with distance; the Chrome check hears Ben from the right, silence far away, from the left up close, silence when muted |
| 389 | examples · voice with a microphone | Found testing by hand, with headphones: the microphone voice cut out every so often. Measured in Chrome over 20 s: 0 packets lost, no drop in the level frame by frame, a handful of milliseconds filled in, a 40–50 ms buffer: the call is clean, so the cuts come from the browser's microphone filters (noise suppression cutting soft sounds, automatic gain pumping), which the example always left on. Also: the muted element Chrome needs was not kept (it could be collected) | The example asks for the microphone with the three filters as switches, can stop and start the voice to compare, warns about one computer sharing the microphone, keeps the element, and places the voice with HRTF. The recipe says how to measure (`chrome://webrtc-internals`) and how to let players switch the filters. The Chrome check also starts the microphone (a fake one) with noise suppression off, after a stop |
| 390 | hub-php · SQLite clean-up | Found on CI (PHP 8.4, SQLite), now and then: two buyers of one listing got `not_found` and `ok`, not `sold_out` and `ok`; reproduced locally 2 times in 27 runs, in two different market checks. One request in 200 cleans up trades and listings closed 30 days ago, and the listings' query compared `(CASE WHEN ends > 0 THEN ends ELSE created END) < ?`. PDO sends the cutoff as text; SQLite converts text to a number only against a column, and sorts text after every number, so the condition was always true and every closed listing was dropped at once. MySQL and PostgreSQL were not affected | The query compares the columns themselves (`(ends > 0 AND ends < ?) OR (ends = 0 AND created < ?)`), in `Economy::purgeClosed()`. New test `hub-php/tests/purge.php`, run in CI on SQLite, MySQL and PostgreSQL: a listing sold a second ago and an auction ended yesterday stay, old ones go, open ones never. No other query compares an expression with a parameter. 15 runs of the conformance suite on SQLite, all passed |
| 391 | tests · release run | The first run of the release workflow (v0.4.0) failed before publishing anything: the WebTransport test timed out. It installs `npm@latest`, which was npm 12, and in that run the HTTP/3 server's native add-on (`webtransport.node`, fetched by an install script) was not there; the module still imported, so the test ran and waited for a server that never starts | The test is skipped when the add-on file is missing (checked with it and without it: 24 passed, and 23 passed and 1 skipped in 5 s). The release installs `npm@11` (trusted publishing needs 11.5.1 or later), as the checks on every push |
| 392 | hub · players per room | Found reviewing how many players a room can hold: neither hub limited the players present in one signalling room. Anyone with accounts (or guests) could fill a room past what its game handles, or flood one with presences, and every newcomer then got the whole list to connect to. Games could only check the size on their own side, which a modified client skips | Both hubs refuse a player who is not in the room yet once it holds `maxRoomPeers` (64 by default) or the limit of its prefix in `roomLimits` (`max_room_peers`, `room_limits`), with `409 room_full`, on announce and on a poll that would bring it back; those inside are never refused. On PHP, where requests run in parallel, a newcomer is written first and counted after, and leaves again if the room went over, so it never holds more. `quickRoom` never hands out more places; `HubSignaler` stops and calls `onLimit('room_full')`. Conformance check on both hubs, 20 players entering a room of 2 at once on both, tests for the default, prefixes and a lapsed place |
| 393 | docs · players on different networks | Found preparing the public demo: the Rooms with friends and Online as easy as local recipes connected players with no STUN server, and so did Platform Race. Following them, players only connected on the same network; over the internet most could not. The hub had no way to hand out STUN/TURN either, so each game had to hard-code servers, and a TURN password sat in the page for anyone to copy | Both hubs serve `GET /v1/ice` (signed-in): `iceServers` (`ice_servers`), free public STUN by default (the PHP installer writes them into `config.php`), and `turn`, a TURN added as a plan B with a password per player that expires (coturn's `use-auth-secret`; the secret never leaves the hub). A mistake in either stops the hub at start-up. `HubClient.iceServers()`; the recipes, the quick start, the mesh examples and Platform Race use it; a new section of the hub guide explains STUN, TURN and relays. Conformance check on both hubs (STUN as configured, TURN password per account checked against the secret, expiry), tests for the defaults, an empty list and bad settings |
| 394 | game · bots and their items | Found by the user playing Platform Race: Easy and Normal bots used their first item and never another. A missing pair of braces in `RaceSim` reset the wait of the item queue every tick (`r.itemSince = s.tick` ran on every tick, not only after using an item), so a bot that waits before using an item waited for ever, never used it, and with its two places full took no more boxes | The braces are back: the wait starts when an item is used. Test: on every circuit, bots of every level use items and pick up coins |
| 395 | game · gamepad in the menus | Found by the user with a gamepad: entering a room (choosing the runner with A) or leaving the results made the player ready at once. Each screen read its gamepad buttons from nothing, so the A still held from the press that opened it counted as a new press of its first button, Ready in the waiting room. The same happened when a screen over another one closed | A button already down when a screen opens, or while another screen is over it, is not a press there; only a new press is (`navigable`). Browser check: A held down while the runner screen and then the waiting room open neither chooses nor makes the player ready (it failed before the change) |
| 396 | game · a list with a gamepad | Found by the user with a gamepad: A on the bots' level list in the waiting room did nothing, so a gamepad player could not choose a bot's level. A browser cannot open a list (`<select>`) for a gamepad: only a mouse, a finger or the keyboard can | In the menus, A on a list goes to its next option (after the last, the first), as a change by hand (`stepSelect` in `navigable`); the d-pad still moves away from it. Browser check: A on the level list moves it one level on and presses nothing else |
| 397 | hub-php · lost signals | Found by the user publishing the demo on a PHP hub with MariaDB: in the same room, players often never saw each other; `chrome://webrtc-internals` showed the connection failing with no candidate from the other side. A WebRTC handshake sends its ICE candidates at once, and on MySQL/MariaDB and PostgreSQL two signals to the same player could be committed out of the order of their ids: a poll in between saw the later one, moved its cursor past the earlier one, and that signal was never delivered. Reproduced locally on PostgreSQL: 2 of 300 signals lost, and with the new check 3 runs out of 3 failed. SQLite (one writer at a time) and the Node hub were not affected | Sending a signal locks the recipient's presence row (`FOR UPDATE`) until it is committed, so signals to one player are committed in the order of their ids (`signalSend`). New conformance check on both hubs: 40 signals sent at once while the other side polls, three times, all delivered; it passes on PostgreSQL and SQLite with the change |
| 398 | mesh · signals delivered twice | Found by the user testing the published demo between a computer and a phone: they never connected. The hub's log showed each player polling ten or more times a second, and `chrome://webrtc-internals` on the phone showed the computer's answer arriving a dozen times (all but the first refused) and its candidates repeated. `HubSignaler.start()` started a new poll loop on every call, and games call it every 15 s to refresh presence and repair links (as Platform Race does): after a minute, several loops read the same messages and delivered each one several times, so the offer was answered again and again and the connection broke. On a hub without long-poll the polls multiplied as well | `start()` announces again but never starts a second loop; `pollNow` delivers each message once (by id) and never moves the cursor back; `RtcPeer` ignores a description it already has, and an answer when it has no offer waiting. Tests: three `start()` calls schedule one loop and a message read twice is delivered once; an offer or an answer received twice is applied once (both failed before the change). Both hubs also let browsers keep a CORS preflight for 10 minutes (`Access-Control-Max-Age: 600`), so a page on another address no longer doubles every request |
| 399 | mesh · answer left waiting | Found by the user testing the published demo between a computer and a phone after #398: the phone's offer went out, the computer answered 20 s later, and the link had already given up. The hub's log showed both players stop polling for 25 s right after joining the room. On a hub without long-poll (PHP by default) an idle `HubSignaler` polls every 25 s; sending a signal made it poll fast only from the *next* poll on, so the poll already waiting slept on. And the player already in the room, with nothing sent yet, read the newcomer's offer only at its next idle poll. The handshake took longer than the link's 20 s and the players never met | Sending (or receiving) a signal brings a waiting slow poll forward to `fastPoll`, still one loop. Platform Race's room signaler greets (`greeter: true`, a poll every 2 s while idle), so a newcomer's offer is read within 2 s. Test: an idle signaler that sends an offer has one timer, due in 300 ms (it was 25 s before the change) |
| 400 | mesh · both players left behind | Found by the user racing a computer against a phone through a TURN relay: after a hiccup each screen showed the other one leaving, then the phone said its connection was lost while the computer raced on alone, and the room showed each one somewhere else. With two players, each one drops the other on its own (it is the only voter), and when the connection came back each one, hearing from a player it had dropped with nobody else left, concluded the match had gone on without it: both stopped (the documentation even said so). Platform Race also dropped a runner after 3 s of silence, short for phones and relayed connections | In a two-player match the player with the lower id (Platform Race's host) plays on and only the other one gets `onLeftBehind`. Platform Race drops a runner after 5 s (`dropAfter: 300`). Test: two players cut off for about 7 s both drop each other, and only the higher id stops while the other plays on (before the change, both stopped) |
| 401 | mesh · players who cannot connect look like separate rooms | Found by the user testing the published demo between a phone and a computer on a home router that does not let them connect: both were in the same room on the hub, but each screen showed only itself, as if each one had a room of its own, and nothing said why. A room's messages (who is in it, ready, votes) went only over direct links, so with no direct link nothing at all was shared | `Weave` (Weave Relays): room messages reach every player by whichever way works, the hub included, sealed end to end, and a pair with no direct link plays through another player of the room or a bridge elsewhere in the game. Platform Race shows a player it cannot race with as **Cannot connect** and says why. Tests: a pair that cannot connect gets its room messages through the hub, and through a third player or a network bridge it plays live; the third player and the bridge cannot read or forge them |
| 402 | hub · public rooms on edge hubs | Found reviewing the hubs for Weave Relays: with edge hubs, the presence of public rooms lived on the edges, but edges did not answer `publicRooms` or `quickRoom` (only the home hub did, whose list was then empty), and `pickEdge` spread a queue's rooms over every edge by their random names. Quick races, public room lists and Weave Relays' network bridges did not work with edges. The PHP edge mode was not in the CI either | Edges answer `publicRooms` and `quickRoom` in both hubs, and `pickEdge` puts every room of a queue on the queue's edge (`pickEdge('pub:<queue>', edges)`). The conformance suite lists and joins a public room through an edge (failed before the change), and the CI now runs it against a PHP edge as well. Test: 200 rooms of one queue land on one edge, different queues still spread |
| 403 | hub-php · a wrong TURN stopped the hub | Found by the user publishing the demo: `turn_provider` with example values in `config.php` made every request fail (500), logins and saves included, with a stack trace per request in the error log. PHP checks the settings on every request, so a check meant to fail loudly at start-up took the whole hub down | A wrong `ice_servers`, `turn` or `turn_provider` is left out (wrong `ice_servers` fall back to the free STUN servers) and written once to the error log; the hub goes on. Test (`hub-php/tests/bad-ice.php`): a hub with a placeholder TURN answers, signs up, hands out STUN without that TURN and logs why (before the change: 500) |
| 404 | hub · rate limit too low for players in rooms | Found by the user on the demo (429 while playing) and confirmed counting Platform Race's requests: a signed-in player in a room polls every 2 s, handshakes poll faster, and a computer that is a bridge adds its own room, so 120 requests a minute per account was reached in normal play | Signed in, each account gets three times `rate_per_minute` (360 a minute by default); requests without a session keep the rate itself, since each login costs a password hash. Same in both hubs. Test: four signed-in players behind one address each make 15 requests with a rate of 5, and the 16th is refused |
| 405 | mesh · a pair given the other player's bridge | Found reviewing how Weave Relays pick bridges: the lower id of a pair asked the hub for bridges and skipped only its own, so when the other player was itself a bridge, its bridge could be chosen. The pair needs a bridge because the two cannot connect, so that link never opened, and one of the pair's two bridges was wasted | `WeaveNetwork.pick` skips the bridges of this player and of the other one (`pick(n, avoid)`), and `Weave` passes the other player. Tests: the pair asks with the other player to avoid; from a list with both players' bridges and a full one, only the others are offered, least loaded first |
| 406 | mesh · reliable messages lost when a bridge goes | Found running the network bridge test many times (1 run in 6 failed, then 1 in 25): when the bridge carrying a pair went, what was sent through it before the players noticed was lost, reliable or not, since "reliable" only held on each hop (player to bridge, bridge to player). In a real game a closed tab can take seconds to notice | Reliable messages sent through anyone else (room bridge, network bridge, hub) carry an id inside the seal, are confirmed end to end in batches every 250 ms, and are sent again every 1.5 s by whichever way works until confirmed (20 tries); the receiver delivers each id once. Through network bridges they also go through the standby. Tests: a bridge that loses a reliable message, which is sent again and arrives once (failed before the change), and 20 runs in a row of the network test where the carrying bridge goes |
| 407 | mesh · relayed messages out of order | Found reviewing the end-to-end resends (#406): a reliable message lost on its way through a bridge was sent again and arrived after a newer one, so the receiver applied them out of order ("ready" then "not ready" ending as "ready"). The direct channel keeps order; the relayed path did not | Each reliable message carries a sequence number per receiver and the oldest one still unconfirmed; the receiver delivers in order, holding early ones, and moves past what the sender gave up on. A new page of a player starts its count again. Test: the first of two messages is lost and sent again, and they arrive in order (before the change: reversed) |
| 408 | mesh · sealing keys sent once | Found reviewing the key exchange: each player sent its key once through the hub; if that signal was lost (for example, the other player not yet in the room's list in `WorldLinks`), the pair had no key and could use neither bridges nor the hub | A key with no answer goes again every 5 s. Test: the first key is lost, and the pair still reaches each other through the hub |
| 409 | mesh · bridge sessions left polling; standby not replaced | Found reviewing `WeaveNetwork`: when a bridge went, or a pair got new bridges, the session with the old bridge stayed and polled the hub for good; and a pair whose standby went kept running on one bridge, asking for another only once it had none | A session ends when its bridge goes or leaves the plan; a network pair with fewer than two bridges asks for the missing one, keeping the bridge in use. Tests: a new plan ends the old sessions; a pair with one bridge asks for a second and keeps the first |
| 410 | mesh · WorldLinks joined twice, or hammered a full room | Found reviewing `WorldLinks`: rooms joined together each started a handshake with a host present in both (only open links were checked), the first fix turned a peer down while its old link was still closing (half a minute unlinked), and a room that refused the player was asked again on every `want()` call | A peer is linked in the first, by name, of the rooms both share (both sides apply the same rule, so nobody is turned down), claimed from the start of the handshake; a refused room is tried again after 10 s. Tests: with links that take time to open, one handshake with a host in two rooms; a full room asked once in 5 s of calls, then again after 10 s |
| 411 | mesh · resends through the hub, and a room bridge's total | Found reviewing Weave's limits: a reliable message through a PHP hub, whose confirmation takes several seconds with polls every 2 s, was sent again every 1.5 s; and a room bridge limited each pair but not its total, so one player could make it carry towards everyone in the room | Through the hub, resends wait 6 s; a room bridge carries at most four times a pair's budget in all. Tests: no resend through the hub at 2 s, one after 7 s; a bridge asked to carry for six pairs stops at its total (before the change: all of it) |
| 412 | mesh · relayed messages held for good, or confirmed and dropped | Found in a second review of in-order delivery (#407): a message the sender gave up on (20 tries) held back those already waiting behind it until another message came, possibly never; and with more than 1024 messages waiting, a new one was dropped but still confirmed, so it was never sent again | When it gives up, the sender tells the receiver to stop waiting for it; a message the receiver cannot keep is not confirmed. Tests: n:2 waits behind n:1, n:1 is given up and nothing else is sent, and n:2 is delivered (before: never); with the buffer full, a message is reported as not kept |
| 413 | mesh · neighbours told every second | Found reviewing Weave's own traffic: every player sent its list of direct links to every neighbour each second, so a sector host with dozens of players spent hundreds of KB a second on it | The list goes when it changes, and every 15 s. Test: five seconds with nothing changing send nothing |
| 414 | mesh · anyone could choose a pair's bridges | Found reviewing the bridge requests: a player accepted a choice of bridges (`via`) from any player of the room, while only the lower id of a pair is meant to choose; a higher id, or any member, could make it join bridge rooms of its choosing | A choice is accepted only from a lower id. Test: the higher id's "choice" is ignored, the lower id's is used |
| 415 | mesh · a bridge broken for a pair kept being used | Found reviewing `WeaveBridge`: when one player of a pair lost its link to the bridge, the bridge stopped carrying for the pair but did not tell the other one, which went on sending its live messages through it into nothing | The bridge tells the other player that the pair is broken; it moves to its standby at once. Test, over real WebRTC: one player's link to the carrying bridge closes, and the other stops using that bridge (before: it kept using it) |
| 416 | platformer · "cannot connect" repeated | Found reviewing the game's use of Weave Relays: the note that a player cannot race with this one was shown each time its way became `hub`, which can happen several times while a bridge is found | Shown once per player, and again only if it was reachable for racing in between. Checked by type check and the browser checks; no automated test reproduces a hub-only way in the game |
| 417 | hub · contents of hidden holdings | Found in the full review of the hubs: with `publicHoldings: 'none'` a game hides players' holdings, but what was inside someone else's container (a house's furniture, a chest) and its owner could still be read by anyone who knew its id, and ids show in market listings and trades. The setting had no test at all, in either hub | Someone else's container contents answer `not_found` when holdings are hidden, in both hubs. Tests: Node (holdings hidden: neither items nor contents; holdings as items: both) and PHP (`hub-php/tests/holdings.php`, now in the CI); both failed before the change |
| 418 | hub · signals from outside a room | Found in the full review of the hubs: sending a signal only checked that the recipient was in the room, not the sender, and the Node hub's queue for each player dropped its oldest signals when full, whoever sent them. Anyone who knew a room and a player's id could send it hundreds of signals from outside and push its real handshake signals out: it could not connect to anyone | Only a player present in the room can send signals in it (both hubs), and a full queue in the Node hub drops the oldest signal of whoever has the most in it. Tests: the conformance suite refuses a signal from outside the room (both hubs); a sender flooding a player's queue with 300 signals leaves another player's offer in it. Both failed before the change |
| 419 | mesh · `Weave` key exchange | Found with the hub's staff view, testing a phone and a PC: when both players knew each other and one's key was lost, it never sent it again. The other kept sending its own every 5 s, but a player answered a key only the first time, so the pair had no hub lane and no bridge for as long as it lasted: only a direct link could join them | A key that comes again is answered (at most every 5 s, so two never echo). Test: both players know each other and the first key of one is lost; both end up with the hub as their way. It failed before the change |
| 420 | net · `RtcPeer` giving up | Found playing the published demo with a phone that switched from mobile data to wifi in a room: a link that turned `closed` (disconnected, a channel closed) left its connection alive underneath. The other side still reached it and went on seeing an open link that nobody read, so it never connected again: one screen showed the other player, the other did not | A link that turns closed closes its connection too, so the other side sees it go. Test: a link that turns disconnected closes its connection; it failed before the change |
| 421 | mesh · `PeerLinks` and a side that started over | Found with #420: when one side gave its link up and started over (a knock from the higher id, an offer from the lower one), the other ignored it because it still had a link it believed open, and the pair stayed apart until that link failed by itself, if ever | Each connection sends its own id with its signals; a knock or an offer from another connection of that player, for a link that is open here, drops it and a new one answers (an offer goes straight to the new link). Test: a knock and an offer from new connections each give a new link, and the new one gets the offer; a late knock of the same connection, a candidate or a misdirected offer change nothing. It failed before the change |
| 422 | mesh · `Netplay` and a screen that slept | Found playing the published demo: a phone locked in the middle of a race, or a PC whose tab was hidden, came back frozen in the race for good. The others had dropped it, but it ran no frames while asleep, so it never found anyone silent, never dropped anyone and never learned the match had gone on; its inputs were too old to be taken. With two players, the one that had stayed awake was told it had left if its id was the higher | Players who dropped someone who still sends tell it so; it leaves (`onLeftBehind`) once every player still in the match for it has. A screen that slept says so in its packets for a while, so with two players it is the one that leaves. Tests: three players and two (either id) where one sleeps 7 s: only the sleeper leaves; one player alone telling another it is out changes nothing. They failed before the change |
| 423 | platformer · runners who left | Found with #422: a race waited for runners who had been dropped as if they were still running, standing still, so a player left alone waited two minutes for the results | A dropped runner gets an input of its own from the tick it left (`leftInput` in `Netplay`, `retire(player, tick, input)` in `RollbackSession`), the same on every screen; the race no longer waits for it and the podium counts only those still in it. Tests: a race where two of three leave ends as soon as the third finishes; over the network, every screen agrees and ends when the last of the others finishes |
| 424 | platformer · room after a drop | Found with #422: a player dropped from a race was still marked as racing in the others' rooms, and one that came back after being left behind never said it had stopped, so the next vote waited for a race that was over | A drop marks the player as not racing on each screen, and a player left behind tells the room it stopped |
| 425 | platformer · starting a race | Found with #420: the host started races with every player it believed reachable; one whose link carried nothing never got the start, the others waited for it and then raced against it standing still | Only players who answer the host's pings before the start run (a slow one gets a second more); with fewer than two runners left, the vote is cancelled and everyone goes back to the room |
| 426 | platformer · Start on a gamepad in the pause menu | Found playing with a gamepad: Start over a screen opened from the pause menu (the sound, the controls) opened the pause menu again behind it, and the cursor went there instead of staying on the screen chosen | Start does nothing while such a screen is open, and closes the pause menu when that is what is showing (as on a console). Browser check: Start over the sound settings leaves them open, and over the pause menu closes it. It failed before the change |
| 427 | platformer · leaving a race | Found playing the published demo: a player who left a race from the pause menu went back to the room still ready, so alone with bots (or as the host once the others had finished) the vote for the next circuit opened at once | Leaving a race, or being left behind, puts the player back in the room not ready, until it presses Ready. Browser check: after leaving, not ready and no vote. It failed before the change |
| 428 | platformer · music refused by the browser | Found playing the published demo: joining a room straight from an invite link, the music never played. Browsers refuse to start sound outside a touch, a click or a key; the music was started outside one, and later touches did not try again because the same music was already "playing" | Refused music is tried again at every touch, click or key, and the corner shows a crossed-out speaker that turns the sound on while the browser keeps the game silent (a gamepad does not count for browsers). Test: music refused once plays at the next touch; it could not before |
| 429 | core · `ipow` | Found in the full library pass: past 2^53 a power came back rounded without a word (a determinism risk: machines must agree on every digit), and it took one step per unit of the exponent, so `ipow(1, 1e12)` froze | Exponentiation by squaring, and a `RangeError` when the result is not a safe integer. Test: 3^33 exact, 3^34 and 2^60 refused, `ipow(1, 1e12)` at once. They failed before the change |
| 430 | net · `connectBest` over WebTransport | Found in the full library pass: the WebTransport client was made with no reconnect at all (so the fallback could follow at once), and a game that got WebTransport lost its connection for good at the first drop, while the WebSocket one came back | `reconnect: 'after-open'`: no retries while it is tried, reconnecting like the WebSocket once it has been open. Test: a WebTransport session that drops opens a new one. It failed before the change |
| 431 | sync · `History.at` with gaps | Found in the full library pass: with snapshots not stored every tick, it returned the latest one at or before the clamped tick however old, past the `maxRewind` it promises never to exceed (a shot could hit a world older than allowed) | The snapshot is never older than `now - maxRewind`: the next one inside the window is taken, or nothing. Test: with ticks 10 and 18 stored, a claim at 16 gets 18, never 10 |
| 432 | trust · `BeaconVerifier.accept` | Found in the full library pass: a value claimed for an epoch far ahead was hashed once per epoch skipped, so a peer sending epoch 10^12 froze the verifier for hours; a NaN epoch passed the first check | A value may skip at most `maxGap` epochs (100,000 by default, ten seasons of the hub's beacon) and the epoch must be a whole number. Test: 10^12 and NaN refused at once; within the gap accepted. It failed before the change |
| 433 | trust · `InputLedger.accept` | Found in the full library pass: a signed input whose sequence was not a whole number (a string) passed every check and was kept as the player's last sequence, so the comparisons for its next inputs went wrong | A sequence or tick that is not a safe integer is `'malformed'` (a new rejection reason) and nothing is kept. Test: a string sequence is malformed and the next good input is accepted |
| 434 | mesh · `HubSignaler` after a limit | Found in the full library pass: after `onLimit` (device or tab limit, room full) polling stopped but stayed marked as running, so the `start()` the docs say to call to retry announced the player and never polled again: no signal ever reached it | The loop is marked as ended, so `start()` begins a new one. Test: after `room_full`, `start()` schedules and runs a poll. It failed before the change |
| 435 | trust · tribunal quorums with a member listed twice | Found in the full library pass: `tallyVotes`, `evaluateReceipt`/`evaluateBatch` and `ReceiptBatcher` counted the member list as given, so a member listed twice raised the majority needed and an honest tribunal could fail to agree | Members are counted once. Test: four entries for two members, both agreeing, reach a verdict. It failed before the change |
| 436 | mesh · `Netplay` drop votes | Found looking into races that froze: a vote to drop a player that arrived while this screen still heard it (it reached some players and not others) was thrown away, and its sender never sends it again, so when the player went for good the drop never completed on some screens: the match froze there, or one screen dropped it alone | A vote that comes early is kept and counted once this screen finds the player silent too. Test: d stops reaching b, then goes; a, b and c drop it and play on. It failed before the change |
| 437 | mesh · `Netplay` when a player leaves | Reported playing side by side: when someone left a race every screen stopped for seconds (`dropAfter`, 5 s in Platform Race), waiting for a silence that was certain | `leave()` tells the others, who drop the player at once at the same tick; `suspect(player)` drops one whose link the game saw close after a second of silence. Platform Race calls them on leaving the race or the room and when a link closes. Tests: a leaving player costs the others fewer than 40 frames of waiting; a suspected one is dropped in about a second |
| 438 | platformer · race clock | Reported playing side by side (choppy races): a tick that waited for someone's inputs was counted as run, so after each wait that screen stayed behind for good, reached the end of what it may guess sooner and waited again; nothing brought screens level | Only ticks that ran are counted and the waited ones are caught up (up to 4 a frame); `Netplay.advantage` (new) measures how far ahead of the others a screen runs and the race gives back a tick for every two ahead, twice a second. `maxPrediction` (now a `Netplay` option) is 16 in the race. Tests: 20 waited ticks are caught up; a screen 4 ahead slows down. They failed before the change |
| 439 | hub · players behind one address | Found when CI on Node 20 failed now and then: the address's share of the limit for signed-in players is kept in 8 rows (by the account's last hex digit), each at 8 times the rate, so three players at full pace (3 times the rate each) whose accounts fell in the same row were limited, one in twenty runs of the test with four players, and nearly always behind a school's or a carrier's shared address | Each row allows 16 times the rate (the address 128 times), in both hubs: five players in one row each keep their own pace. Test: four players whose accounts share a row each make their 15 requests a minute. It failed before the change |
| 440 | net · `RtcPeer` signals lost on the way | Found when the browser checks failed now and then on CI: an offer or an answer sent once and lost on the way (a hub poll that missed it on a busy machine) left the link waiting until it was given up on, 20 s later, and tried again | Not open after 3 s and again after 8 s, a link sends again what may have been lost: the offer (or a knock for one), or the answer; the same offer arriving twice gets the answer again (made once). Test: the first offer, then the first answer, dropped: open in under 6 s |
| 441 | net · `WebTransportClient` handshake that fails | Found in a test run (an unhandled rejection in the WebTransport fallback test): a handshake that fails rejects the session's `closed` as well as `ready`, and nothing waited on `closed` yet, so in Node the rejection was unhandled, which stops the process (a bot, a server) | `closed` gets a handler as soon as the session is made. Test: a session whose handshake fails leaves no unhandled rejection |
| 442 | net · `RtcPeer.send` with a big message | Found while planning a committee's state for a crowd (a snapshot of thousands of players' totals): a message bigger than what one WebRTC message takes (256 KiB in Chrome, 64 KiB in some browsers) threw out of `send`, so whoever sent it (a tick, a game loop) stopped there; a full send buffer threw too | A message bigger than 16 KiB goes in numbered pieces on the reliable lane and is put together on the other side (at most 8 MiB, four at once from one peer, dropped if not whole in 15 s); `send` never throws. Test, with real WebRTC channels: 300 KB and 2 MB arrive whole with both codecs, 9 MB is not sent, and nothing throws, also after the link closed |
| 443 | hub · a judge's own device key as a receipt's beneficiary | Found while letting committees sign loot: the check that nobody judges a receipt for itself compared the beneficiary with the judges' accounts only when the beneficiary was an account id, so judges with standing could sign a score (or anything a hook rewards) for one of their own device keys | The beneficiary's account is the account of the key when it is one, in both hubs. Conformance test: a judge's own key cannot be the beneficiary |
| 444 | hub · a grant to a player's device key | Found while letting committees sign loot: `Receipt.player` says a player's key will do, but the economy applied only receipts for an account id, so a grant to a device key was final and in nobody's holdings (only flagged) | A receipt for a device key goes to that key's account (its holdings and its ledger), in both hubs. Conformance test: a committee's grant to a player's key is in that player's holdings |
| 445 | hub · `ddos_suspect` when many signalled the same hosts | Found while looking for ways an honest player could be taken for a cheat: when three players' connections went down together (a provider's cut, a busy room), every account that had signalled the three was flagged as if each were the attacker | When more than five accounts did the same it points to nobody and none is flagged; with fewer, the flag says how many did, in both hubs. Conformance test: six players who signalled the same three hosts are not flagged |
| 446 | both hubs · what somebody says took reputation | Found while looking for ways an honest player could be taken for a cheat: a `dissent` report by one account with standing took 20 points from any player's key with no proof (a slow phone, a bad network, or spite), enough to lose its place as a judge | A report is a hint for the staff and takes nothing; only a verdict does, with a reason, an appeal and a way back; the points taken before are given back on updating. Conformance test: any number of reports leave the reputation as it was |
| 447 | both hubs · an erased account still counted | Found while writing verdicts: `DELETE /v1/me` left an empty account, which staff could ban, mute or grant things to, a trade could be offered to, and a receipt still waiting for an audit credited | The account goes; its id stays in receipts and orders only; empty ones left before are removed on updating. Conformance test: acting on an erased account is `not_found`; `migrate.php` |
| 448 | Node hub · the oldest flags first | Found while making the staff panel: `GET /v1/admin/flags` gave the last 500 from the oldest to the newest, and the PHP hub from the newest | The newest first in both. Conformance test |
| 449 | Node hub · a failure inside left no trace | Found while testing the staff panel: an error inside the hub, or in one of your own routes, answered `500 internal` and nothing else; the guide says that its detail is in the server's log, as it is in the PHP hub | It is, with the route and where it failed, without the query (it may hold an email). Test: a broken route, and a wrong handler given to `toNodeHandler` |
| 450 | both hubs · one player, several rows on a leaderboard | Found while making the race game's rankings: a score signed for one of a player's devices was that device's, so who plays on a phone and a computer was twice on the board | A score is the player's, whichever of its devices it played on; the rows made before become one on updating. Conformance test: an account with two devices; `persist.test.ts` and `migrate.php` |
| 451 | PHP hub · MariaDB 11.6+, several requests on one row | Found by the checks on GitHub: a transaction that waits for a row which another has just changed is aborted there (error 1020, #367), and after four tries the request answered `500`: 89 of 480 on one player's gold with 16 workers (measured on PostgreSQL with the same rule, `REPEATABLE READ`). Nothing was lost or made, but a client had to send it again | Its transactions read what is there now, as on PostgreSQL (`READ COMMITTED`), so they wait and go on, and one that the database aborts anyway is run up to 12 times: 0 of 480, a third faster. `hub-php/tests/contention.php` on the three databases |
| 452 | mesh · a page loaded again did not link | Found by a player who reloaded the race game in the middle of a race and stayed out: the hub gives a page that has just opened the signals it kept for the page before (the same player), so it answered an old offer, and the other side took that answer for the one to its new offer. Neither opened; each tried again after 20 s, with a longer wait each time, and messages went through the hub meanwhile, too slow to play. Measured in Chrome: no direct link 30 s after a reload | Each signal says which connection it answers (`RtcSignal.for`); an answer to another one is not taken, a new offer from a page just opened starts the link over even while it is still opening, and nothing of a connection that ended starts another. Direct again in 1 to 2 s in Chrome, with both hubs; voice too. Tests: `reload.test.ts` (each side reloading, with and without a goodbye), and the race game's check in Chrome |
| 453 | trust · a signature valid on some machines and not on others | Found reading every function before 0.5, and tried with keys made for it: a cheat can make a signature (its first half off by a point of small order) that the browser took as good and Node and the PHP hub did not; and a key of small order, with which one "signature" fits any message, that Node took and the browser and the PHP hub did not. Two devices that disagree on one signature hold two different states | One rule everywhere, the one of libsodium: no key and no first half of small order, and `S·B − k·A` equal to `R` byte by byte. Test: the same list of odd signatures in the browser's cryptography, in JavaScript and in Node; the PHP hub and the native core followed it already |
| 454 | trust · the private draw of judges could be won by trying | Found the same way: `resolveSortition` did not ask which match and epoch a ticket was for, so a node could make its ticket for thousands of epochs and show the best; and a false ticket sent first in a node's name left the true one out | The draw (`{ beacon, match, epoch }`) is given to `resolveSortition` and `verifyTicket`, and only its tickets count; the first valid ticket of each node is the one taken. Tests: tickets of ten other draws, and a false one sent first |
| 455 | trust · a beacon value written in capitals | Found the same way: `BeaconVerifier` took `AB…` for `ab…` (the same bytes), but a draw is seeded with the text, so whoever passed the value on could choose among many draws, all of them "verified" | Only the lowercase form is taken. Test |
| 456 | both hubs · the password brake counted too late | Found reading every function before 0.5: a wrong password was counted after the comparison, which is slow on purpose, so attempts sent at once were all compared before the first was counted: hundreds at a time instead of five | An attempt is counted before the comparison and forgiven if it was right. Tests: eight at once, in both hubs |
| 457 | both hubs · rejected receipts filled the hub | Found the same way: any account, a guest too, could send receipts nobody had signed, and each one was kept as rejected for ever: memory in the Node hub, disk in the PHP one | A receipt that is rejected leaves nothing (`not_found` if asked for); one the staff turned down stays, and cannot be sent again. The PHP hub deletes the old ones on updating. Conformance test and `migrate.php` |
| 458 | both hubs · names a player makes up, kept without end | Found the same way: loot boxes, offline sessions and opinions of nodes are kept under names the player gives, with no limit, and an opinion was kept even when it counted for nothing | 10,000 boxes and offline sessions per account (`limit_reached`), and only opinions that count, of keys that are somebody's. Tests in both hubs |
| 459 | both hubs · unpaid orders without end | Found the same way: an account could open orders in the store, and pages of the payment provider, without limit | 50 unpaid orders a day per account (`limit_reached`). A purchase already paid in an app store is never refused for it: it is marked `over_limit` for the staff |
| 460 | Node hub · an address made up behind your own proxy | Found the same way: `trustProxyHeaders` believed `cf-connecting-ip` before `x-forwarded-for`. Behind a proxy of your own, which only writes the second, a player could send the first with any address: a new one each time, and no limit per address | You name the header your proxy writes: `trustedIpHeaders: ['x-forwarded-for']`, as `trusted_ip_headers` in the PHP hub. Test |
| 461 | PHP hub · the limit of requests with APCu | Found the same way: it read the count and wrote it back in two steps, so requests at once all saw the same count and passed | Read and written in one step (compare and swap). Test with APCu, in GitHub's checks too |
| 462 | both hubs · the 106th device of an account | Found the same way: a hub remembers the last 100 keys an account retired, and the one that fell off the list was still tied to it: it could never be registered again, and in the Node hub it answered `500` once the account was erased | It is free when it falls off the list. Tests in both hubs |
| 463 | both hubs · the beacon started again with the same values | Found the same way: `GET /v1/beacon` used one chain, begun again every week, so whoever kept the values of one week knew all those of the next | A chain for each week, made from the week's number and the hub's secret; the answer says which (`season`), with its own commitment. Conformance test |
| 464 | Node hub · waiting on others without a deadline | Found the same way: the anchor hub's list of bans (in an edge), Stripe and Google Play were asked with no deadline, so one that did not answer left the request, or the list, waiting for ever | 5 s for the list and 10 s for payments, as the PHP hub had |
| 465 | `TicketIssuer` · a subject with a dot | Found reading the network code: a ticket's parts are separated by dots, and one for an email had a part too many, so `redeem` always refused it | Dots in the subject are escaped. Test |
| 466 | `Chat` · emoji and Persian | Found the same way: the chat between players took out the invisible joiners that family emoji and Persian are written with (both hubs keep them) | The same rule as the hubs': only what can break a layout or fake a line goes. Test |
| 467 | `WebTransportClient` · a session left open | Found the same way: when the session opened but the ticket could not be fetched, the client tried again and left that one open, one more each time | It is closed before the next try. Test |
| 468 | `InputRelay` · a room with nobody | Found reading the rollback code: once every player had left, asking the relay for the ticks that were due never ended, and froze the server | With nobody in it, each tick is confirmed when it is late. Test |
| 469 | `RollbackSession` · a player let go | Found the same way: a screen that had more of a player's inputs than the others no longer kept the state to take it out from, so the screens parted | States are kept as far back as another screen may need. Test |
| 470 | `Replicator` · a player that stops confirming | Found the same way: after more than 64 packets with no answer, the oldest was forgotten, and a field that changed and changed back could stay wrong for good | It starts again from the full state. Test |
| 471 | `Netplay` · a state sent to repair a match | Found the same way: a screen that had parted from the others took the repaired state from whoever sent it, without checking it: a cheat could choose it | Only a state with the hash most screens have is taken. Test |
| 472 | `Netplay` · comparisons never finished | Found the same way: comparisons that not everybody answered were kept, and once there were 16 no more were made: a player that left, or a cheat, stopped the checks for good | Only those around now count, and the old ones are forgotten. Test |
| 473 | `Mesh2Play` · `record`, `loot` and `sync` at once | Found reading the client: an action recorded while the offline log was being sent was lost when the answer arrived | One at a time, in order. Test |
| 474 | `KeyboardDirection` · a key let go while writing | Found the same way: opening the chat with a direction held left the player walking, as the key's release was ignored | A release always counts. Test |
| 475 | Assets · a mirror that does not answer | Found the same way: a mirror that took the request and sent nothing left the game loading for ever | 15 s, then the next mirror. Test |
| 476 | Native · C# and C | Found reading the native code: in C#, the garbage collector could free an object during its last call; `m2p_seed_from` and `m2p_hash_state` answered 0 for text that is not JSON, as if it were a result, and a state that was not UTF-8 was left out of an attempt without a word | C# holds its objects with `SafeHandle` and throws; in C, `m2p_last_error` tells a real 0 from an error, and that state is refused. Test |
| 477 | Node hub · signals after a restart | Found making the edge hub one: signals were numbered from 1 again after a restart, so a player that was already polling asked for those after a number the hub had not reached, and got none until it did: new links did not open | Numbered from the time the hub starts. Test |
| 478 | Both hubs · work that grew with the room and with the accounts | Found measuring how many players one hub holds: the Node hub looked at everybody in the room on each request (with 5,000 players in one world, 79 % of a core; at 31 % without it); the PHP hub sorted the whole room to give its last 50, and for each receipt read every account to see whether its player was a guest | The Node hub stops at the first that has not expired, and MariaDB reads each from its index: the last 50, and that account. Test (Node); measured (PHP) |
| 479 | Client · shared things in a big room | Found measuring bots the players move: in a room over 16 seats, players who did not see each other kept a copy each of every shared thing (4 people on a wide map: all 36 bots with more than one leader), because who keeps a thing was only told to whoever was in sight | It is told to the neighbours the room links by areas as well, seen or not, and each tells the next: one of each thing in the whole room. Test |
