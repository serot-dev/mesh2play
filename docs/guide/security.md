---
description: "Security and anti-cheat in Mesh2Play: what is protected and how, DDoS and abuse, players' IP addresses, and a production checklist."
---
# Security & anti-cheat

Golden rule: **everything that comes from a client is hostile**.

## What Mesh2Play protects and how

| Attack | Defence | Piece |
|---|---|---|
| Inventing gold or items | Clients send intents, never results | Design + `MessageRouter` |
| Speed hacks / teleporting | The authority decides movement pace by ticks | your ECS systems |
| State-injection (HP, position) in P2P matches | Everyone re-simulates from inputs; injected state is overwritten | `RollbackSession`, `InputRelay` |
| Malformed or huge messages | Zod validation + size caps + framing limits | `MessageRouter`, transports, `FrameReader` |
| Spam / flooding | Per-connection token bucket, strikes, auto-kick | `TokenBucket`, `MessageRouter` |
| Item duplication | All-or-nothing operations, `uid` per item | `Inventory` |
| Session theft via XSS | `HttpOnly` + `SameSite=Lax` cookie | `sessionCookie` |
| CSRF / cross-site WebSocket hijacking | `Origin` check | `isAllowedOrigin`, `allowedOrigins` |
| Unauthenticated UDP connections | HMAC tickets, 30 s expiry, single use | `TicketIssuer` |
| Password brute force | bcrypt (cost 12) + escalating lockout | `AuthService`, `LoginThrottle` |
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
| Reputation farming, or taking somebody's with false reports | One opinion for each account and node, of accounts with standing; what is said against a player takes nothing, only a verdict of the staff, which it may appeal | [`/v1/reports`](/guide/hub#reports-verdicts-and-appeals) |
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
4. **The hub finds the attacker.** The hub remembers which account signalled which player, for 10 minutes, with no addresses. A player that detects a flood calls `hub.reportAttacked(myKey)`. When three players, reported by three different accounts with standing, were all signalled by the same account, the hub flags it as `ddos_suspect` in `/admin/flags`, for the operator to review and ban (with edge hubs, in the `/admin/flags` of the edge that carried the signalling). Fresh accounts' reports are ignored, so nobody can frame another player.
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

- [ ] Edge hubs configured with the anchor hub's URL (`home_url` / `homeUrl`), so bans reach them within ~10 s.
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
