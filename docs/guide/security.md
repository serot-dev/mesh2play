---
description: "Security in Mesh2Play: what is protected and how, what you have to do, good practices, DDoS, IP addresses and the checklist before going live."
---
# Security and good practices

Golden rule: **everything that comes from a client is hostile**.

<Drawing name="security" />

## What Mesh2Play protects and how

| Attack | Defence | Piece |
|---|---|---|
| Inventing gold or items | Clients send intents, never results | Design + `MessageRouter` |
| Speed hacks / teleporting | The authority decides movement pace by ticks | your ECS systems |
| State-injection (HP, position) in P2P matches | Everyone re-simulates from inputs; injected state is overwritten | `RollbackSession`, `InputRelay` |
| Malformed or huge messages | Zod validation + size caps + framing limits | `MessageRouter`, transports |
| Spam / flooding | Per-connection token bucket, strikes, auto-kick | `MessageRouter` |
| Item duplication | All-or-nothing operations, `uid` per item | `Inventory` |
| Session theft via XSS | `HttpOnly` + `SameSite=Lax` cookie | `sessionCookie` |
| CSRF / cross-site WebSocket hijacking | `Origin` check | `isAllowedOrigin`, `allowedOrigins` |
| Unauthenticated UDP connections | HMAC tickets, 30 s expiry, single use | `TicketIssuer` |
| Password brute force | bcrypt (cost 12) + escalating lockout | `AuthService` |
| Account enumeration | Same time and answer whether or not the email exists | `AuthService.login` |
| Account takeover via Google | No automatic merge by email | `loginWithGoogle` |
| Stolen sessions | Global revocation with `sessionVersion` | `revokeAllSessions` |
| Forged player actions in P2P | Every action signed with the player's key, sequence numbers | `signInput`, `InputLedger` |
| Rigged randomness | Sealed beacon values seed drops and hits | `HashChainBeacon`, `seedFrom` |
| A player that lies about a shared thing it leads | The others run every tick too: one that comes out otherwise, or an action nobody signed, and it is replaced at once | [`Committee`](/packages/verified#committee-a-shared-thing-kept-by-a-few) |
| A whole committee that agrees on a lie | What it may give an hour is limited; a witness the hub draws, an edge hub or judges for more; undone with all it caused once found | [Proof-of-Play](/guide/proof-of-play) |
| Bribing or attacking those that judge | Drawn in private: nobody knows who until they show their tickets | `sortitionTicket` |
| Sybil judges minting value (fresh alt accounts) | Judges need reputation or operator trust, distinct accounts, never the beneficiary | hub `decide` |
| Declaring a tiny value to skip audits | Value floor computed from what the receipt moves | `economyValues` |
| Lazy or colluding auditors | Auditors need standing, count once; `trustedAuditorsOnly` for operator-run auditors | hub audits |
| Reputation farming, or taking somebody's with false reports | One opinion for each account and node, of accounts with standing; what is said against a player takes nothing, only a verdict of the staff, which it may appeal | [`/v1/reports`](/guide/operations#reports-verdicts-and-appeals) |
| Double spending, duplicated items | Atomic conditional updates, escrow, reserved uids | economy |
| Flooding peers / connection exhaustion | Per-player budgets on what a relay passes on, fair turns at a committee's leader, link caps and filters, bounded input windows | `Topic` (`tell`), `Committee`, `PeerLinks`, `Netplay` |
| Forged payments | Signed webhooks (Stripe or HMAC), amount check, exactly-once fulfilment | store |
| Front-running a receipt with bad signatures | Rejected receipts are not remembered | hub receipts |
| A hostile auditor killing or passing receipts | Audits are votes; dissent must be outvoted | hub audits |
| Overflow / rounding tricks | Per-operation and balance caps, exact fees | economy |
| Several checkouts to dodge a purchase limit | Limit re-checked at fulfilment (`over_limit`) | store |
| Re-rolling loot by renaming boxes or not claiming | Stable box ids, one sealed roll until `claimLoot` | `/loot/reveal`, `/loot/claim` |
| Forged or suppressed messages down a tree | Only what the root signs is taken; two trees, so a relay that holds things back is on one way of each player at most | `Topic` (`sign`/`verify`), `DualTopic` |
| A relay forging totals on the way up | Each total is checked against its player's key at the root; the child it came from checks every total from then on; one that forges again is let go and refused for 10 minutes | `Topic.add` |
| A false leader for a shared thing | A crowd follows a leader only with a mandate signed by most of the committee before it | `MandateRoots`, `checkMandate` |
| Eclipse (Sybils take all your links) | A quarter of the slots is kept for links you open; a link not open after 20 s frees its slot | `PeerLinks({ reserveOutbound, openTimeoutMs })` |
| Faking a low ping to lead | Round trips measured by each player's own WebRTC stack; ranks use the median measured by players | `PeerLinks.stats`, `measuredRtt`, `rankByRtt` |
| Two committees for one boss, to split it | Committees that started apart meet through the crowd and become one; a leader that gives way signs it | `Committee.met`, `MandateRoots.onRival` |

## What the hub does by itself

- Prepared statements only; strict input validation; bodies of 64 KiB at most (512 KiB in batches of receipts and payment notices).
- Tokens are HMAC-signed and revoked instantly on ban (session version bump).
- Bcrypt passwords, constant-time login (no account enumeration), exponential lockout.
- Per-IP token bucket (APCu if available, database otherwise). Put Cloudflare (free plan) in front for volumetric DDoS and set `trusted_ip_headers => ['CF-Connecting-IP']`.
- Receipts are only accepted from **registered keys of non-banned accounts**; signatures verified with libsodium.
- Nobody can audit their own receipts or rate their own nodes.
- **Who may sign**: judges with reputation (`judge_min_reputation`, default 100) or keys the operator marked trusted (`POST /v1/admin/trust`), and, only if you allow it, players without either, up to `committee_value_per_hour` ([Proof-of-Play](/guide/proof-of-play#who-may-sign-and-how-much)). Each one is a different account and none is the beneficiary: three fresh accounts cannot mint gold.
- **Value floor**: an economy receipt is worth at least what it moves (currencies, items, entitlements, configurable with `economy_values`); declaring a tiny `value` cannot skip the audit.
- **Auditors need standing too** and count once each; with `trusted_auditors_only` only operator-run auditors can confirm valuable receipts (recommended: the hub cannot know whether an auditor really replayed the checkpoint).
- **Reputation** comes from accounts with standing only (`agree`, one opinion for each account and node, conferred from the operator's trusted nodes outward), so a crowd of fresh accounts cannot pump anyone. **Nothing said against a player takes any**: only a [verdict](/guide/operations#reports-verdicts-and-appeals) of the staff does.
- **Audits are votes**: every dissent must be outvoted (`confirmations − dissents ≥ requiredAudits` → final; the reverse by one more → disputed, for an admin to resolve with `POST /v1/admin/resolve`). One hostile auditor delays a receipt; it cannot kill or pass it.
- **Rejected receipts are not remembered** (only those your staff turned down): they leave nothing in the hub, and a copy submitted first with bad signatures cannot block the legitimate submission.
- **Exact arithmetic**: one operation moves at most 10¹² units, balances stay ≤ 2⁵³−1, fees are computed exactly; anything beyond is refused, never rounded.

## Good practices

The habits that keep a Mesh2Play game fast, fair and maintainable. Most are enforced by lint or tests; the rest are design rules.

### Determinism (the one rule you cannot break)

Everything that runs inside the simulation must give the same result on every device.

- **Randomness** only from `Rng` (seeded with `seedFrom`). `Math.random` is a lint error in simulation code.
- **No `Date.now()` / `performance.now()`** inside rules: use the tick number.
- **Integers only** for game values: damage, HP, gold, positions (`FixedPhysics` uses 1/256 of a tile). Percentages in basis points (`applyBp`, `chance(2500)` = 25%).
- **Stable iteration order**: iterate entities by id, never over object keys of unknown origin or `Set`s filled in network order.
- **Everything in the snapshot**: if it affects the next tick (including `Rng` state), it must be in `world.snapshot()`.
- Check it: run the same inputs twice and compare `world.hash()`; the [duel example](/examples/duel) does it.

### Trust nothing from a client

- Clients send **intents** ("move north", "cast fireball at 42"), never results ("I have 900 gold").
- Validate every message with a Zod schema in `MessageRouter`; limit sizes and rates.
- Value comes from **receipts** and is rebuilt from the **ledger** ([Economy you can trust](/guide/economy)). The cloud save is for settings.
- Loot uses **sealed seeds** (`game.loot`), offline play uses **attempt chains**.

### Structure your code

```
src/
  sim/        deterministic: components, systems, rules (no DOM, no network, no clock)
  net/        messages + schemas, PeerLinks / transports
  client/     rendering, input, UI, i18n
  hub/        only configuration — the hub never contains game logic
```

- Keep `sim/` importable from Node: edge hubs, bots, tests and replays run the same code.
- One schema file for all messages; version them (`{ v: 2, t: 'move', … }`).
- Content (items, monsters, skills) as data validated by `Registry` + Zod, not code.

### Test like the network is hostile

- Unit-test rules with fixed seeds.
- Run matches through `MemoryTransport` with latency and packet loss.
- Run your game's things on `SimNet` with hundreds of players, and crash, cut off, slow down and split them.
- Run the hub conformance suite against your deployed hub after every upgrade.

### Performance

- Simulate at 20–30 Hz, network at 10–20 Hz; render interpolated (`InterpolationBuffer`).
- Use the fast lane for positions, the reliable lane for events.
- Cap what each client receives (`AOIGrid`, `Replicator({ maxUpdates })`).
- Put idle monsters to sleep; in a crowd, let each player see its nearest closely and the rest as a crowd (`world.crowd()`, a tree's `map`) instead of sending everyone to everyone.

### Operations

- Secrets in environment/config files outside the web root; never in the repository.
- Backups of the hub database (and keep the `secret`: old tokens and loot seeds depend on it).
- Watch `GET /v1/admin/flags` (disputes, offline replays) and `GET /v1/admin/reports` (whom the players point at), look before you decide, and decide with a [verdict](/guide/operations#reports-verdicts-and-appeals): the player reads why and may appeal.
- Upgrade PHP and the hub regularly; the hub migrates its schema automatically.

## DDoS and abuse

Mesh2Play reduces the attack surface by design, but a public service still needs a shield. What is already in place, and what you must add:

| Layer | Built in | You add |
|---|---|---|
| Volumetric floods (UDP/TCP, Gbps) | — (no library can stop them) | **Cloudflare** (free plan is enough to start) or your host's DDoS protection in front of the hub, edges and website |
| HTTP floods on the hub | Token bucket per IPv4 address or IPv6 /64 (`rate_per_minute`, APCu or DB), 512 KiB body cap, the rate check runs before any other work | Cloudflare rate-limiting / WAF rules on `/v1/auth/*`; set `trusted_ip_headers` so limits use the real client IP |
| Login brute force | bcrypt, constant-time answers, exponential lockout per account | CAPTCHA (e.g. Turnstile) on sign-up if you see bots |
| Expensive requests | Batches capped (500 receipts), signal inbox capped (200 msgs, 2 min), payloads capped (16 KB signals, 64 KB saves) | Keep these limits; raise them only with measurements |
| Signalling spam | Only registered keys can signal; messages only to peers present in the room; sender identity stamped by the hub | Edge hubs per region spread the load |
| Attacks on players that keep shared things | A committee's next member takes over from the last confirmed tick (`leaseMs`) | Finding the attacker (free, below); a **TURN** relay with `privacy: 'relay'` hides IPs entirely |
| Single point of failure | Stateless hubs; edges need no database; players keep playing offline with attempt chains | Several hub instances behind a load balancer; database backups |

### Players' IP addresses at no cost

A direct connection always shows the sender's IP address; only a relay hides it, and a relay costs bandwidth or latency. Mesh2Play's default is to make knowing an address useless instead, which costs nothing:

1. **Few people learn it.** Only authenticated players present in the same room can signal a player, so an address reaches the players near it, not the internet.
2. **Nobody knows whom to hit.** No player runs the game for the others, and what they share changes hands.
3. **Hitting one achieves little.** Its own things stop; a shared thing it kept goes on with its committee's next member, whose address the attacker may not have.
4. **The hub finds the attacker.** The hub remembers which account signalled which player, for 10 minutes, with no addresses. A player that detects a flood calls `hub.reportAttacked(myKey)`. When three players, reported by three different accounts with standing, were all signalled by the same account, the hub flags it as `ddos_suspect` in `/admin/flags`, for the operator to review and ban (signals that went through another player, or stayed within one edge hub, are not among those the hub remembers). Fresh accounts' reports are ignored, so nobody can frame another player.
5. **A game can report it by itself.** `FloodWatch` (in `@mesh2play/weave`) trips when most peers lose half their packets for two seconds in a row; one peer on bad wifi never trips it. What this player leads needs nothing: a committee replaces a leader whose ticks come late.

```ts
const watch = new FloodWatch();
setInterval(() => {
  if (watch.sample(peerStats())) void hub.reportAttacked(myKey);
}, 1000);
```

For games where that is not enough, `privacy: 'relay'` with a TURN server hides addresses at the cost of the relay's bandwidth and a few milliseconds. Tested between two Chrome pages through coturn (`TURN=turn:127.0.0.1:3478 node examples/browser/e2e/run.mjs`): the link opens, and the address it uses is the relay's.

### Hub hardening checklist

- [ ] Cloudflare (or equivalent) proxy **on**; origin IP not published anywhere (DNS history, emails, other subdomains).
- [ ] `trusted_ip_headers => ['CF-Connecting-IP']` only when the hub is reachable **only** through Cloudflare (otherwise the header can be forged).
- [ ] Firewall the origin to Cloudflare's IP ranges if your hosting allows it.
- [ ] APCu enabled (rate limiting without database writes).
- [ ] `install.php` deleted; `src/`, `data/` and `config.php` not reachable from the web (the provided `.htaccess` does it).
- [ ] PHP 8.3 or newer (8.4 recommended) and regular updates.
- [ ] Monitor `/v1/health` and the error log; alert on spikes of `429` or `503`.

## Production checklist

- [ ] `SESSION_SECRET` and `TICKET_SECRET`: random, 32+ characters, in environment variables.
- [ ] HTTPS/WSS everywhere; cookies with `secure: true`.
- [ ] `allowedOrigins` with your exact domains.
- [ ] Security headers (CSP, HSTS). In Express, `helmet`.
- [ ] Rate limits on HTTP login/sign-up routes too, per IP.
- [ ] Render player text (chat, names) with `textContent`, never `innerHTML`.
- [ ] Database transactions for trades and every value movement.
- [ ] Audit log of rare items (uid, origin, owners).
- [ ] Automatic database backups.
- [ ] Privacy policy that explains data export/erasure (`/v1/me/export`, `DELETE /v1/me`) and what is kept for fraud/accounting.
- [ ] TURN relay if peers connect directly (IP privacy).

### Before going live

- [ ] Each edge hub with a secret of its own (`EDGE_SECRET`), never the hub's, and taken out of `edges` if it leaks.
- [ ] Long-poll signalling (`signal_wait_max`) only on a VPS or a dedicated edge, never on shared hosting.
- [ ] In-app purchases:
  - The app sets `appAccountToken` / `obfuscatedAccountId` to the account id.
  - Apple's server notifications point to `/v1/store/webhook/apple`.
  - The Google service account has only the Play permissions it needs.
- [ ] Ledger archiving scheduled (`bin/archive.php` from cron), with the archives backed up.
- [ ] Node hub: snapshot saved periodically (as in `dev-hub.ts`), or the PHP hub with a real database.
- [ ] `npm run load` against your staging hub, from several machines, at the player count you expect.
- [ ] Admin token rotated after setup, and kept out of the client and of the repository.

## What no library can do for you

- **Bots** that play through the legitimate client: detect patterns server-side (hours non-stop, identical paths…).
- **Information leaks**: whatever you send to a client, it can see. Send only what it needs (AOI does most of the work).
- **Logic bugs** in your game: cover economy rules with tests.

## Next

[The threat model](/guide/threat-model): who attacks, what each attack meets, and what is not covered.
