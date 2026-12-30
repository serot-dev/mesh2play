---
description: "Accounts with Mesh2Play: sign in, guests, sessions that renew, saves, several characters per account and coming back online."
---
# Accounts and characters

**You will have** people who sign in once and stay in, guests that try it with no email, a save that follows them to another device, and several characters if your game needs them. In an app, each one's profile.

<Drawing name="account" />

## The session

`Mesh2Play` is the player's session: account, device key, saves, sealed loot and what is played offline, wired with safe defaults. [`joinWorld`](/packages/mesh2play) makes one by itself from the hub's address; make your own to sign the player in first (`joinWorld({ hub: game, … })`), or for a game with no world.

```bash
npm i mesh2play
```

```ts
import { Mesh2Play } from 'mesh2play';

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
```

**Several games on one origin** (itch.io serves every HTML game from the same one): each keeps its data under its own prefix. The first game there keeps `m2p`; a game with another hub gets `m2p@<hub host>` and says so in the console, so neither logs the other out or sends the other's offline log to its hub. Pass `namespace` to choose the prefix yourself, and pass `namespace: 'm2p'` if you move your hub to a new address.

## Guests

With `guests` on, a player can press "play as a guest" and go online straight away, with no email: `game.playAsGuest()`. A guest does everything online that an account does — characters with unique names, rooms, matchmaking, friends, parties, messages — but **the hub keeps nothing it earns**: cloud saves, the economy (shop, trades, market, store), shared spaces, founding a guild and audits answer `403 guest`, and receipts naming a guest (by account id or key) are rejected, so a guest never reaches a leaderboard. The game keeps a guest's progress on the device.

```ts
await game.playAsGuest();                                   // 400 'guests_disabled' when the hub has them off
// … later, from the profile screen:
await game.upgrade('ana@mail.com', 'a-good-password');      // same account, same characters
// or, with Google sign-in: await game.upgradeWithGoogle(response.credential);
await game.save(0, localProgress);                          // now the hub keeps it
```

`upgrade` turns the guest into a full account (`409 not_guest` for an account that is not a guest's; `409 google_taken` when that Google user already has an account here: sign in with it instead). A guest unused for `ttlDays` (7 by default) is deleted with everything it had, and its character names are free again; one that keeps coming back is never deleted. New guests are limited per address and hour (`perIpPerHour`, 5 by default) and in total (`max`, `503 guests_full`).

## Sessions that last, and coming back online

- **The session renews itself.** Every time the game starts with a saved session, and once a day while it stays open, the game renews it (`POST /v1/auth/renew`). A player who plays every few days is never asked for the password again; a session unused for its whole lifetime (7 days by default) still expires, and `logoutEverywhere()` or a password change end it at once.
- **Started without network?** The game plays offline with the saved session (`game.account` is `null`, loot and actions go to the offline log). When the network is back, call `game.reconnect()` (e.g. on the browser's `online` event); `game.sync()` calls it for you.

- **Two tabs of the same game.** Only one tab records the offline log at a time (`record()` and offline `loot()` in the other one throw "being played … in another tab"; show "the game is open in another window"). The lock lapses 15 s after that tab's last action. Two tabs playing offline at once look, to the hub, exactly like a player replaying a fight in two windows, so without this an honest player was flagged.

```ts
window.addEventListener('online', async () => {
  if (await game.reconnect()) await game.sync(); // the offline session goes up, checked for replays
});
```

## Maintenance, notices and new versions

`world.on('status')` (or, without `joinWorld`, `HubSignaler`'s `onStatus`) tells a running game about maintenance or a new client version, and `world.published` what your staff publishes; `needsUpdate(GAME_VERSION, status.clientVersion)` says whether to offer a reload. During maintenance the session is kept (a `503 maintenance` never logs the player out), so the game comes back by itself. See [The panel and day to day](/guide/operations).

## Assets with integrity

Build a content-addressed manifest at build time, serve the files from a CDN with `Cache-Control: immutable`, and load them with integrity checks and mirror fallback:

```ts
import { buildManifest, AssetLoader } from 'mesh2play';

// build step (Node)
const manifest = buildManifest('1.4.0', { 'sprites/hero.webp': bytes, /* … */ });

// game
const assets = new AssetLoader({ manifest, bases: ['https://cdn.mygame.com', 'https://mygame.com/assets'] });
const hero = await assets.load('sprites/hero.webp'); // rejects tampered files, tries the next mirror
```

Thousands of players downloading at launch hit the CDN, never the hub.

## Characters

One account, several characters: each has its own name, unique on the hub, and its own save. The cap is yours to choose (`maxCharacters` in the Node hub, `max_characters` in the PHP hub; default 3, up to 100).

### 1. The character screen

```ts
const hub: HubClient = game.hub!;
const { characters, max } = await hub.characters();     // oldest first
ui.showSlots(characters, max);                          // e.g. "2 / 3"

try {
  const hero = await hub.createCharacter('Aragorn');
  ui.addSlot(hero);
} catch (e) {
  if (e instanceof HubError && e.code === 'name_taken') ui.error('That name is taken');
  else if (e instanceof HubError && e.code === 'limit_reached') ui.error('No free slot');
  else throw e;
}
```

The rules, the same in both hubs:

- A name is 3–24 letters, digits, spaces, `_` or `-`, in any alphabet, but Latin, Greek and Cyrillic are not mixed in one name ("Аdmin" with a Cyrillic А would pass for "Admin"); this rule holds for guild names too. A letter may carry up to 3 combining marks, which Hindi, Bengali, Tamil or Arabic names need (निखिल, محمّد), but not a Latin, Greek or Cyrillic one: those have precomposed forms, and `HubClient` sends names in that form (NFC), so "José" typed with a separate accent is the usual "José". Names are unique on the whole hub, ignoring case in any alphabet: once "Aragorn" exists, nobody can make "ARAGORN", nor "élène" after "ÉLÈNE". "José" and "Jose" are different names.
- `renameCharacter(id, name)` follows the same rules. A change of case only ("aragorn" → "Aragorn") always works.
- `deleteCharacter(id)` deletes the character and its save, and frees its name and its slot.
- Characters are in the player's data export and are erased with the account.

### 2. Playing as a character

Each character has its own save, with the same versions as the account save (`load`/`save`):

```ts
const hub: HubClient = game.hub!;
const { version, data } = await hub.loadCharacter<{ level: number; zone: string }>(hero.id);
world.enter(data ?? { level: 1, zone: 'start' });

let v = version;
async function persist() {
  v = (await hub.saveCharacter(hero.id, v, world.progress())).version; // 409 `conflict`: another device saved first
}
```

Another account asking for this character's save gets `not_found`.

### What stays with the account

What the hub keeps for an account is shared by its characters: friends, guild, party, messages, gold and items (receipts), store purchases. That is like a bank shared by every character on the account. If your game binds things to one character, do it on top:

- **Items:** put the character id in the item's attributes (`attrs: { character: hero.id }`) when your game gives it, and show each character only its own. The hub does not enforce this: the items still belong to the account.
- **Guild or party per character:** let the player pick which character speaks for them. Use its name in your UI and in chat lines (`text: '[Aragorn] ready'`), or keep a `player:<id>` shared space that maps characters to guilds.
- **Names in the world:** peers show the character name your game sends in its own messages. To look it up later, keep it in your own shared space (`player:<account>`), which only the player can write.

### Why characters and not several accounts

A cap on accounts per person cannot be enforced: a new email is a new account. A cap on characters per account can be, and it keeps one login, one friends list and one data export per person.

## Try it

<Demo src="/demos/concepts/save.html" title="Save, and go on elsewhere" code="examples/concepts/save/main.ts" />

## If something fails, and what next

- `invalid_credentials`, `unauthorized`: see [the errors](/packages/hub-api#errors).
- Next: [what lasts and is shared](/guide/shared-world), [economy](/guide/economy).
