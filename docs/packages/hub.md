# @mesh2play/hub

The minimal, optional server: HTTP contract (`/v1`), typed client, reference implementation and conformance suite. A game imports the client from `@mesh2play/hub`; whoever runs a hub, the hub itself and its tools from `@mesh2play/hub/server` (so no player downloads it). The PHP edition for shared hosting lives in `hub-php/`. Read [The hub](/guide/hub) for installation and the full endpoint list.

```bash
npm i @mesh2play/hub
```

## Client

```ts
import { HubClient, HubError } from '@mesh2play/hub';

const hub = new HubClient({ url: 'https://api.mygame.com' });
await hub.login('ana@mail.com', 'a-good-password');   // stores the token
await hub.registerKey(device.secretKey, device.publicKey);
try {
  await hub.save(3, data);
} catch (e) {
  if (e instanceof HubError && e.code === 'conflict') reloadAndMerge();
}
```

### The hub's time

A device's own clock can be wrong by seconds or by days (players change it to skip a wait). `HubClock` gives every device the hub's time: `sync()` asks the hub a few times and keeps the fastest answer, and from then on the clock moves with the device's monotonic clock, which changing the date does not touch.

```ts
import { HubClock } from '@mesh2play/hub';

const clock = new HubClock(hub);
await clock.sync();                        // when the game starts (and every few minutes)
clock.now();                               // ms since 1970, the same on every device (± clock.uncertainty)
if (calendar.isOn('double_xp', clock.now())) exp *= 2;
```

Use it for world events, daily resets, countdowns, the start of a match: anything that must happen at the same moment on every screen. See it in [World events on the hub's time](/examples/concepts/events).

## Reference hub

Runs anywhere `fetch`-style handlers run (Node, Bun, Deno, Workers):

```ts
import { createHub, toNodeHandler, withClientIp } from '@mesh2play/hub/server';
import { createServer } from 'node:http';

const hub = createHub({ secret: process.env.HUB_SECRET!, adminToken: process.env.ADMIN_TOKEN, allowedOrigins: ['https://mygame.com'] });
createServer(toNodeHandler(hub.fetch)).listen(8080);
```

On a public server, give each request 30 s to arrive (`server.requestTimeout = 30_000; server.headersTimeout = 10_000`, as `examples/server/dev-hub.ts` does): Node waits 5 minutes by default, and a client sending one byte at a time holds memory all that time.

Elsewhere, tell the hub each client's address (it rate-limits by address; without one every client shares one limit):

```ts
// Bun
Bun.serve({ port: 8080, fetch: (req, server) => hub.fetch(withClientIp(req, server.requestIP(req)?.address)) });
// Deno
Deno.serve({ port: 8080 }, (req, info) => hub.fetch(withClientIp(req, info.remoteAddr.hostname)));
```

Bun and Deno are tested like Node: the conformance suite, the hostile-input suites, the storms and the fuzzers pass on both.

**Cloudflare Workers:** not `export default { fetch: hub.fetch }`. Cloudflare runs a Worker in many isolates at once and stops them when it likes, and the hub keeps its state in memory: each isolate would have its own accounts and rooms, and forget them. Put the hub in one Durable Object, which saves a snapshot to its storage: `examples/server/cloudflare-worker.ts` does it (with `trustProxyHeaders: true`, since Cloudflare sets `cf-connecting-ip`, and the `wrangler.toml` to use). Tested in workerd (Miniflare): the conformance suite passes, and an account made before a restart can still log in after it. One Durable Object serves every request from one region: fine for small games.

State is in memory and survives restarts through `hub.snapshot()` / `createHub({ restore })` (see [Keeping data](/guide/hub#keeping-data-node-persistence-and-ledger-archiving)). Use it for development, tests and small deployments; large games use the PHP hub with a database.

## Conformance suite

```ts
import { runConformance } from '@mesh2play/hub/server';
const results = await runConformance({ client: () => new HubClient({ url }), adminToken });
```

About a hundred checks, the same for every hub: accounts and keys, signalling, rooms with seats, saves, receipts and audits, the economy and undoing it, reports, verdicts and appeals, sealed loot, friends, guilds, messages, guests, staff and privacy. Each part your hub has is turned on with its option (`ConformanceOptions`).

## Receipt batches and edge hubs

```ts
await hub.submitBatch({ receipts, signatures, members });   // signatures from signBatch
const edgeUrl = pickEdge(room, edgeUrls);                    // rendezvous hashing
const edge = await hub.edge(edgeUrl);                        // ticket renewed on 401
createHub({ secret, edgeOnly: true });                       // an edge hub: health + signalling only
```

`HubClientOptions.refreshToken` lets any client renew its token once on `401` and retry. `timeoutMs` (default 30 s; long polls get their wait on top) ends a request the hub never answers with `HubError('timeout')`.

## Worlds and ledger

```ts
await hub.worlds();                              // { worlds: [{ id, name, region, capacity, online, full }] }
await hub.ledger({ player, after, limit });      // { entries: [{ seq, id, receipt }], cursor }
createHub({ secret, worlds: [{ id: 'eu1', name: 'Europe 1', region: 'eu', capacity: 5000 }] });
```

## Economy

```ts
await hub.assets(account?);                       // { balances, items }
await hub.shop(); await hub.buy(sku);
await hub.offerTrade({ to, give, get, ttlMs }); await hub.acceptTrade(id); await hub.cancelTrade(id); await hub.trades();
await hub.sell(uid, { currency, amount }); await hub.market({ kind }); await hub.buyListing(id); await hub.cancelListing(id);
await hub.contents(containerUid); await hub.setContents(containerUid, version, entries);   // houses, cars, bases, chests…
await hub.store(); await hub.checkout(productId, 'stripe'); await hub.orders();          // real-money store
await hub.adminGrant(adminToken, accountId, { add, items, entitle });
createHub({ secret, catalog: [...], marketFeeBp: 500, tradeTtlMs: 600_000, store: { products, stripe, webhookSecret } });
```

Final `grant` / `consume` / `modify` receipts update balances, items, attributes and entitlements automatically. See the recipes Trading and market, Building, housing and upgrades, and Real-money store.

## Social and world services

| Need | `HubClient` | Recipe |
|---|---|---|
| Characters | `characters`, `createCharacter`, `renameCharacter`, `deleteCharacter`, `loadCharacter`, `saveCharacter` | [Characters](/recipes/characters) |
| Matchmaking | `findMatch`, `matchStatus`, `matchRoom`, `cancelMatch` | [Matchmaking](/recipes/matchmaking) |
| Parties | `createParty`, `party`, `inviteToParty`, `joinParty`, `leaveParty`, `kickFromParty`, `promoteInParty` | [Matchmaking](/recipes/matchmaking#parties) |
| Rooms with friends | `invite`, `invites`, `dismissInvite` | [Rooms with friends](/recipes/rooms) |
| Messages | `sendMessage`, `sendGuildMessage`, `sendPartyMessage`, `sendChannelMessage`, `messages` | [Chat](/recipes/chat) |
| A world that stays | `sharedGet`, `sharedPut`, `sharedList` | [A persistent shared world](/recipes/shared-world) |
| Operator | `adminMe`, `adminAccount`, `adminTrust`, `adminBan`, `adminGrant`, `adminUndo`, `adminRestore`, `adminFlags`, `adminOnline` | [The hub](/guide/hub) |
| News, events and settings | `publications`, `claimGift`, `claimedGifts`; `adminPublish`, `adminWithdraw`, `adminPublications` | [Running the game](/guide/operations#news-events-and-settings) |
| Reports, verdicts and appeals | `report`, `verdicts`, `bans`; `adminReports`, `adminVerdict`, `adminVerdicts`, `adminAppeal` | [The hub](/guide/hub#reports-verdicts-and-appeals) |

## Accounts on a server of your own

Sign-up, email and password, Google sign-in and sessions for a server of your own, with no hub: any framework (Express, Fastify, Hono, Cloudflare Workers…). The hub does all of it by itself: a game with a hub does not need this.

### AuthService

```ts
import { AuthService, MemoryAccountStore } from '@mesh2play/hub/server';

const auth = new AuthService({
  store: new MemoryAccountStore(),            // your implementation in production
  sessionSecret: process.env.SESSION_SECRET!, // ≥ 32 characters
  googleClientId: process.env.GOOGLE_CLIENT_ID,
});

await auth.register(email, password);     // { ok, account, token } | { ok: false, error }
await auth.login(email, password);
await auth.loginWithGoogle(credential);   // ID token from the Google button
await auth.authenticate(token);           // Account | null
await auth.revokeAllSessions(accountId);  // log out everywhere
await auth.changePassword(id, current, next);
```

Stable error codes to translate on the client: `invalid_email`, `too_short`, `too_long`, `too_common`, `email_taken`, `invalid_credentials`, `locked` (with `retryAfterMs`), `banned`, `google_disabled`, `google_invalid`.

### Built-in security

- **bcrypt** cost 12; passwords over 72 bytes (bcrypt's limit) and very common ones are rejected.
- **No account enumeration**: login takes the same time and answers the same whether or not the email exists.
- **Escalating lockout** after 5 failures: 1 min, 2, 4… (`LoginThrottle`).
- **Google** tokens verified against Google's public keys, audience and issuer.
- **No automatic merge** of a Google account into an existing email account (prevents takeovers).
- **Revocation** through `sessionVersion`.

### Cookies and CSRF

```ts
res.setHeader('Set-Cookie', sessionCookie('sid', token, { secure: true, maxAgeSeconds: auth.sessions.ttlSeconds }));
const sid = readCookie(req.headers.cookie, 'sid');
res.setHeader('Set-Cookie', clearCookie('sid', true));   // logout
if (!isAllowedOrigin(req.headers.origin, ['https://mygame.com'])) return res.status(403);
```

### Google button on the client

```html
<script src="https://accounts.google.com/gsi/client" async></script>
<div id="g_id_onload" data-client_id="YOUR_CLIENT_ID" data-callback="onGoogle"></div>
<div class="g_id_signin"></div>
<script>
  function onGoogle(r) {
    fetch('/api/auth/google', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ credential: r.credential }) });
  }
</script>
```

Create the Client ID in Google Cloud Console → APIs & Services → Credentials → OAuth client ID (web application), and add your domain as an authorised origin.

### Your database

Implement `AccountStore` (5 methods). PostgreSQL example:

```sql
CREATE TABLE accounts (
  id UUID PRIMARY KEY, email TEXT UNIQUE, password_hash TEXT, google_sub TEXT UNIQUE,
  session_version INT NOT NULL DEFAULT 0, banned BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

`create` must return `null` when the unique constraint fires (Postgres code `23505`).

## Other helpers

| Export | What it is for |
|---|---|
| `HUB_API_VERSION` | API version, the route prefix (`/v1`). |
| `keyProof(accountId)` | Message a device signs to prove it owns the key it registers. |
| `Receipt`, `ReceiptSignature` | Types of a Proof-of-Play receipt and of a signature on it (re-exported from `@mesh2play/proof`). |
| `DEFAULT_STAFF_ROLES` | Default staff roles (`admin`, `gm`, `moderator`) and what each may do; pass your own as `staffRoles`. |
| `verifyBans(hubKey, list)`, `bannedBy(list, key, now)`, `banMark(key)` | Whether a list of who may not play (`hub.bans()`) was signed by the hub, whoever brought it; whether a key is on it; and how a key is written there. `World` does all of it. |
| `Published` | What the staff published, on a screen: takes the hub's document (from the hub or from another player), checks it, and gives the news, notices, events and settings for this player, each at its time. `World` keeps one (`world.published`). |
| `verifyPublications(hubKey, doc)`, `isFor(publication, reader)`, `textIn(texts, language)`, `PUBLICATION_RULES` | Its parts: whether the hub signed the document, whether a publication is for a player, its text in a language; and the limits, shared with the PHP hub. |
| `verifyDraw(hubKey, draw, thing, now)`, `WITNESS_RULES` | Whether the hub drew these [witnesses](/guide/how-it-works#who-watches-the-committee) for that thing (`hub.drawWitnesses(room, thing)`), and their limits, shared with the PHP hub. `World` does all of it. |
| `JUSTICE_RULES` | Limits of reports, verdicts and appeals (how many are kept, characters, how long a signed appeal is valid), shared with the PHP hub. |
| `ECONOMY_RULES` | Validation patterns and limits of the economy (currency and item ids, attribute size, auction times), shared with the PHP hub. |
| `verifyStripeSignature(header, body, secret, now)`, `hmacHex` | Check a Stripe webhook signature (HMAC-SHA256 with a time window). |
| `GooglePlay`, `verifyAppleTransaction(jws, options)`, `verifyAppleJws`, `APPLE_ROOT_G3_SHA256` | In `@mesh2play/hub/iap`: the checks of a purchase in the App Store or Google Play, for a store of your own. The hub does them by itself (see [Real-money store](/recipes/store)). |
| `IapOptions`, `AppleIapOptions`, `GoogleIapOptions`, `VerifiedPurchase` | Configuration and result of in-app purchase checks (App Store, Google Play). |
| `hashPassword(pw)` / `verifyPassword(pw, hash)` | bcrypt hash and constant-time check, for your own login flow outside `AuthService`. |
| `checkPasswordPolicy(pw, min?)` | Returns why a password is rejected (`too_short`, `too_long`, `too_common`) or `null`. |
| `SessionTokens` | Signed, expiring session tokens: `issue(accountId, sessionVersion)` and `verify(token)` (`null` if invalid). |
| `verifyGoogleIdToken(token, clientId)` | Checks a Google Sign-In ID token and returns the identity, or `null`. |

[Full API →](/api/)
