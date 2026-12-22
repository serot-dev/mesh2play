# @mesh2play/mesh

The player mesh runtime: direct links and relays, signalling through the hub, who is near in an open world, trees many follow, netplay and chat. Read The player mesh and The open world for the concepts.

```bash
npm i @mesh2play/mesh
```

## PeerLinks and Weave

All direct connections of one player, and a way to every other player: directly, through a player linked with both, or through the hub. Messages through anyone else are sealed end to end.

```ts
const links = new PeerLinks({ signaler, me, rtc: { iceServers } });
const weave = new Weave({ links, signaler, me, member: (p) => inRoom.has(p) });
weave.send(peer, msg, { reliable: false }); weave.route(peer);
```

## Areas

Who is near in an open world, with no rooms or servers: each player links with those whose cells touch its own and those within sight.

```ts
const areas = new Areas({ me, links, contacts: () => worldPlayers });
areas.place({ x, y }, 300); areas.tick(); areas.audience();
```

## Topic and DualTopic

A tree for something many follow at once (a boss, a scoreboard, a document): what the root publishes goes down, signed; each player's total goes up and counts once. `DualTopic` sends through two trees, so a player that goes or lies is on one way of each player at most.

```ts
const boss = new DualTopic<BossState>({ me, name: 'boss:1', root: ownerId, links, sign, verify });
boss.onData(draw); boss.add(25); boss.onTotal((all, added) => {});
```

## Netplay

Rollback netcode over `PeerLinks`: online play that feels local.

```ts
const play = new Netplay({ links, me, players, sim, emptyInput, inputDelay: 2 });
play.tick(localInput);
```

## HubSignaler, Probe, SimNet, Chat

`HubSignaler` signals WebRTC over the hub's HTTP API with adaptive polling. `Probe` finds out, as SWIM does, whether linked players are still there. `SimNet` runs players on a simulated network that injects crashes, silent drops, splits, slow players and liars, the same way every time for a seed. `Chat` and `ChatInbox` carry text between players and from the hub.

## License

MIT

Docs: [English](https://serot-dev.github.io/mesh2play/packages/mesh) · [Español](https://serot-dev.github.io/mesh2play/es/packages/mesh) · [GitHub](https://github.com/serot-dev/mesh2play)

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
