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
| 80 | 38 | 17 | 12 | 262 | none |
| 200 | 47 | 19 | 33 | 260 | none |
| 300 | 48 | 19 | 43 | 266 | none |
| 500 | 44 | 20 | 48 | 237 | 0.8 % |
| 1000 | 39 | 19 | 52 | 211 | 2 % |

A player's work stays the same with 80 or 1000 around it. Beyond the 70 or so it sees one by one, it does not see the rest of a crowd of 1000 yet.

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

## Rooms on top

A room is a group with seats on top of the same links: entering one leaves the open world (the others see the player go at once), leaving it comes back. A room with more than 16 seats (a battle royale) plays by areas too, when the game has `position` and `sight`: each seated player links only with the players near it, and `players` and `join`/`leave` follow sight. In the hub, give `w:` a limit like `m:` (`roomLimits` in Node, `room_limits` in PHP): a signalling room holds 64 players by default.

## Limits

- Each player says where it is. A cheater can claim to be elsewhere to see there; Proof-of-Play's witnesses are what catch impossible moves.
- A player's other things (a bot) are seen by whoever sees the player, unless their kind has `visibleTo`.
