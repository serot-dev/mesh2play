# mesh2play

Online games and collaborative apps without a game server. One call, `joinWorld`: the player signs in (or plays as a guest), enters rooms with seats signed by the hub or an open world with no rooms, and is in charge of what it controls, so nobody waits for anybody. A player who drops, locks its phone or switches tabs stands where it was until it is back, and one who reloads the page goes back into its room; one who leaves or is kicked is gone from every screen at once. What everybody shares (a chest, a vote, the ball) is kept by a few of the players there, and goes on when any of them leaves.

```bash
npm i mesh2play
```

```ts
import { joinWorld, own } from 'mesh2play';

const runner = own<{ x: number }, number>({ idle: 0, spawn: () => ({ x: 0 }), step: (r, dx) => ({ x: r.x + dx }) });
const world = await joinWorld({
  hub: 'https://my-hub.example',
  game: { id: 'race', version: '1.0.0' },
  things: { runner },
  room: { quick: { type: 'race' } },
});
world.move(1);                                            // mine: at once
for (const r of world.view<{ x: number }>('runner').values()) draw(r.state.x, r.echo);
```

It also has the player's session (`Mesh2Play`: account, device key, saves, offline play), controls and smoothing for any engine (`ActionInput`, `VirtualJoystick`, `InterpolationBuffer`), and texts in several languages (`mesh2play/i18n`, with `npm i i18next`). The hub it plays on is `hub-php/` (any shared hosting) or `@mesh2play/hub/server` (Node, Workers).

Docs: [English](https://serot-dev.github.io/mesh2play/packages/mesh2play) · [Español](https://serot-dev.github.io/mesh2play/es/packages/mesh2play) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.5.0 · developed by Serot.Dev · MIT License
