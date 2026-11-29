# SDK quick start

`@mesh2play/sdk` is the single entry point: accounts, device keys, saves, sealed loot, offline attempt chains and the mode ladder, wired with safe defaults. Everything it does is also available piece by piece in the other packages.

```bash
npm i @mesh2play/sdk
```

```ts
import { Mesh2Play } from '@mesh2play/sdk';

const game = await Mesh2Play.create({
  hubUrl: 'https://api.mygame.com', // omit for a fully offline game
  store: localStorage,              // session, device key and offline log
});

if (!game.account) await game.login('ana@mail.com', 'a-good-password');
// Google: await game.loginWithGoogle(response.credential);

const { version, data } = await game.load();
await game.save(version, { ...data, gold: 120 });

const rng = await game.loot('chest:forest:17');   // same result on every retry…
await game.claimLoot('chest:forest:17');           // …until claimed
await game.record(tick, { attack: 42 });          // while solo/offline
await game.sync();                                 // replay detection on return

game.observe({ players, eligibleHosts }, now);     // mode ladder
game.mode;                                         // { mode: 'tribunal' | 'mixed' | 'hub' | 'solo' | 'offline', … }
```

**Several games on one origin** (itch.io serves every HTML game from the same one): each keeps its data under its own prefix. The first game there keeps `m2p`; a game with another hub gets `m2p@<hub host>` and says so in the console, so neither logs the other out or sends the other's offline log to its hub. Pass `namespace` to choose the prefix yourself, and pass `namespace: 'm2p'` if you move your hub to a new address.

## Sessions that last, and coming back online

- **The session renews itself.** Every time the game starts with a saved session, and once a day while it stays open, the SDK renews it (`POST /v1/auth/renew`). A player who plays every few days is never asked for the password again; a session unused for its whole lifetime (7 days by default) still expires, and `logoutEverywhere()` or a password change end it at once.
- **Started without network?** The game plays offline with the saved session (`game.account` is `null`, loot and actions go to the offline log). When the network is back, call `game.reconnect()` (e.g. on the browser's `online` event); `game.sync()` calls it for you.

- **Two tabs of the same game.** Only one tab records the offline log at a time (`record()` and offline `loot()` in the other one throw "being played … in another tab"; show "the game is open in another window"). The lock lapses 15 s after that tab's last action. Two tabs playing offline at once look, to the hub, exactly like a player replaying a fight in two windows, so without this an honest player was flagged.

```ts
window.addEventListener('online', async () => {
  if (await game.reconnect()) await game.sync(); // the offline session goes up, checked for replays
});
```

## Maintenance, notices and new versions

`HubSignaler`'s `onStatus` tells a running game about maintenance, a notice for everyone or a new client version; `needsUpdate(GAME_VERSION, status.clientVersion)` says whether to offer a reload. During maintenance the session is kept (a `503 maintenance` never logs the player out), so the game comes back by itself. See [Running the game](/guide/operations).

## Assets with integrity

Build a content-addressed manifest at build time, serve the files from a CDN with `Cache-Control: immutable`, and load them with integrity checks and mirror fallback:

```ts
import { buildManifest, AssetLoader } from '@mesh2play/sdk';

// build step (Node)
const manifest = buildManifest('1.4.0', { 'sprites/hero.webp': bytes, /* … */ });

// game
const assets = new AssetLoader({ manifest, bases: ['https://cdn.mygame.com', 'https://mygame.com/assets'] });
const hero = await assets.load('sprites/hero.webp'); // rejects tampered files, tries the next mirror
```

Thousands of players downloading at launch hit the CDN, never the hub.
