# The open world

One world for the whole game, with no rooms and no sectors: each player sees what is near it, and its device's work depends on what it sees, not on how many play. A shooter, an MMO, a social space.

```ts
type Hero = { x: number; y: number };
const hero = own<Hero, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0 }),
  step: (h, i) => ({ x: h.x + i.dx, y: h.y + i.dy }),
  position: (h) => h, // where it is: the open world needs it
});
const world = await joinWorld({ hub, game: { id: 'arena', version: '1' }, things: { hero }, sight: 300 });
for (const h of world.view<Hero>('hero').values()) draw(h.state); // this player and those in sight
```

A player not in a room is in the open world when its `own` kind has `position` and the game gives a `sight` (in the same units). A 3D game passes its ground's two axes as `x` and `y`.

## How players find each other

- **Cells.** Each player is a point, and the map splits by itself into cells around the players (Voronoi). Each one links only with the players whose cells touch its own and those within sight, a little beyond it so the link is open before they come into sight. A crowded spot just has small cells: nobody hosts anything.
- **Introductions.** A neighbour that sees someone come near introduces it, the nearest to you first. Knowing your cell's neighbours is enough to learn who enters your area.
- **A way in.** The hub's room `w:<game>` lists who is in the open world (not where). A newcomer asks one of them, the nearest on the Netmap; the question goes on to whoever is nearer the newcomer's place until no one is, and that player welcomes it with the players around.
- **Places with speed.** Each player's place goes to its neighbours with its speed; they guess where it is from both, and a new one goes when the guess is off by a twentieth of the sight. Walking straight costs one message a second.
- **Links through the mesh.** A new link is signalled through a player already linked to both, sealed: a few round trips, not the hub's polls ([Weave](/guide/weave#links-opened-through-the-mesh)). In the arena, 87 % of the links open this way, 98 % in a crowd.

The [arena example](https://github.com/serot-dev/mesh2play/blob/main/examples/arena/run.ts) runs players on a simulated network (60 ± 20 ms, 2 % lost), with the map as crowded whatever their number:

| Players | Links per player | Messages per player per second | Pairs in sight not seen |
|---|---|---|---|
| 60 | 11 | 37 | 0 |
| 200 | 12 | 36 | 0 |

```bash
npx tsx examples/arena/run.ts 200
```

## Crowds

In a crowd each player sees only its nearest 16 (10 on phones, `crowd` in `joinWorld`), plus whoever it focuses and whoever it shot or was shot by in the last 5 s, and each one tells its neighbours whom it sees: a player's states go only to those. Twice a second its neighbours also tell it where the players they see are now (the crowd's digests, below), so among hundreds it knows in time which are nearest. In the arena's crowd (`npx tsx examples/arena/run.ts 500 crowd`: everyone in a square smaller than their sight, walking and shooting):

| Players together | Links per player | Seen closely | More in the crowd | Messages per player per second | Of its 10 nearest, not seen for 2 s |
|---|---|---|---|---|---|
| 80 | 39 | 17 | 12 | 245 | none |
| 200 | 47 | 19 | 33 | 240 | none |
| 300 | 49 | 20 | 42 | 247 | none |
| 500 | 45 | 20 | 48 | 223 | 0.5 % |
| 1000 | 40 | 19 | 52 | 201 | 1.4 % |

A player's work stays the same with 80 or 1000 around it. Beyond the 70 or so it sees one by one, a tree's map shows the rest ([below](#something-many-follow-a-boss-a-scoreboard-a-document)).

## Seeing the whole crowd

Beyond the few it sees closely, a player sees the rest of the crowd through its neighbours: twice a second each player tells the nearest players that see it where the players it sees are, how fast they move and what the game shows of them from afar (`far` in the kind: a team, a look, health). Only what it sees first hand, from the owners, never what it was told. `world.crowd()` gives them, moved on by their speed between two tellings; draw them lighter.

```ts
type Fighter = { x: number; y: number; team: number; hp: number };
const fighter = own<Fighter, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, team: 1, hp: 100 }),
  step: (f, i) => ({ ...f, x: f.x + i.dx, y: f.y + i.dy }),
  position: (f) => f,
  far: (f) => ({ team: f.team, hp: f.hp }), // what players far away see of it
});
for (const c of world.crowd().values()) drawFar(c.place, c.look);
```

What the neighbours tell can be wrong (one may lie): nothing it tells counts for anything, and a player looked at comes near within half a second and is then told by its owner.

## Acting on many

- `world.affect(player, …)` on one of the crowd: the neighbour that sees it carries the action. It is signed with this device's key, so nobody can change it or make one up on the way, and its owner applies it with its rules as always.
- `world.affectArea({ x, y }, radius, 'blast', data)`: every thing inside at this tick is hit once, the caster's own too. It reaches the players that see the caster, and each of them carries it once more to its neighbours inside the area, signed as well. Each owner checks where its thing was at the blast's tick (`action.seen`), not where it is when the blast arrives.

## Full rate for what matters

- A player's states go to whoever sees it (each with its own sight: a scope makes it longer, `world.sight(900)`).
- At full rate only to those that look at it: their 6 nearest, their `focus(players)` (whom they aim at, their team), and whoever they dealt with in the last 5 s. The rest get each thing every 200 ms, guessed in between. A hit's result and a thing appearing go to all at once.
- A player that goes out of sight is gone from the screen at once (`on('leave')` says `far`), not drawn as an Echo.

## Shots fair to both

A shot (`affect`) goes to its target alone, with the tick at which the shooter's screen showed it (`action.seen`). The target keeps its last 250 ms (`rewind`) and checks the shot against where it was then: `ctx.at(action.seen)`.

```ts
type Fighter = { x: number; y: number; hp: number };
const fighter = own<Fighter, { dx: number; dy: number }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, hp: 100 }),
  step: (f, i) => ({ ...f, x: f.x + i.dx, y: f.y + i.dy }),
  position: (f) => f,
  affect: (f, a, ctx) => {
    const then = a.seen === undefined ? undefined : ctx.at(a.seen); // undefined: older than rewind
    const aim = a.data as { x: number; y: number };
    return then && Math.hypot(then.x - aim.x, then.y - aim.y) < 4 ? { ...f, hp: f.hp - 10 } : f;
  },
});
```

In the arena, 93 to 99 % of the shots aimed at what the shooter saw land this way (the rest were aimed while the target's picture was still smoothing a turn); checked against where the target is when the shot arrives, 2 to 4 % would.

## What each player may see

Whoever sees a player gets its states, unless the game says otherwise. A game that hides players (walls, fog, invisibility, a hand of cards) gives the kind `visibleTo`, and each owner sends its thing only to those it returns `true` for. `'far'` gives a viewer only the thing's `far` look at a rough place, in `world.crowd()`: a warm shape through a wall, a blip on a radar.

```ts
type Soldier = { x: number; y: number; thermal: boolean };
const soldier = own<Soldier, { dx: number; dy: number; thermal?: boolean }>({
  idle: { dx: 0, dy: 0 },
  spawn: () => ({ x: 0, y: 0, thermal: false }),
  step: (s, i) => ({ x: s.x + i.dx, y: s.y + i.dy, thermal: i.thermal ?? s.thermal }),
  position: (s) => s,
  far: () => 'warm', // all a scope shows through a wall
  eyes: (s) => ({ thermal: s.thermal }), // what this player sees with, told to the others
  visibleTo: (s, viewer) => {
    if (!viewer.place) return false;
    if (inView(s, viewer.place, viewer.spread + SPEED * 0.2)) return true; // the game's own walls and fog
    return (viewer.eyes as { thermal?: boolean } | undefined)?.thermal ? 'far' : false;
  },
});
const world = await joinWorld({ hub, game: { id: 'ops', version: '1' }, things: { soldier }, sight: 300 });
```

- **Rough places.** With `visibleTo` in a kind, players tell the others their place only to a grid (`grain` in `joinWorld`, default a tenth of `sight`), with no speed, as soon as they enter another cell. `viewer.place` is that rough place; the viewer is within `viewer.spread` of it (half a cell's diagonal), give or take what it walks in about 0.2 s: a rule that leans to showing counts both in, as `inView` above.
- **At once, both ways.** A thing coming into view is sent with its next state (a quarter of a second at most). One that hides is dropped from that screen at once, not drawn as an Echo; it stays sent 150 ms after it hides, so a player at the edge does not flicker.
- **Not passed on.** In a crowd, a neighbour tells a player of the others only by their kind's rule for that player.
- **In a room too.** In a room each seated player tells the others its rough place and its `eyes` when they change, and the same rule decides. `viewer.place` is missing when the game has no `position` (a card game): `visibleTo` decides by `eyes` alone.

In the arena in a fog (`npx tsx examples/arena/run.ts 60 fog`: fighters seen within 80 units, sight 150) every fighter well inside the fog is drawn, half as many states are sent (5 per player per second instead of 11), and none reaches a player more than about 80 units beyond the fog (the viewer's rough place, and both walking apart while it hides). Rough places of moving players cost more messages than places with speed: 51 per player per second in all, instead of 38.

What it guards against: a cheater reading the network sees only what its own screen may show, plus rough places of those near it. What it cannot: a player that is shown something can pass it on to a friend outside the game, and anyone can lie about its eyes or its place. Proof-of-Play is what catches those.

## Something many follow: a boss, a scoreboard, a document

Each player sees a few dozen others one by one. A thing that everyone near it follows at once (a world boss, a siege's scoreboard, a shared document) would need its owner to send to thousands and hear from thousands. Trees do it instead (`world.topic`): the root publishes, signed with its device key, each player passes it on to a few, and what the players send goes up.

```ts
type BossState = { hp: number; phase: number };
const boss: WorldTopic<BossState> = world.topic('boss:dragon', { root: ownerId, map: 100 });
boss.onData((b) => drawBoss(b)); // everyone, the owner too
boss.add(25); // a hit: this player's total grows
if (boss.isRoot) {
  boss.onTotal((all, added) => (hp = maxHp - all)); // each player's hits, each counted once
  boss.publish({ hp, phase }); // ten times a second
}
for (const c of boss.map()?.cells ?? []) drawCrowd(c.x, c.y, c.players); // the whole crowd's shape
```

- **Two trees.** Each player passes things on in one of them and is a leaf in the other, so a player that goes, stalls or lies is on one way of each player at most: what the root publishes still arrives by the other way at once, and a tree that stays behind the other for under a second is mended there. If one tree loses so many relays that it has no room left, the players that were leaves in it carry it too until it has. `paths: 1` halves the messages down; those below a player whose network goes then wait a second or two.
- **Who passes it on.** Eight below a computer, two below a phone, and a computer takes a phone's place nearer the root. A newcomer asks its neighbours in the tree for a place, else the root, which sends it down to where there is room; one whose parent goes asks its grandparent first. Nobody links with the root but its children; the trees' links stay open in any scene.
- **Totals, exact.** `add` grows this player's running total, signed by it. Every player passes on the newest it got of each one and the root keeps the highest of each, so a total that arrives twice, by both trees, late or again after a player moved counts once, and one lost with a player that went is sent again by those below it (and by its owner every 4 s while it changes). For damage, points, votes cast. Never for money or items: the hub's signed receipts are for those.
- **Values, cheap.** `set` gives this player's value now (where it is, a vote it may change), combined on the way (`reduce`: added, the largest or the smallest; a number or numbers by key) and seen at the root with `onValue`. Right again a moment after players move, not exact meanwhile.
- **The newest, or every message.** By default only the newest message matters (a state: older ones are skipped). With `ordered`, every message reaches every player once and in order (a chat, a document's edits): each player keeps the last 256 and one missed is fetched from its parent; `onGap(from, to)` says some were too old to fetch (get the state another way). A newcomer starts with the first message it gets.
- **Trust.** What the root publishes is checked against its key: something else on the way is passed on but not taken. Each total is checked at the root against its player's key before it counts (1000 a second at most on a computer, 200 on a phone, `checks`; the rest wait their turn): one forged on the way is never counted, the child it came from is told and from then on checks every total it passes on, and the player that forges again is let go and refused for ten minutes. What a signature cannot tell is whether the hits were possible: check that at the root (no hit bigger than a weapon makes, no more than a player can), as Proof-of-Play will.
- **The map.** With `map`, each player says its cell and the root counts them once a second; everyone gets the counts: the shape of the whole crowd, beyond those it sees one by one.

A tree's root here is fixed: the trees stop if it goes. A thing many follow that must outlive whoever runs it (a world boss) is a [shared thing followed by a crowd](#followed-by-a-crowd-a-world-boss): its root is its committee's leader, and another takes the trees over.

## A thing kept by a few: a boss, the ball, a door

A thing run for everybody would stop when its owner leaves. `world.shared` gives it to a small committee of the players here instead (the room's players, or those this one sees): one leads, gathering the actions sent to it and running each tick; the others run each tick too and say whether they got the same.

```ts
type Dragon = { hp: number };
type Hit = { damage: number };
const boss: WorldShared<Dragon, Hit> = world.shared('dragon', {
  importance: 'high', // three members (see committeeSize)
  spawn: () => ({ hp: 10_000 }),
  step: (d: Dragon, hits: readonly Action<Hit>[]) => ({ hp: d.hp - hits.reduce((n, h) => n + h.data.damage, 0) }),
});
boss.act('hit', { damage: 7 }); // run once, in the next tick of whoever leads
boss.onState((d, tick, confirmed) => draw(d)); // every screen; give loot only when confirmed
```

- **Nobody waits for its ticks.** A member shows the tick due by the clock (`boss.tick`), predicted from the actions it has, and nothing it showed goes back. A screen outside the committee shows the newest state it got, and while the next is late (two ticks past when it came) runs it on by itself, with no actions, no positions and nothing added (what the thing does on its own: timers, attacks landing, movement), so it never stops; it decides nothing from players (whom to attack next), which waits for the leader's state. The leader's state replaces a prediction when it comes (`boss.predicted`, `boss.newest`: the leader's newest tick this screen has). `predict: 'late'`: a member shows the leader's newest tick, predicted only while its ticks are late.
- **A thing nobody touches is quiet.** While its ticks change nothing (a door nobody opens, a chest nobody takes), its leader sends its members a tick only now and then and the others get its state once a second; the first use wakes it at once. In a room of six, a door nobody used cost 10 to 12 messages a second instead of 39.
- **Its leader leaving pauses nobody.** Its substitute (the member after it, a computer before a phone) takes over within a second, from what it predicted; while the leader's ticks are late, the substitute sends what it predicts to the others. Every action is sent to every member, so none is lost and none is run twice. With five players in a room and its leader leaving mid-fight, all 32 hits were counted once on every screen; a leader whose tab goes to the background hands the lead to its substitute first.
- **A slow leader slows nobody**: one whose ticks fall behind is replaced the same way, and a slow member is simply not waited for.
- **What is kept goes by `confirmed`**: the last tick most of the committee has, never a prediction. Damage shows at once; loot, a score or a win waits for it.
- **Loot the hub keeps** (`gives`): say what each tick gives of value (`gives: (before, after) => (!before.owner && after.owner ? [{ id: 'fight-12/chest-3', player: after.owner, items: [{ kind: 'loot.chest' }] }] : [])`). Once the tick is confirmed, its members sign a `grant` receipt for each gift (never the one that gets it) and its leader sends it to the hub, which keeps it once, its leader leaving right after too. The hub takes it from judges with standing, or, with `committeeValuePerHour`, from two players at least, up to that much an hour for each player that gets it: a few friends alone with a thing can give each other that and no more, and a committee of two whose other member gets the loot gives nothing. Players without standing only give: never take, move or change what a player has, nor put a score on a leaderboard. In a room of five, a chest picked was in the picker's holdings a few seconds later, once. What it gives is its player's at once, and cannot go to another player for a minute (`committeeHoldSeconds`; `0`: at once), so a cheat is [undone](/guide/hub#undoing-what-a-cheat-caused) before it reaches anybody.
- **Kept while nobody is near** (`sleep: { space, version, wake }`): in the open world, a boss killed stays dead and a chest opened stays open after everyone leaves (a room's things end with it). After players do something to it, once they stop for 2 s (every 30 s while they go on), its committee signs its state and when, each member checking the time against its own clock, and its leader keeps it on the hub (a space the hub lists in `committeeSpaces`, `'sleep'` by default; two accounts sign, the same trust as its loot). What time alone does to it is never kept: `wake` gives it again. The next committee that starts from `spawn` reads it before taking what players do (1.5 s at most; if the hub takes longer the thing goes on as spawned meanwhile, `provisional` and giving nothing, and once the hub answers it is what it slept with, with all that players did since on top: a boss killed never comes back because the hub was slow). **What time did to it is the game's**: `wake(state, sleptMs)` gives what the thing is after that long with nobody near (a boss healed, moved along its patrol, loot gone), or undefined if it is no longer valid (it starts as spawned). Write it as what `step` would have given with nobody near, worked out at once, so the two agree whether players stayed or left; give gifts ids from the state (`fight-12`), so a boss woken dead never gives again. A state kept by another `version` of the game is not woken, and one kept by a newer version is never written over. The hub lets go of what nobody writes for 90 days (`committeeKeepDays`); a thing somebody comes back to after a week is kept again. Each member reads the hub and wakes it itself, and checks the leader's tick with it: a leader that wakes it otherwise is replaced, as for any tick. Two committees that wake it at once meet and one gives way; the hub keeps each version once. A committee of one keeps nothing: there are not two accounts to sign. In the tests a boss killed by four players was still dead for the three that came after; a wounded one had healed as much as if they had stayed, its loot was gone, and a newer version of the game started it as spawned.
- **Quests** (`gives` too): a gift with a `kind` of the game's and its `data`, instead of loot, is a note the hub keeps in the player's ledger, signed by the committee from a confirmed tick, never from what a screen says: `{ id: 'fight-12/wolves', player, kind: 'quest', data: { quest: 'wolves', step: 2 } }`. The game rebuilds a quest's progress from the ledger (`game.rebuild`, [Economy](/recipes/economy#_3-custom-state-from-the-ledger)); the reward is a gift of its own when the last step is confirmed.
- **Attempts: shown at once, kept once confirmed** (`attempt`): for what may not work (two players open the same chest), `const { outcome } = chest.attempt('pick', null)` acts as `act` does, and `outcome` says how it went once the tick it ran in is confirmed: `confirmed`, `conflict` (the step refused it with `ctx.refuse(action)`: another got there first) or `undone` (it never ran: lost on the way, or too late; it runs within 3 s of being made or never, so `undone` is final). Show it at once and undo it on screen unless confirmed. A player outside the committee hears it with the state the leader sends it; with `crowd`, down the trees with the newest 64 attempts. In the tests two players picking one chest at once were told `confirmed` and `conflict` as the chest said on every screen, and one whose message was lost was told `undone` and never ran when it came later.
- **Fair order** (`fair`, ms): within a tick actions go in the order they were made (each one's time, taken back 250 ms at most from when it came; when it came straight from its player, half that player's round trip and 30 ms at most, so a near player cannot say it acted before a far one did). With `fair: 200`, an action runs only once 200 ms have passed since it was made, so a player farther from the leader that picked first gets the chest: being near the leader gives no edge, and every action waits that much more. For contested picks and races to a goal; leave it at 0 for a fight.
- **The ball follows who touches it** (`lead`): say who should lead it from its state (`lead: (ball) => ball.holder`), and the lead is handed to that player within a tick or two of its touch, so its dribbling waits for nobody; the others see the ball from its ticks. Never two leaders, no kick lost; while someone holds it the lead stays with that player, however far.
- **Not all on one Wi-Fi**: the other members are players on other networks than the leader's while there are enough (two brothers on one Wi-Fi are not leader and substitute), so that network going takes only the leader.
- **A split network**: the side with most of the committee goes on, and after 10 s the other too, on its own; once back together, the larger side goes on, with everything done on either, once, and the hub gives each gift once, to one player.
- **Each place has its own**: a room's boss is not the open world's, though the game asks for both with the same id. Going into a room starts (or follows) the room's; back in the world, it is as those who stayed left it.
- **Who.** Chosen by rendezvous hashing, the same on every screen, following who is near; a phone counts less than a computer. `importance` sets the size: `normal` two, `high` three, `critical` five. Its leader is the member nearest the others on the Netmap: one far from them (on another continent, say) hands the lead to a nearer member after a few seconds, with nobody waiting, a phone to a computer too, and one that claims a place nearer than its round trips is never taken for near. In the open world those near also include the crowd its neighbours see, so in a packed crowd, where those that may keep it are seldom among one's nearest few, it still gets all its members.
- **In a crowded place,** a leader sees only the players nearest it, and one it does not see may be right by the thing. That player asks for its states, and is linked with its leader and its substitute while it follows it. Each player also tells those in sight, one at a time, who keeps each thing (every 250 ms while it is news, then every 2 s): two committees that started apart, neither seeing the other, become one, and a newcomer finds the one there is. The leader sends to each follower one by one, 64 a tick at most: with more, each gets one of every two, of every three… and its screen runs the thing on between them. For more than about thirty, declare the thing with [`crowd`](#followed-by-a-crowd-a-world-boss) (the console says so when it happens): everybody passes it on, and it costs its leader the same with a hundred as with ten thousand.
- **A member gone without a word** (its network went, and its link is not yet found closed) is taken out after two leases of silence and replaced, so the next one going does not leave the committee without most of it. One taken out is told, and never stands on its own.
- **Points that must be exact** go with `add`: `boss.add(25)` grows this player's total for it, signed, and the step sees what each player added since the last tick in `ctx.added`, each hit once whoever leads.
- **Not yet.** Of three, the leader and another member leaving at the same moment leave it waiting until one is back. A leader that lies (a tick's hash, a total nobody signed) is replaced by its members, but two of three lying together are not: Proof-of-Play's outside audit closes that. A player outside the committee follows only a leader its mandates show (with or without `crowd`); one that knows none takes the first right one it is shown.

#### How often it ticks

`tickMs` (default 100) is how long an action waits for the next tick (half of it on average) and how many messages it costs: each tick goes from the leader to each member and back, and to each player following it (down the trees, with `crowd`). With continuous prediction no screen waits for the ticks themselves, so a tick only needs to be as short as the thing changes.

| Kind of thing | `tickMs` | |
|---|---|---|
| A fight where each hit must show at once (a duel, a small boss) | 50 | An action waits 25 ms on average; twice the messages of the default |
| A boss, a world boss | 100 | The default: the world boss example with 300 players, 46 messages a second at the trees' root |
| A door, a chest, a lift, a capture point | 250 to 500 | It changes a few times a minute: a fifth of the messages, or less |

#### Things nobody keeps: `ambient`

What depends only on the time needs no committee: day and night, the weather, a patrol's route, a market's prices. `world.ambient` works it out on every screen from the hub's time, the same everywhere, with no message.

```ts
type Weather = { sky: 'clear' | 'rain'; wind: number };
const weather: WorldAmbient<Weather> = world.ambient('weather', {
  tickMs: 60_000, // a new state each minute
  at: (minute, ctx) => ({ sky: Math.floor(minute / 30) % 2 ? 'rain' : 'clear', wind: Math.round(ctx.random() * 40) }),
});
weather.onState((w) => drawSky(w));
```

`at(tick, ctx)` gets the tick (0 is the hub clock's 0) and random numbers that are the same on every screen for the same tick. What players change (a door they open, a resource they gather) is a shared thing instead; its schedule (a boss every two hours) is an `EventCalendar` on the same clock.

### Followed by a crowd: a world boss

With `crowd`, the committee's leader is also the root of two trees ([Something many follow](#something-many-follow-a-boss-a-scoreboard-a-document)): its state goes down them to everyone following it, however far, and what each player adds goes up them, checked at the root and counted by the committee.

```ts
type WorldDragon = { hp: number };
const raid: WorldShared<WorldDragon, never> = world.shared('world-dragon', {
  importance: 'high',
  crowd: true,
  keep: (player) => nearLair(world, player), // only players near it (and alive) may keep it
  spawn: () => ({ hp: 1_000_000 }),
  step: (d: WorldDragon, _acts, _near, ctx) => ({ hp: d.hp - [...ctx.added.values()].reduce((n, v) => n + v, 0) }),
});
raid.add(25); // a hit, from anyone following it
```

- **A new leader takes the trees over.** It shows a mandate: its term and the signed votes of most of the committee before it. Every player checks it before it follows, so nobody follows a false root; the trees stay, the new root keeps the players below it, those below the old one join it, and each player sends its total again, so no hit is lost or counted twice. The substitute is the root of the second tree: it passes the leader's state down it (signed by the leader, so it cannot change it), and while the leader is late, what it predicts; a substitute that leads keeps its tree, and the root of one tree passes nothing on in the other, so the crowd never waits for a tree to mend. On a simulated network with 120 players following a boss kept by five: when the leader crashed or its network went, no player went more than 0.35 s without a new state of the boss (the median player, 0.24 s; its screen ran the boss on meanwhile) and the whole crowd followed the new leader 1.0 to 1.3 s later; when it was killed and came back elsewhere (`keep` said no), it handed the lead to its substitute at once, and no player went more than 0.35 s without one; a leader whose messages came 800 ms late was replaced and followed within 1.1 to 1.4 s; after a split only the side with most of the committee went on, and after it every hit counted once.
- **`keep`**: who may keep it. Players far from it follow it but never lead it, nor start a committee of their own; one that may keep it no more (killed, and back elsewhere: the leader, its substitute or any member) is out of its committee at once, a leader handing the lead to its substitute first, so nobody waits; in the open world a first committee waits a few seconds to see the players near it, and two that formed apart before they saw each other end as one (the leader that gives way signs that it follows the other, and those following it follow that one too). They meet through the crowd too: every 3 s each player tells one neighbour at random which root it follows; one that follows another committee shows its mandate, and the leader with the lower term gives way (of the same term, the one far behind, else the higher id). Two committees started apart in a mixed crowd of 80 were one, followed by everyone, about 2 s later.
- **What the crowd does to it** (`act`: picking up a chest) goes to the committee directly from a player linked with a member, and up the trees to the leader from the rest, signed by its player: either way it runs once, also across a change of leader. Each relay passes on 20 a second from each player, so one that floods takes nobody else's place.
- **The crowd's shape**: with `crowd: { map: 10 }`, `raid.map()` gives how many of those following it stand in each cell, as a topic's map does, a second or two old: draw it under those a screen sees one by one.

In the arena with a boss (`npx tsx examples/arena/run.ts 1000 boss`: everyone packed together, past 500 as densely as 500, fighting each other and hitting the boss once a second; eight players guarding its lair keep it, and halfway its leader crashes):

| Players | Every change of the boss older than 0.5 s, on screen | Trees' depth | Trees' messages their root gets a second | The whole crowd shows the next leader's state | Hits counted |
|---|---|---|---|---|---|
| 80 | 99.9 to 100 % | 2 to 4 | 32 to 39 | 1.2 to 1.4 s after the crash (12 seeds) | every one that left its player, once |
| 1000 | 99.9 % | 5 | 115 | 2.8 s | every one that left its player, once |

The leader hears a couple of hundred messages a second instead of thousands of hits; what is lost in a crash is the last hit of the player that crashed, if it had not left it yet.

## Rooms on top

A room is a group with seats on top of the same links: entering one leaves the open world (the others see the player go at once), leaving it comes back. A room with more than 16 seats (a battle royale) plays by areas too, when the game has `position` and `sight`: each seated player links only with the players near it, and `players` and `join`/`leave` follow sight. The hub lets into it as many as its type's `max`.

## Limits

- The hub lets 1,000 players into one open world at once. One more sees nobody until somebody leaves (asked again every 15 s, and said in the console): raise `w:` and `m:` in the hub's `roomLimits`, or open more [worlds](/recipes/worlds). [How many players](/guide/scaling#how-many-players) has every limit.
- Each player says where it is. A cheater can claim to be elsewhere to see there; Proof-of-Play's witnesses are what catch impossible moves.
- A player's other things (a bot) are seen by whoever sees the player, unless their kind has `visibleTo`.
