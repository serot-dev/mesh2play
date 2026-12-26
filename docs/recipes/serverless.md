---
description: "Online games without a server: offline play, two players by copy/paste code, or a tiny hub on low-cost hosting."
---
# Games without a server

"Serverless" can mean three different things. Mesh2Play supports all of them with the same game code.

## 1. Fully offline

No network at all: single-player, or local multiplayer on one device.

```ts
const game = await Mesh2Play.create({ store: localStorage });   // no hubUrl
const rng = await game.loot('chest:1');                          // chained into the local attempt log
```

If you add a hub later, `game.sync()` uploads the attempt chain and replayed sessions are flagged.

## 2. Two players, zero infrastructure

WebRTC needs the two browsers to exchange a few messages before they connect. `ManualSignaler` turns them into a short code that players pass by copy/paste, QR code or chat. No hosting, no accounts — ideal for jams, LAN parties or playing with a friend.

```ts
import { ManualSignaler, RtcPeer } from '@mesh2play/weave';
import { RollbackSession } from '@mesh2play/verified';

// The one that invites
const sig = new ManualSignaler('ana');
const peer = new RtcPeer({ signaler: sig, remote: 'ben', initiator: true, iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
await sig.settled();
showCode(sig.export());            // "m2p1.eyJ0Ijoi…"
sig.import(await askForReply());   // the guest's code

// Guest
const sig = new ManualSignaler('ben');
const peer = new RtcPeer({ signaler: sig, remote: 'ana', initiator: false, iceServers });
sig.import(await askForCode());
await sig.settled();
showCode(sig.export());

// Both: plug the channel into a rollback session (see the playable duel example)
```

Tested with real WebRTC in CI. Behind strict NATs a TURN server is needed. On the same Wi-Fi it usually works, but not always: some routers do not let two devices on them connect to each other.

## 3. Online with a tiny hub

For matchmaking, accounts and anti-cheat you need *something* reachable — but not a game server. The [hub](/guide/hub) is a PHP folder you upload to any shared hosting (a few € a month), or `createHub` on Node. It never runs your game: players do.

```ts
const game = await Mesh2Play.create({ hubUrl: 'https://api.mygame.com', store: localStorage });
await game.login(email, password);
const signaler = new HubSignaler({ hub: game.hub!, room: 'global:lobby', peer: (await game.deviceKey()).publicKey });
```
