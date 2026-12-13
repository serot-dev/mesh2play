# mesh2play

Online games and collaborative apps without a game server. One call, `joinWorld`: the player signs in (or plays as a guest), enters rooms with seats signed by the hub, and is in charge of what it controls, so nobody waits for anybody. A player who drops keeps moving as an Echo; one who leaves or is kicked is gone from every screen at once.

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

Docs: [English](https://serot-dev.github.io/mesh2play/packages/mesh2play) · [Español](https://serot-dev.github.io/mesh2play/es/packages/mesh2play) · [GitHub](https://github.com/serot-dev/mesh2play) · MIT

---

Mesh2Play 0.4.0 · developed by Serot.Dev · MIT License
